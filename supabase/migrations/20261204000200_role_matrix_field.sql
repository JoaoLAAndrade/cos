-- Role matrix (Phase 2 spec §6): expenses, files, daily logs and job-files.
-- Same roles as src/lib/auth/permissions.ts. A file without a daily log is a
-- receipt (or an upload on its way to become one).

-- Job expenses ----------------------------------------------------------------
-- delete stays owner/admin (job_expenses_delete, from 001100).

drop policy job_expenses_select on public.job_expenses;
create policy job_expenses_select on public.job_expenses
  for select to authenticated
  using ((select private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[])));

drop policy job_expenses_insert on public.job_expenses;
create policy job_expenses_insert on public.job_expenses
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]));

drop policy job_expenses_update on public.job_expenses;
create policy job_expenses_update on public.job_expenses
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]));

-- Daily logs ------------------------------------------------------------------
-- Every member reads (daily_logs_select, unchanged).

drop policy daily_logs_insert on public.daily_logs;
create policy daily_logs_insert on public.daily_logs
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'pm', 'field']::public.app_role[]));

drop policy daily_logs_update on public.daily_logs;
create policy daily_logs_update on public.daily_logs
  for update to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
    or (
      author_id = (select auth.uid())
      and private.has_role(organization_id, array['owner', 'admin', 'pm', 'field']::public.app_role[])
    )
  )
  with check (private.has_role(organization_id, array['owner', 'admin', 'pm', 'field']::public.app_role[]));

-- Owner and admin delete. The author only within minutes of writing: the app
-- throws away a new log whose photos failed to upload.
drop policy daily_logs_delete on public.daily_logs;
create policy daily_logs_delete on public.daily_logs
  for delete to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
    or (
      author_id = (select auth.uid())
      and created_at > now() - interval '10 minutes'
      and private.has_role(organization_id, array['owner', 'admin', 'pm', 'field']::public.app_role[])
    )
  );

-- Files -----------------------------------------------------------------------

drop policy files_select on public.files;
create policy files_select on public.files
  for select to authenticated
  using (
    (daily_log_id is not null and private.is_member(organization_id))
    or private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[])
  );

-- A photo goes into a log its sender may change; anything else is a receipt.
drop policy files_insert on public.files;
create policy files_insert on public.files
  for insert to authenticated
  with check (
    (
      daily_log_id is null
      and private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[])
    )
    or (
      private.has_role(organization_id, array['owner', 'admin', 'pm', 'field']::public.app_role[])
      and exists (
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

drop policy files_delete on public.files;
create policy files_delete on public.files
  for delete to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
    or (
      uploaded_by = (select auth.uid())
      and (
        (
          daily_log_id is null
          and private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[])
        )
        or (
          daily_log_id is not null
          and private.has_role(organization_id, array['owner', 'admin', 'pm', 'field']::public.app_role[])
        )
      )
    )
  );

-- Storage ---------------------------------------------------------------------

-- Whether any record points at an object, including records the caller may not
-- see: under row level security a hidden receipt would look like a loose upload.
create function private.job_file_recorded(path text) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.files f where f.storage_path = path);
$$;

revoke all on function private.job_file_recorded(text) from public, anon, authenticated, service_role;
grant execute on function private.job_file_recorded(text) to authenticated, service_role;

-- An object is read by whoever reads its record (the subquery runs under
-- files_select). A loose one, by its uploader and by the roles that read receipts.
drop policy job_files_select on storage.objects;
create policy job_files_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'job-files'
    and private.is_member(private.path_org(name))
    and (
      exists (select 1 from public.files f where f.storage_path = objects.name)
      or (
        not private.job_file_recorded(name)
        and (
          owner_id = (select auth.uid())::text
          or private.has_role(private.path_org(name), array['owner', 'admin', 'pm', 'accounting']::public.app_role[])
        )
      )
    )
  );

drop policy job_files_delete on storage.objects;
create policy job_files_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'job-files'
    and private.is_member(private.path_org(name))
    and (
      owner_id = (select auth.uid())::text
      or private.has_role(private.path_org(name), array['owner', 'admin']::public.app_role[])
    )
    and not private.job_file_recorded(name)
  );
