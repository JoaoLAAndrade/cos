-- Time clock (Phase 2 spec §7.2). Hours and days only, no money. Times come from
-- the database clock and users never write the table: they go through the RPCs.
-- Roles as in src/lib/auth/permissions.ts: time.own is every member, time.readAll
-- is every role but field, time.edit is owner, admin and pm.

create type public.location_status as enum ('ok', 'denied', 'unavailable');

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- not the membership: the hours of whoever leaves the company stay
  user_id uuid not null references public.profiles (id),
  job_id uuid not null,
  clock_in_at timestamptz not null default now(),
  clock_out_at timestamptz,
  in_lat numeric(9,6) check (in_lat between -90 and 90),
  in_lng numeric(9,6) check (in_lng between -180 and 180),
  in_accuracy_m integer check (in_accuracy_m >= 0),
  in_location_status public.location_status not null,
  out_lat numeric(9,6) check (out_lat between -90 and 90),
  out_lng numeric(9,6) check (out_lng between -180 and 180),
  out_accuracy_m integer check (out_accuracy_m >= 0),
  out_location_status public.location_status,
  notes text check (length(notes) <= 2000),
  edited_by uuid references public.profiles (id),
  edited_at timestamptz,
  edit_reason text check (length(btrim(edit_reason)) between 3 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  check (clock_out_at > clock_in_at),
  foreign key (organization_id, job_id) references public.jobs (organization_id, id)
);

-- one open entry per person: a double tap cannot open two
create unique index time_entries_one_open on public.time_entries (organization_id, user_id) where clock_out_at is null;
create index time_entries_period_idx on public.time_entries (organization_id, clock_in_at);
create index time_entries_user_idx on public.time_entries (user_id, clock_in_at);
create index time_entries_job_idx on public.time_entries (organization_id, job_id);
create index time_entries_edited_by_idx on public.time_entries (edited_by);

create trigger set_updated_at before update on public.time_entries
  for each row execute function private.set_updated_at();

-- RPCs -------------------------------------------------------------------------
-- A location that cannot be used is recorded as such; it never blocks the clock.

create function private.location(p_lat numeric, p_lng numeric, p_accuracy integer, p_status public.location_status)
returns table (lat numeric, lng numeric, accuracy integer, status public.location_status)
language sql
immutable
set search_path = ''
as $$
  select
    case when usable then p_lat end,
    case when usable then p_lng end,
    case when usable and p_accuracy >= 0 then p_accuracy end,
    case
      when usable then 'ok'::public.location_status
      when p_status = 'denied' then 'denied'::public.location_status
      else 'unavailable'::public.location_status
    end
  from (
    select coalesce(p_status = 'ok' and p_lat between -90 and 90 and p_lng between -180 and 180, false) as usable
  ) checked;
$$;

create function public.clock_in(p_job uuid, p_lat numeric, p_lng numeric, p_accuracy integer, p_status public.location_status)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_id uuid;
begin
  select j.organization_id into v_org from public.jobs j where j.id = p_job;
  if v_org is null or not private.has_role(v_org, array['owner', 'admin', 'pm', 'field', 'accounting']::public.app_role[]) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  insert into public.time_entries (organization_id, user_id, job_id, in_lat, in_lng, in_accuracy_m, in_location_status)
  select v_org, (select auth.uid()), p_job, l.lat, l.lng, l.accuracy, l.status
  from private.location(p_lat, p_lng, p_accuracy, p_status) l
  returning id into v_id;
  return v_id;
end;
$$;

create function public.clock_out(p_lat numeric, p_lng numeric, p_accuracy integer, p_status public.location_status)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  -- locked, so that a double tap closes once and the second one finds nothing
  select t.id into v_id
  from public.time_entries t
  where t.user_id = (select auth.uid())
    and t.clock_out_at is null
    and private.has_role(t.organization_id, array['owner', 'admin', 'pm', 'field', 'accounting']::public.app_role[])
  order by t.clock_in_at desc
  limit 1
  for update;
  if v_id is null then
    raise exception 'no open time entry' using errcode = 'no_data_found';
  end if;
  update public.time_entries t
  -- strictly after the clock in, even if the clock did not move between the two
  set clock_out_at = greatest(now(), t.clock_in_at + interval '1 microsecond'), out_lat = l.lat, out_lng = l.lng, out_accuracy_m = l.accuracy, out_location_status = l.status
  from private.location(p_lat, p_lng, p_accuracy, p_status) l
  where t.id = v_id;
  return v_id;
end;
$$;

create function public.edit_time_entry(p_id uuid, p_in timestamptz, p_out timestamptz, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.time_entries;
begin
  select * into v_entry from public.time_entries t where t.id = p_id for update;
  if v_entry.id is null or not private.has_role(v_entry.organization_id, array['owner', 'admin', 'pm']::public.app_role[]) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'a reason is required' using errcode = 'check_violation';
  end if;
  if p_out is null and v_entry.clock_out_at is not null then
    raise exception 'clock out is required for a closed entry' using errcode = 'check_violation';
  end if;
  if p_in > now() or p_out > now() then
    raise exception 'a time cannot be in the future' using errcode = 'check_violation';
  end if;
  update public.time_entries
  set clock_in_at = p_in, clock_out_at = p_out, edited_by = (select auth.uid()), edited_at = now(), edit_reason = btrim(p_reason)
  where id = p_id;
end;
$$;

revoke all on function private.location(numeric, numeric, integer, public.location_status) from public, anon, authenticated, service_role;
revoke all on function public.clock_in(uuid, numeric, numeric, integer, public.location_status) from public, anon, authenticated, service_role;
revoke all on function public.clock_out(numeric, numeric, integer, public.location_status) from public, anon, authenticated, service_role;
revoke all on function public.edit_time_entry(uuid, timestamptz, timestamptz, text) from public, anon, authenticated, service_role;
grant execute on function public.clock_in(uuid, numeric, numeric, integer, public.location_status) to authenticated;
grant execute on function public.clock_out(numeric, numeric, integer, public.location_status) to authenticated;
grant execute on function public.edit_time_entry(uuid, timestamptz, timestamptz, text) to authenticated;

-- Privileges -------------------------------------------------------------------

revoke all on public.time_entries from public, anon, authenticated;
grant all on public.time_entries to service_role;
grant select on public.time_entries to authenticated;

-- Row level security ---------------------------------------------------------

alter table public.time_entries enable row level security;

create policy time_entries_select on public.time_entries
  for select to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[])
    or (
      user_id = (select auth.uid())
      and private.has_role(organization_id, array['field']::public.app_role[])
    )
  );
