-- Tenancy: organizations, profiles, memberships, roles and document numbering.
-- Privileges are granted explicitly (and column by column for writes) after
-- revoking whatever the project hands out by default; RLS then filters rows.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create type public.app_role as enum ('owner', 'admin', 'pm', 'field', 'accounting');

-- Tables ---------------------------------------------------------------------

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  address text,
  phone text,
  license_number text,
  logo_path text,
  timezone text not null default 'America/New_York',
  document_language text not null default 'en' check (document_language in ('en', 'pt-BR')),
  sales_tax_enabled boolean not null default false,
  sales_tax_bp integer not null default 0 check (sales_tax_bp between 0 and 10000),
  default_deposit_bp integer not null default 5000 check (default_deposit_bp between 0 and 10000),
  proposal_valid_days integer not null default 30 check (proposal_valid_days > 0),
  proposal_terms text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  locale text not null default 'en' check (locale in ('en', 'pt-BR')),
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (user_id, organization_id)
);

create index memberships_organization_id_idx on public.memberships (organization_id);

create table public.document_counters (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('estimate', 'proposal', 'change_order', 'invoice')),
  next_value bigint not null default 1001,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  primary key (organization_id, kind)
);

-- Triggers -------------------------------------------------------------------

create function private.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger set_updated_at before update on public.organizations
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.memberships
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.document_counters
  for each row execute function private.set_updated_at();

create function private.handle_new_user() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- Membership checks used by every policy. SECURITY DEFINER so that policies on
-- memberships can consult memberships without recursing.

create function private.is_member(org uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = org and m.user_id = (select auth.uid())
  );
$$;

create function private.has_role(org uuid, roles public.app_role[]) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = org
      and m.user_id = (select auth.uid())
      and m.role = any (roles)
  );
$$;

-- RPCs -------------------------------------------------------------------------

create function public.create_organization(p_name text) returns uuid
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

  return v_org;
end;
$$;

create function public.next_document_number(p_org uuid, p_kind text) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prefix text := case p_kind
    when 'estimate' then 'EST'
    when 'proposal' then 'PRO'
    when 'change_order' then 'CO'
    when 'invoice' then 'INV'
  end;
  v_number bigint;
begin
  -- "role" keeps the caller's role inside a SECURITY DEFINER function.
  if current_setting('role', true) is distinct from 'service_role'
     and not private.is_member(p_org) then
    raise exception 'permission denied: not a member of this organization'
      using errcode = '42501';
  end if;

  if v_prefix is null then
    raise exception 'unknown document kind: %', p_kind using errcode = '22023';
  end if;

  -- The upsert locks the counter row, so concurrent callers never share a number.
  insert into public.document_counters as c (organization_id, kind, next_value)
  values (p_org, p_kind, 1002)
  on conflict (organization_id, kind) do update set next_value = c.next_value + 1
  returning c.next_value - 1 into v_number;

  return v_prefix || '-' || v_number;
end;
$$;

-- Privileges -----------------------------------------------------------------

revoke all on public.organizations, public.profiles, public.memberships, public.document_counters
  from public, anon, authenticated;

grant all on public.organizations, public.profiles, public.memberships, public.document_counters
  to service_role;

grant select on public.organizations, public.profiles, public.memberships, public.document_counters
  to authenticated;

grant update (
  name, address, phone, license_number, logo_path, timezone, document_language,
  sales_tax_enabled, sales_tax_bp, default_deposit_bp, proposal_valid_days, proposal_terms
) on public.organizations to authenticated;

-- must_change_password is deliberately absent: only the server clears it.
grant update (full_name, locale) on public.profiles to authenticated;

grant insert (user_id, organization_id, role) on public.memberships to authenticated;
grant update (role) on public.memberships to authenticated;
grant delete on public.memberships to authenticated;

revoke all on all functions in schema private from public, anon, authenticated, service_role;
grant execute on function private.is_member(uuid) to authenticated, service_role;
grant execute on function private.has_role(uuid, public.app_role[]) to authenticated, service_role;

revoke all on function public.create_organization(text) from public, anon, authenticated, service_role;
grant execute on function public.create_organization(text) to authenticated;

revoke all on function public.next_document_number(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.next_document_number(uuid, text) to authenticated, service_role;

-- Row level security ---------------------------------------------------------

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.document_counters enable row level security;

create policy organizations_select on public.organizations
  for select to authenticated
  using (private.is_member(id));

create policy organizations_update on public.organizations
  for update to authenticated
  using (private.has_role(id, array['owner', 'admin']::public.app_role[]))
  with check (private.has_role(id, array['owner', 'admin']::public.app_role[]));

create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy profiles_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy memberships_select on public.memberships
  for select to authenticated
  using (private.is_member(organization_id));

-- Owners and admins manage members; anything involving the owner role is owner-only.
create policy memberships_insert on public.memberships
  for insert to authenticated
  with check (
    private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
    and (role <> 'owner' or private.has_role(organization_id, array['owner']::public.app_role[]))
  );

create policy memberships_update on public.memberships
  for update to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
    and (role <> 'owner' or private.has_role(organization_id, array['owner']::public.app_role[]))
  )
  with check (
    private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
    and (role <> 'owner' or private.has_role(organization_id, array['owner']::public.app_role[]))
  );

create policy memberships_delete on public.memberships
  for delete to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
    and (role <> 'owner' or private.has_role(organization_id, array['owner']::public.app_role[]))
  );

create policy document_counters_select on public.document_counters
  for select to authenticated
  using (private.is_member(organization_id));
