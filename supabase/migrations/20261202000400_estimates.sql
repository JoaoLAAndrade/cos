-- Estimates: header, areas (rooms) and priced lines.
-- Totals are not stored: they are calculated from the lines (src/lib/estimating).
-- Only a draft estimate can change; a new version is made with duplicate_estimate.

create type public.estimate_status as enum ('draft', 'sent', 'approved', 'rejected');

-- Tables ---------------------------------------------------------------------

create table public.estimates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_id uuid not null,
  -- filled from the EST counter when omitted (see trigger below)
  number text not null check (btrim(number) <> ''),
  version integer not null default 1 check (version > 0),
  status public.estimate_status not null default 'draft',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  unique (organization_id, number, version),
  foreign key (organization_id, job_id)
    references public.jobs (organization_id, id)
);

create index estimates_organization_job_idx on public.estimates (organization_id, job_id);

create table public.estimate_areas (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  estimate_id uuid not null,
  name text not null check (btrim(name) <> ''),
  length_ft numeric(12, 3) check (length_ft >= 0),
  width_ft numeric(12, 3) check (width_ft >= 0),
  -- informed directly; when null the area is length x width
  sqft numeric(12, 3) check (sqft >= 0),
  waste_bp integer not null default 1000 check (waste_bp >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  -- lets a line require an area of its own estimate
  unique (organization_id, estimate_id, id),
  foreign key (organization_id, estimate_id)
    references public.estimates (organization_id, id) on delete cascade
);

create table public.estimate_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  estimate_id uuid not null,
  area_id uuid,
  catalog_item_id uuid,
  cost_type public.cost_type not null,
  cost_code_id uuid,
  description text not null check (btrim(description) <> ''),
  unit public.unit not null,
  qty_mode text not null check (qty_mode in ('area_with_waste', 'area', 'manual')),
  manual_qty numeric(12, 3) check (manual_qty >= 0),
  qty numeric(12, 3) not null default 0 check (qty >= 0),
  unit_cost_cents bigint not null default 0 check (unit_cost_cents >= 0),
  markup_bp integer not null default 0 check (markup_bp >= 0),
  unit_price_cents bigint not null default 0 check (unit_price_cents >= 0),
  cost_cents bigint not null default 0 check (cost_cents >= 0),
  price_cents bigint not null default 0 check (price_cents >= 0),
  taxable boolean not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, estimate_id)
    references public.estimates (organization_id, id) on delete cascade,
  foreign key (organization_id, estimate_id, area_id)
    references public.estimate_areas (organization_id, estimate_id, id)
    on delete set null (area_id),
  -- a used catalog item or cost code is deactivated, not deleted
  foreign key (organization_id, catalog_item_id)
    references public.catalog_items (organization_id, id),
  foreign key (organization_id, cost_code_id)
    references public.cost_codes (organization_id, id)
);

create index estimate_lines_organization_estimate_area_idx
  on public.estimate_lines (organization_id, estimate_id, area_id);
create index estimate_lines_organization_catalog_item_idx
  on public.estimate_lines (organization_id, catalog_item_id);
create index estimate_lines_organization_cost_code_idx
  on public.estimate_lines (organization_id, cost_code_id);

-- Triggers -------------------------------------------------------------------

-- SECURITY INVOKER: next_document_number checks the caller's membership.
create function private.set_estimate_number() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.number is null then
    new.number := public.next_document_number(new.organization_id, 'estimate');
  end if;
  return new;
end;
$$;

-- Guards areas and lines. SECURITY INVOKER: a non-member finds no estimate here
-- and is then stopped by RLS. A missing estimate also means it is being deleted
-- (cascade). "for share" keeps the status from changing until the write commits.
create function private.require_draft_estimate() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.estimate_status;
begin
  if tg_op <> 'INSERT' then
    select e.status into v_status from public.estimates e
    where e.organization_id = old.organization_id and e.id = old.estimate_id
    for share;
    if v_status <> 'draft' then
      raise exception 'only draft estimates can be changed' using errcode = '55000';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  select e.status into v_status from public.estimates e
  where e.organization_id = new.organization_id and e.id = new.estimate_id
  for share;
  if v_status <> 'draft' then
    raise exception 'only draft estimates can be changed' using errcode = '55000';
  end if;
  return new;
end;
$$;

revoke all on function private.set_estimate_number(), private.require_draft_estimate()
  from public, anon, authenticated, service_role;

create trigger set_estimate_number before insert on public.estimates
  for each row execute function private.set_estimate_number();

create trigger require_draft_estimate before insert or update or delete on public.estimate_areas
  for each row execute function private.require_draft_estimate();
create trigger require_draft_estimate before insert or update or delete on public.estimate_lines
  for each row execute function private.require_draft_estimate();

create trigger set_updated_at before update on public.estimates
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.estimate_areas
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.estimate_lines
  for each row execute function private.set_updated_at();

-- RPCs -------------------------------------------------------------------------

-- Copies an estimate with its areas and lines into the next version, as a draft
-- with the same number. SECURITY DEFINER because users cannot write number or
-- version, so membership is checked here.
create function public.duplicate_estimate(p_estimate uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source public.estimates;
  v_new uuid;
  v_area public.estimate_areas;
  v_new_area uuid;
begin
  select * into v_source from public.estimates e where e.id = p_estimate;

  -- same answer for "does not exist" and "belongs to someone else"
  if v_source.id is null or (
    current_setting('role', true) is distinct from 'service_role'
    and not private.is_member(v_source.organization_id)
  ) then
    raise exception 'permission denied: estimate not found' using errcode = '42501';
  end if;

  -- serializes concurrent copies of the same number
  perform 1 from public.estimates e
  where e.organization_id = v_source.organization_id and e.number = v_source.number
  for update;

  insert into public.estimates (organization_id, job_id, number, version, notes)
  select v_source.organization_id, v_source.job_id, v_source.number, max(e.version) + 1, v_source.notes
  from public.estimates e
  where e.organization_id = v_source.organization_id and e.number = v_source.number
  returning id into v_new;

  -- one pass per area (plus one for loose lines) to map old area ids to new ones
  for v_area in
    select * from public.estimate_areas a
    where a.organization_id = v_source.organization_id and a.estimate_id = p_estimate
    union all
    select (null::public.estimate_areas).*
  loop
    v_new_area := null;
    if v_area.id is not null then
      insert into public.estimate_areas (
        organization_id, estimate_id, name, length_ft, width_ft, sqft, waste_bp, sort_order
      )
      values (
        v_source.organization_id, v_new, v_area.name, v_area.length_ft, v_area.width_ft,
        v_area.sqft, v_area.waste_bp, v_area.sort_order
      )
      returning id into v_new_area;
    end if;

    insert into public.estimate_lines (
      organization_id, estimate_id, area_id, catalog_item_id, cost_type, cost_code_id,
      description, unit, qty_mode, manual_qty, qty, unit_cost_cents, markup_bp,
      unit_price_cents, cost_cents, price_cents, taxable, sort_order
    )
    select l.organization_id, v_new, v_new_area, l.catalog_item_id, l.cost_type, l.cost_code_id,
           l.description, l.unit, l.qty_mode, l.manual_qty, l.qty, l.unit_cost_cents, l.markup_bp,
           l.unit_price_cents, l.cost_cents, l.price_cents, l.taxable, l.sort_order
    from public.estimate_lines l
    where l.organization_id = v_source.organization_id
      and l.estimate_id = p_estimate
      and l.area_id is not distinct from v_area.id;
  end loop;

  return v_new;
end;
$$;

-- Privileges -----------------------------------------------------------------

revoke all on public.estimates, public.estimate_areas, public.estimate_lines
  from public, anon, authenticated;
grant all on public.estimates, public.estimate_areas, public.estimate_lines to service_role;
grant select, delete on public.estimates, public.estimate_areas, public.estimate_lines to authenticated;

-- number, version and status are set by the database or the server only.
grant insert (organization_id, job_id, notes) on public.estimates to authenticated;
grant update (notes) on public.estimates to authenticated;

grant insert (
  organization_id, estimate_id, name, length_ft, width_ft, sqft, waste_bp, sort_order
) on public.estimate_areas to authenticated;
grant update (name, length_ft, width_ft, sqft, waste_bp, sort_order)
  on public.estimate_areas to authenticated;

grant insert (
  organization_id, estimate_id, area_id, catalog_item_id, cost_type, cost_code_id,
  description, unit, qty_mode, manual_qty, qty, unit_cost_cents, markup_bp,
  unit_price_cents, cost_cents, price_cents, taxable, sort_order
) on public.estimate_lines to authenticated;
grant update (
  area_id, catalog_item_id, cost_type, cost_code_id, description, unit, qty_mode,
  manual_qty, qty, unit_cost_cents, markup_bp, unit_price_cents, cost_cents,
  price_cents, taxable, sort_order
) on public.estimate_lines to authenticated;

revoke all on function public.duplicate_estimate(uuid) from public, anon, authenticated, service_role;
grant execute on function public.duplicate_estimate(uuid) to authenticated, service_role;

-- Row level security ---------------------------------------------------------

alter table public.estimates enable row level security;
alter table public.estimate_areas enable row level security;
alter table public.estimate_lines enable row level security;

create policy estimates_select on public.estimates
  for select to authenticated
  using (private.is_member(organization_id));
create policy estimates_insert on public.estimates
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy estimates_update on public.estimates
  for update to authenticated
  using (private.is_member(organization_id))
  with check (private.is_member(organization_id));
-- a sent or decided estimate is history and is never deleted by users
create policy estimates_delete on public.estimates
  for delete to authenticated
  using (
    status = 'draft'
    and private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
  );

create policy estimate_areas_select on public.estimate_areas
  for select to authenticated
  using (private.is_member(organization_id));
create policy estimate_areas_insert on public.estimate_areas
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy estimate_areas_update on public.estimate_areas
  for update to authenticated
  using (private.is_member(organization_id))
  with check (private.is_member(organization_id));
create policy estimate_areas_delete on public.estimate_areas
  for delete to authenticated
  using (private.is_member(organization_id));

create policy estimate_lines_select on public.estimate_lines
  for select to authenticated
  using (private.is_member(organization_id));
create policy estimate_lines_insert on public.estimate_lines
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy estimate_lines_update on public.estimate_lines
  for update to authenticated
  using (private.is_member(organization_id))
  with check (private.is_member(organization_id));
create policy estimate_lines_delete on public.estimate_lines
  for delete to authenticated
  using (private.is_member(organization_id));
