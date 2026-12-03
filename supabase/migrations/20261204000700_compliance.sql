-- W-9 and COI per contact (Phase 2 spec §7.5). Roles as in
-- src/lib/auth/permissions.ts: w9.manage and coi.manage are owner, admin and
-- accounting; coi.read adds pm; field sees nothing.
-- The full TIN is never stored: it exists only inside the W-9 file, in a private
-- bucket. The table keeps its last four digits.

create type public.compliance_kind as enum ('w9', 'coi');
create type public.compliance_status as enum ('pending_review', 'accepted', 'rejected');
create type public.coi_coverage as enum ('general_liability', 'workers_comp', 'auto', 'umbrella');
create type public.tax_classification as enum ('individual', 'c_corp', 's_corp', 'partnership', 'llc_c', 'llc_s', 'llc_p', 'other');
create type public.tin_type as enum ('ssn', 'ein');
create type public.compliance_source as enum ('internal', 'portal');

-- The pattern in the checks below is an SSN or EIN typed where it must not be
-- (src/lib/validation/compliance.ts has the same one).
create table public.contact_compliance_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  contact_id uuid not null,
  kind public.compliance_kind not null,
  -- in bucket compliance; not selectable by users, see compliance_file_path
  storage_path text not null unique,
  received_on date not null,
  source public.compliance_source not null default 'internal',
  status public.compliance_status not null default 'pending_review',
  rejection_reason text check (
    length(rejection_reason) <= 500
    and rejection_reason !~ '(^|[^0-9])([0-9]{3}[- .]?[0-9]{2}[- .]?[0-9]{4}|[0-9]{2}[- .]?[0-9]{7})([^0-9]|$)'
  ),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  -- W-9
  legal_name text check (
    btrim(legal_name) <> '' and length(legal_name) <= 200
    and legal_name !~ '(^|[^0-9])([0-9]{3}[- .]?[0-9]{2}[- .]?[0-9]{4}|[0-9]{2}[- .]?[0-9]{7})([^0-9]|$)'
  ),
  business_name text check (
    length(business_name) <= 200
    and business_name !~ '(^|[^0-9])([0-9]{3}[- .]?[0-9]{2}[- .]?[0-9]{4}|[0-9]{2}[- .]?[0-9]{7})([^0-9]|$)'
  ),
  tax_classification public.tax_classification,
  tin_type public.tin_type,
  tin_last4 text check (tin_last4 ~ '^[0-9]{4}$'),
  signed_on date,
  -- COI
  coverage public.coi_coverage,
  insurer text check (length(insurer) <= 200),
  policy_number text check (length(policy_number) <= 100),
  expires_on date,
  limit_cents bigint check (limit_cents > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, contact_id) references public.contacts (organization_id, id),
  -- a generated name only: the original file name could carry the TIN
  check (storage_path ~ ('^' || organization_id::text || '/' || contact_id::text || '/[0-9a-f-]{36}[.](pdf|jpg|png)$')),
  check (
    case kind
      when 'w9' then
        num_nulls(legal_name, tax_classification, tin_type, tin_last4) = 0
        and num_nonnulls(coverage, insurer, policy_number, expires_on, limit_cents) = 0
      else
        num_nulls(coverage, expires_on) = 0
        and num_nonnulls(legal_name, business_name, tax_classification, tin_type, tin_last4, signed_on) = 0
    end
  )
);

create index contact_compliance_documents_contact_idx on public.contact_compliance_documents (organization_id, contact_id, kind);
create index contact_compliance_documents_reviewed_by_idx on public.contact_compliance_documents (reviewed_by);

create trigger set_updated_at before update on public.contact_compliance_documents
  for each row execute function private.set_updated_at();

-- What comes from the portal waits for review; who reviews and when is the database's word.
create function private.stamp_compliance_review() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.source = 'portal' then
      new.status := 'pending_review';
      new.rejection_reason := null;
    end if;
  elsif new.status = old.status then
    return new;
  end if;
  if new.status = 'pending_review' then
    new.reviewed_by := null;
    new.reviewed_at := null;
  else
    new.reviewed_by := (select auth.uid());
    new.reviewed_at := now();
  end if;
  return new;
end;
$$;

create trigger stamp_review before insert or update on public.contact_compliance_documents
  for each row execute function private.stamp_compliance_review();

-- Functions --------------------------------------------------------------------

-- Whether a payment dated p_date may go to the contact (spec R6). Only subs are
-- ever blocked. An unknown contact or a missing date is not payable.
create function public.sub_payable_on(p_contact uuid, p_date date) returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_type public.contact_type;
begin
  select c.organization_id, c.type into v_org, v_type from public.contacts c where c.id = p_contact;
  if v_org is null then
    return false;
  end if;
  -- no user: the server's admin client (anon cannot execute this)
  if (select auth.uid()) is not null
    and not private.has_role(v_org, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if v_type <> 'sub' then
    return true;
  end if;
  return p_date is not null
    and exists (
      select 1 from public.contact_compliance_documents d
      where d.organization_id = v_org and d.contact_id = p_contact and d.kind = 'w9' and d.status = 'accepted'
    )
    and exists (
      select 1 from public.contact_compliance_documents d
      where d.organization_id = v_org and d.contact_id = p_contact and d.kind = 'coi' and d.status = 'accepted'
        and d.coverage = 'general_liability' and d.expires_on >= p_date
    );
end;
$$;

-- The path of a document's file, for whoever manages that document.
create function public.compliance_file_path(p_id uuid) returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  select d.storage_path into v_path
  from public.contact_compliance_documents d
  where d.id = p_id and private.has_role(d.organization_id, array['owner', 'admin', 'accounting']::public.app_role[]);
  if v_path is null then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  return v_path;
end;
$$;

create function private.compliance_file_recorded(path text) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.contact_compliance_documents d where d.storage_path = path);
$$;

revoke all on function private.stamp_compliance_review() from public, anon, authenticated, service_role;
revoke all on function public.sub_payable_on(uuid, date) from public, anon, authenticated, service_role;
revoke all on function public.compliance_file_path(uuid) from public, anon, authenticated, service_role;
revoke all on function private.compliance_file_recorded(text) from public, anon, authenticated, service_role;
grant execute on function public.sub_payable_on(uuid, date) to authenticated, service_role;
grant execute on function public.compliance_file_path(uuid) to authenticated;
grant execute on function private.compliance_file_recorded(text) to authenticated, service_role;

-- Privileges -------------------------------------------------------------------
-- No delete: tax and insurance papers are kept; a wrong one is rejected.

revoke all on public.contact_compliance_documents from public, anon, authenticated;
grant all on public.contact_compliance_documents to service_role;
grant select (
  id, organization_id, contact_id, kind, received_on, source, status, rejection_reason, reviewed_by, reviewed_at,
  legal_name, business_name, tax_classification, tin_type, tin_last4, signed_on,
  coverage, insurer, policy_number, expires_on, limit_cents, created_at, updated_at, created_by
) on public.contact_compliance_documents to authenticated;
grant insert (
  organization_id, contact_id, kind, storage_path, received_on, status,
  legal_name, business_name, tax_classification, tin_type, tin_last4, signed_on,
  coverage, insurer, policy_number, expires_on, limit_cents
) on public.contact_compliance_documents to authenticated;
grant update (status, rejection_reason) on public.contact_compliance_documents to authenticated;

-- Row level security ---------------------------------------------------------

alter table public.contact_compliance_documents enable row level security;

create policy contact_compliance_documents_select on public.contact_compliance_documents
  for select to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[])
    or (kind = 'coi' and private.has_role(organization_id, array['pm']::public.app_role[]))
  );
create policy contact_compliance_documents_insert on public.contact_compliance_documents
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
create policy contact_compliance_documents_update on public.contact_compliance_documents
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));

-- Storage ----------------------------------------------------------------------
-- Private. Path: {organization_id}/{contact_id}/{uuid}.{ext}. Objects are never
-- replaced. The portal writes with the service role.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('compliance', 'compliance', false, 5242880, array['application/pdf', 'image/jpeg', 'image/png']);

create policy compliance_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'compliance'
    and private.has_role(private.path_org(name), array['owner', 'admin', 'accounting']::public.app_role[])
  );

create policy compliance_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'compliance'
    and private.has_role(private.path_org(name), array['owner', 'admin', 'accounting']::public.app_role[])
    and array_length(storage.foldername(name), 1) = 2
    and name ~ '/[0-9a-f-]{36}[.](pdf|jpg|png)$'
    -- "objects.name": contacts has a name column too
    and exists (
      select 1 from public.contacts c
      where c.organization_id = private.path_org(objects.name)
        and c.id::text = (storage.foldername(objects.name))[2]
    )
  );

-- Only an upload no record points at.
create policy compliance_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'compliance'
    and private.has_role(private.path_org(name), array['owner', 'admin', 'accounting']::public.app_role[])
    and not private.compliance_file_recorded(name)
  );
