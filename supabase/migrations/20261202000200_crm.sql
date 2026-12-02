-- CRM: contacts and jobs.
-- Every table exposes unique (organization_id, id) so child tables can use a
-- composite foreign key and never point at another organization's record.

create type public.contact_type as enum ('lead', 'customer', 'sub', 'vendor');
create type public.job_status as enum (
  'lead', 'estimating', 'sold', 'in_progress', 'complete', 'warranty', 'lost'
);

-- Tables ---------------------------------------------------------------------

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  type public.contact_type not null default 'lead',
  name text not null check (btrim(name) <> ''),
  company_name text,
  email text,
  phone text,
  address_line1 text,
  address_line2 text,
  city text,
  state text default 'GA',
  zip text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id)
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid not null,
  name text not null check (btrim(name) <> ''),
  address_line1 text,
  address_line2 text,
  city text,
  state text default 'GA',
  zip text,
  status public.job_status not null default 'lead',
  -- filled from the organization default when omitted (see trigger below)
  deposit_bp integer not null check (deposit_bp between 0 and 10000),
  start_date date,
  end_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, customer_id)
    references public.contacts (organization_id, id)
);

create index jobs_organization_customer_idx on public.jobs (organization_id, customer_id);

-- Triggers -------------------------------------------------------------------

-- SECURITY INVOKER: the caller's RLS applies, so a non-member reads nothing.
create function private.set_job_deposit() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.deposit_bp is null then
    select o.default_deposit_bp into new.deposit_bp
    from public.organizations o
    where o.id = new.organization_id;
  end if;
  return new;
end;
$$;

revoke all on function private.set_job_deposit() from public, anon, authenticated, service_role;

create trigger set_job_deposit before insert on public.jobs
  for each row execute function private.set_job_deposit();

create trigger set_updated_at before update on public.contacts
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.jobs
  for each row execute function private.set_updated_at();

-- Privileges -----------------------------------------------------------------

revoke all on public.contacts, public.jobs from public, anon, authenticated;
grant all on public.contacts, public.jobs to service_role;
grant select, delete on public.contacts, public.jobs to authenticated;

-- organization_id is set on insert only; id, created_by and timestamps never.
grant insert (
  organization_id, type, name, company_name, email, phone,
  address_line1, address_line2, city, state, zip, notes
) on public.contacts to authenticated;
grant update (
  type, name, company_name, email, phone,
  address_line1, address_line2, city, state, zip, notes
) on public.contacts to authenticated;

grant insert (
  organization_id, customer_id, name, address_line1, address_line2, city, state, zip,
  status, deposit_bp, start_date, end_date
) on public.jobs to authenticated;
grant update (
  customer_id, name, address_line1, address_line2, city, state, zip,
  status, deposit_bp, start_date, end_date
) on public.jobs to authenticated;

-- Row level security ---------------------------------------------------------

alter table public.contacts enable row level security;
alter table public.jobs enable row level security;

create policy contacts_select on public.contacts
  for select to authenticated
  using (private.is_member(organization_id));
create policy contacts_insert on public.contacts
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy contacts_update on public.contacts
  for update to authenticated
  using (private.is_member(organization_id))
  with check (private.is_member(organization_id));
create policy contacts_delete on public.contacts
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));

create policy jobs_select on public.jobs
  for select to authenticated
  using (private.is_member(organization_id));
create policy jobs_insert on public.jobs
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy jobs_update on public.jobs
  for update to authenticated
  using (private.is_member(organization_id))
  with check (private.is_member(organization_id));
create policy jobs_delete on public.jobs
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
