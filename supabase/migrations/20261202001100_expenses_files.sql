-- Job expenses and uploaded files (receipts now, daily log photos later).

-- Tables ---------------------------------------------------------------------

create table public.files (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_id uuid not null,
  -- the daily logs migration adds the foreign key and lets users fill this
  daily_log_id uuid,
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes bigint not null check (size_bytes > 0),
  uploaded_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  unique (organization_id, job_id, id),
  foreign key (organization_id, job_id) references public.jobs (organization_id, id),
  -- the file of a record lives in the folder of its own company and job
  check (starts_with(storage_path, organization_id::text || '/' || job_id::text || '/'))
);

create table public.job_expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_id uuid not null,
  vendor_id uuid,
  spent_on date not null,
  cost_type public.cost_type not null,
  cost_code_id uuid,
  description text not null check (btrim(description) <> '' and length(description) <= 500),
  amount_cents bigint not null check (amount_cents > 0),
  receipt_file_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, job_id) references public.jobs (organization_id, id),
  foreign key (organization_id, vendor_id) references public.contacts (organization_id, id),
  foreign key (organization_id, cost_code_id) references public.cost_codes (organization_id, id),
  -- a receipt belongs to the same job as the expense
  foreign key (organization_id, job_id, receipt_file_id) references public.files (organization_id, job_id, id)
);

create index job_expenses_job_idx on public.job_expenses (organization_id, job_id, spent_on);
create index job_expenses_receipt_idx on public.job_expenses (organization_id, job_id, receipt_file_id);
create index job_expenses_vendor_idx on public.job_expenses (organization_id, vendor_id);
create index job_expenses_cost_code_idx on public.job_expenses (organization_id, cost_code_id);
create index files_job_idx on public.files (organization_id, job_id);

create trigger set_updated_at before update on public.files
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.job_expenses
  for each row execute function private.set_updated_at();

-- Privileges -----------------------------------------------------------------

revoke all on public.files, public.job_expenses from public, anon, authenticated;
grant all on public.files, public.job_expenses to service_role;
grant select, delete on public.files, public.job_expenses to authenticated;

grant insert (organization_id, job_id, storage_path, mime_type, size_bytes) on public.files to authenticated;

grant insert (
  organization_id, job_id, vendor_id, spent_on, cost_type, cost_code_id, description, amount_cents, receipt_file_id
) on public.job_expenses to authenticated;
grant update (
  vendor_id, spent_on, cost_type, cost_code_id, description, amount_cents, receipt_file_id
) on public.job_expenses to authenticated;

-- Row level security ---------------------------------------------------------

alter table public.files enable row level security;
alter table public.job_expenses enable row level security;

create policy files_select on public.files
  for select to authenticated
  using (private.is_member(organization_id));
create policy files_insert on public.files
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy files_delete on public.files
  for delete to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
    or (private.is_member(organization_id) and uploaded_by = (select auth.uid()))
  );

create policy job_expenses_select on public.job_expenses
  for select to authenticated
  using (private.is_member(organization_id));
create policy job_expenses_insert on public.job_expenses
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy job_expenses_update on public.job_expenses
  for update to authenticated
  using (private.is_member(organization_id))
  with check (private.is_member(organization_id));
create policy job_expenses_delete on public.job_expenses
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));

-- Storage ----------------------------------------------------------------------
-- Private. Path: {organization_id}/{job_id}/{file}. Objects are never replaced.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('job-files', 'job-files', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

create policy job_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'job-files' and private.is_member(private.path_org(name)));

create policy job_files_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'job-files'
    and private.is_member(private.path_org(name))
    and array_length(storage.foldername(name), 1) = 2
    -- "objects.name": jobs has a name column too
    and exists (
      select 1 from public.jobs j
      where j.organization_id = private.path_org(objects.name)
        and j.id::text = (storage.foldername(objects.name))[2]
    )
  );

-- Only a file no record points at: the record goes first, and its own rules apply.
create policy job_files_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'job-files'
    and private.is_member(private.path_org(name))
    and not exists (select 1 from public.files f where f.storage_path = objects.name)
  );
