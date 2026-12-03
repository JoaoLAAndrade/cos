-- Daily logs of a job, with photos kept in the files table.

create table public.daily_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_id uuid not null,
  log_date date not null default ((now() at time zone 'America/New_York')::date),
  body text not null check (btrim(body) <> '' and length(body) <= 5000),
  author_id uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  unique (organization_id, job_id, id),
  foreign key (organization_id, job_id) references public.jobs (organization_id, id)
);

create index daily_logs_job_idx on public.daily_logs (organization_id, job_id, log_date);

create trigger set_updated_at before update on public.daily_logs
  for each row execute function private.set_updated_at();

-- A photo belongs to a log of the same job; its record leaves with the log, and
-- the stored object, which nothing points at anymore, can then be removed.
alter table public.files
  add foreign key (organization_id, job_id, daily_log_id)
  references public.daily_logs (organization_id, job_id, id) on delete cascade;

create index files_daily_log_idx on public.files (organization_id, job_id, daily_log_id);

-- Privileges -----------------------------------------------------------------
-- author_id is never written by users: it is always who inserted the row.

revoke all on public.daily_logs from public, anon, authenticated;
grant all on public.daily_logs to service_role;
grant select, delete on public.daily_logs to authenticated;
grant insert (organization_id, job_id, log_date, body) on public.daily_logs to authenticated;
grant update (log_date, body) on public.daily_logs to authenticated;
grant insert (daily_log_id) on public.files to authenticated;

-- Row level security ---------------------------------------------------------

alter table public.daily_logs enable row level security;

create policy daily_logs_select on public.daily_logs
  for select to authenticated
  using (private.is_member(organization_id));
create policy daily_logs_insert on public.daily_logs
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy daily_logs_update on public.daily_logs
  for update to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
    or (private.is_member(organization_id) and author_id = (select auth.uid()))
  )
  with check (private.is_member(organization_id));
create policy daily_logs_delete on public.daily_logs
  for delete to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
    or (private.is_member(organization_id) and author_id = (select auth.uid()))
  );

-- Only whoever may change a log adds photos to it.
drop policy files_insert on public.files;
create policy files_insert on public.files
  for insert to authenticated
  with check (
    private.is_member(organization_id)
    and (
      daily_log_id is null
      or exists (
        select 1 from public.daily_logs l
        where l.organization_id = files.organization_id
          and l.id = files.daily_log_id
          and (
            private.has_role(l.organization_id, array['owner', 'admin']::public.app_role[])
            or l.author_id = (select auth.uid())
          )
      )
    )
  );
