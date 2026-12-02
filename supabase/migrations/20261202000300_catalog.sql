-- Catalog: cost codes, catalog items and the defaults every new organization gets.
-- The seeded rows mirror src/lib/catalog/seed-data.ts (a test keeps them equal).

create type public.cost_type as enum ('material', 'labor', 'subcontractor', 'equipment', 'other');
create type public.unit as enum ('sqft', 'lf', 'each', 'box', 'hour');

-- Tables ---------------------------------------------------------------------

create table public.cost_codes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  code text not null check (btrim(code) <> ''),
  name text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, code),
  unique (organization_id, id)
);

create table public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  description text,
  cost_type public.cost_type not null,
  unit public.unit not null,
  unit_cost_cents bigint not null default 0 check (unit_cost_cents >= 0),
  markup_bp integer not null default 0 check (markup_bp >= 0),
  cost_code_id uuid,
  -- filled from cost_type when omitted (see trigger below)
  taxable boolean not null,
  coverage_sqft_per_unit numeric(10, 3) check (coverage_sqft_per_unit > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, cost_code_id)
    references public.cost_codes (organization_id, id)
);

create index catalog_items_organization_cost_code_idx
  on public.catalog_items (organization_id, cost_code_id);

-- Triggers -------------------------------------------------------------------

create function private.set_catalog_taxable() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.taxable is null then
    new.taxable := new.cost_type = 'material';
  end if;
  return new;
end;
$$;

revoke all on function private.set_catalog_taxable() from public, anon, authenticated, service_role;

create trigger set_catalog_taxable before insert on public.catalog_items
  for each row execute function private.set_catalog_taxable();

create trigger set_updated_at before update on public.cost_codes
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.catalog_items
  for each row execute function private.set_updated_at();

-- Defaults -------------------------------------------------------------------

-- SECURITY INVOKER and not callable by signed-in users: it runs with the rights
-- of create_organization (or of the server). Prices are placeholders to edit.
create function public.seed_organization_defaults(p_org uuid) returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into public.cost_codes (organization_id, code, name)
  values
    (p_org, '01-000', 'General Conditions'),
    (p_org, '02-000', 'Demolition'),
    (p_org, '06-200', 'Trim & Baseboard'),
    (p_org, '09-300', 'Tile'),
    (p_org, '09-600', 'Underlayment & Floor Prep'),
    (p_org, '09-640', 'Wood Flooring'),
    (p_org, '09-650', 'Resilient Flooring')
  on conflict (organization_id, code) do nothing;

  -- Example items only go into an empty catalog, so edits are never duplicated.
  if exists (select 1 from public.catalog_items i where i.organization_id = p_org) then
    return;
  end if;

  insert into public.catalog_items (
    organization_id, name, description, cost_type, unit,
    unit_cost_cents, markup_bp, cost_code_id, coverage_sqft_per_unit
  )
  select p_org, s.name, s.description, s.cost_type::public.cost_type, s.unit::public.unit,
         s.unit_cost_cents, s.markup_bp, c.id, s.coverage
  from (values
    ('EDIT · LVP material', 'Luxury vinyl plank flooring (23.64 sq ft per box)', 'material', 'box', 5900, 3000, '09-650', 23.64),
    ('EDIT · LVP install labor', 'Install luxury vinyl plank flooring', 'labor', 'sqft', 200, 5000, '09-650', null),
    ('EDIT · Hardwood material', 'Hardwood flooring', 'material', 'sqft', 550, 3000, '09-640', null),
    ('EDIT · Hardwood install labor', 'Install hardwood flooring', 'labor', 'sqft', 400, 5000, '09-640', null),
    ('EDIT · Tile material', 'Floor tile', 'material', 'sqft', 350, 3000, '09-300', null),
    ('EDIT · Tile install labor', 'Install floor tile', 'labor', 'sqft', 600, 5000, '09-300', null),
    ('EDIT · Underlayment', 'Flooring underlayment', 'material', 'sqft', 40, 3000, '09-600', null),
    ('EDIT · Demo existing floor', 'Remove existing flooring', 'labor', 'sqft', 150, 5000, '02-000', null),
    ('EDIT · Baseboard install', 'Install baseboard', 'labor', 'lf', 175, 5000, '06-200', null)
  ) as s (name, description, cost_type, unit, unit_cost_cents, markup_bp, code, coverage)
  join public.cost_codes c on c.organization_id = p_org and c.code = s.code;
end;
$$;

revoke all on function public.seed_organization_defaults(uuid) from public, anon, authenticated, service_role;
grant execute on function public.seed_organization_defaults(uuid) to service_role;

-- Same function as in the tenancy migration, now also seeding the defaults.
-- "create or replace" keeps its existing privileges.
create or replace function public.create_organization(p_name text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_org uuid;
begin
  if v_user is null then
    raise exception 'permission denied: sign in to create an organization'
      using errcode = '42501';
  end if;

  insert into public.organizations (name, created_by)
  values (btrim(p_name), v_user)
  returning id into v_org;

  insert into public.memberships (user_id, organization_id, role, created_by)
  values (v_user, v_org, 'owner', v_user);

  perform public.seed_organization_defaults(v_org);

  return v_org;
end;
$$;

-- Privileges -----------------------------------------------------------------

revoke all on public.cost_codes, public.catalog_items from public, anon, authenticated;
grant all on public.cost_codes, public.catalog_items to service_role;
grant select, delete on public.cost_codes, public.catalog_items to authenticated;

-- organization_id is set on insert only; id, created_by and timestamps never.
grant insert (organization_id, code, name) on public.cost_codes to authenticated;
grant update (code, name) on public.cost_codes to authenticated;

grant insert (
  organization_id, name, description, cost_type, unit, unit_cost_cents, markup_bp,
  cost_code_id, taxable, coverage_sqft_per_unit, active
) on public.catalog_items to authenticated;
grant update (
  name, description, cost_type, unit, unit_cost_cents, markup_bp,
  cost_code_id, taxable, coverage_sqft_per_unit, active
) on public.catalog_items to authenticated;

-- Row level security ---------------------------------------------------------

alter table public.cost_codes enable row level security;
alter table public.catalog_items enable row level security;

create policy cost_codes_select on public.cost_codes
  for select to authenticated
  using (private.is_member(organization_id));
create policy cost_codes_insert on public.cost_codes
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy cost_codes_update on public.cost_codes
  for update to authenticated
  using (private.is_member(organization_id))
  with check (private.is_member(organization_id));
create policy cost_codes_delete on public.cost_codes
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));

create policy catalog_items_select on public.catalog_items
  for select to authenticated
  using (private.is_member(organization_id));
create policy catalog_items_insert on public.catalog_items
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy catalog_items_update on public.catalog_items
  for update to authenticated
  using (private.is_member(organization_id))
  with check (private.is_member(organization_id));
create policy catalog_items_delete on public.catalog_items
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
