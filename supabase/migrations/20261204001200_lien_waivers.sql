-- Georgia lien waivers, both directions (Phase 2 spec §7.7, §8). Roles as in
-- src/lib/auth/permissions.ts: waivers.outgoing.prepare is owner, admin and
-- accounting; waivers.outgoing.sign is owner and admin; waivers.incoming.read is
-- owner, admin, pm and accounting; waivers.incoming.manage is owner, admin and
-- accounting; field sees nothing. A signed or void waiver never changes.

-- Job: what the statutory form asks about the property -------------------------

alter table public.jobs
  add column property_city text check (length(property_city) <= 100),
  add column property_county text check (length(property_county) <= 100),
  add column property_owner_name text check (length(property_owner_name) <= 200),
  add column hired_by_name text check (length(hired_by_name) <= 200),
  add column property_legal_description text check (length(property_legal_description) <= 2000);

grant insert (property_city, property_county, property_owner_name, hired_by_name, property_legal_description)
  on public.jobs to authenticated;
grant update (property_city, property_county, property_owner_name, hired_by_name, property_legal_description)
  on public.jobs to authenticated;

-- Waivers ----------------------------------------------------------------------

create type public.waiver_direction as enum ('outgoing', 'incoming');
create type public.waiver_form as enum ('interim', 'final');
create type public.waiver_status as enum ('draft', 'requested', 'signed', 'void');

create table public.lien_waivers (
  id uuid primary key default gen_random_uuid(),
  -- no cascade: signed documents are kept
  organization_id uuid not null references public.organizations (id),
  job_id uuid not null,
  direction public.waiver_direction not null,
  form public.waiver_form not null,
  status public.waiver_status not null default 'draft',
  amount_cents bigint not null check (amount_cents > 0),
  through_date date,
  -- outgoing: the client payment; incoming: the payment to the sub
  payment_id uuid,
  bill_payment_id uuid,
  contact_id uuid,
  -- the blanks of the form (src/lib/lien-waivers/fill.ts)
  county text not null default '' check (length(county) <= 100),
  contractor_name text not null default '' check (length(contractor_name) <= 200),
  work_description text not null default '' check (length(work_description) <= 1000),
  project_title text not null default '' check (length(project_title) <= 200),
  city text not null default '' check (length(city) <= 100),
  property_county text not null default '' check (length(property_county) <= 100),
  owner_name text not null default '' check (length(owner_name) <= 200),
  property_description text not null default '' check (length(property_description) <= 2000),
  signer_company text check (length(signer_company) <= 200),
  signer_address text check (length(signer_address) <= 300),
  form_text_version text not null default 'ga-44-14-366-2021',
  -- set on signing
  signer_name text check (length(btrim(signer_name)) between 2 and 200),
  signature_path text,
  signed_pdf_path text,
  document_hash text check (document_hash ~ '^[0-9a-f]{64}$'),
  signed_at timestamptz,
  -- a waiver signed on paper and scanned
  upload_file_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  -- the interim form prints a through date; the final form has none
  check ((form = 'interim') = (through_date is not null)),
  check (
    case direction
      when 'outgoing' then num_nonnulls(contact_id, bill_payment_id, upload_file_id) = 0 and status <> 'requested'
      else contact_id is not null and payment_id is null
    end
  ),
  check (upload_file_id is null or status = 'signed'),
  check (
    status <> 'signed'
    or (signed_at is not null
        and (upload_file_id is not null or num_nulls(signer_name, signature_path, signed_pdf_path, document_hash) = 0))
  ),
  foreign key (organization_id, job_id) references public.jobs (organization_id, id),
  foreign key (organization_id, contact_id) references public.contacts (organization_id, id),
  foreign key (organization_id, payment_id) references public.payments (organization_id, id),
  foreign key (organization_id, bill_payment_id) references public.bill_payments (organization_id, id),
  foreign key (organization_id, job_id, upload_file_id) references public.files (organization_id, job_id, id)
);

create index lien_waivers_job_idx on public.lien_waivers (organization_id, job_id);
create index lien_waivers_contact_idx on public.lien_waivers (organization_id, contact_id);
create index lien_waivers_status_idx on public.lien_waivers (organization_id, status);
create index lien_waivers_payment_idx on public.lien_waivers (organization_id, payment_id);
create index lien_waivers_bill_payment_idx on public.lien_waivers (organization_id, bill_payment_id);
create index lien_waivers_upload_idx on public.lien_waivers (organization_id, job_id, upload_file_id);

-- Signatures now cover lien waivers (signatures_select already limits them to finance).
alter table public.signatures drop constraint signatures_document_type_check;
alter table public.signatures add constraint signatures_document_type_check
  check (document_type in ('proposal', 'change_order', 'purchase_order', 'lien_waiver'));

-- Triggers ---------------------------------------------------------------------

-- SECURITY DEFINER: it reads invoices and bills whatever the caller sees. It runs
-- before row level security, so it answers nothing to whoever may not write.
create function private.require_waiver_payment() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and not private.has_role(new.organization_id, array['owner', 'admin', 'accounting']::public.app_role[]) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  -- an unknown payment is left to the foreign key
  if exists (
    select 1 from public.payments p
    join public.invoices i on i.organization_id = p.organization_id and i.id = p.invoice_id
    where p.organization_id = new.organization_id and p.id = new.payment_id and i.job_id <> new.job_id
  ) then
    raise exception 'payment of another job' using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from public.bill_payments p
    join public.bills b on b.organization_id = p.organization_id and b.id = p.bill_id
    where p.organization_id = new.organization_id and p.id = new.bill_payment_id
      and (b.job_id, b.contact_id) is distinct from (new.job_id, new.contact_id)
  ) then
    raise exception 'bill payment of another job or contact' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- For every role: signed and void are final, and a waiver never moves to another
-- job, contact or payment. The signing time is the database clock.
create function private.guard_lien_waiver() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' and old.status in ('signed', 'void') then
    raise exception 'a signed or void waiver cannot be changed' using errcode = '55000';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if tg_op = 'UPDATE'
     and (new.id, new.organization_id, new.job_id, new.direction, new.contact_id, new.payment_id, new.bill_payment_id, new.created_at)
       is distinct from
       (old.id, old.organization_id, old.job_id, old.direction, old.contact_id, old.payment_id, old.bill_payment_id, old.created_at)
  then
    raise exception 'this part of a waiver cannot be changed' using errcode = '55000';
  end if;
  new.signed_at := case when new.status = 'signed' then now() end;
  return new;
end;
$$;

revoke all on function private.require_waiver_payment(), private.guard_lien_waiver()
  from public, anon, authenticated, service_role;

create trigger require_waiver_payment before insert on public.lien_waivers
  for each row execute function private.require_waiver_payment();
create trigger guard_lien_waiver before insert or update or delete on public.lien_waivers
  for each row execute function private.guard_lien_waiver();
create trigger set_updated_at before update on public.lien_waivers
  for each row execute function private.set_updated_at();

-- RPCs -------------------------------------------------------------------------

-- The only way an outgoing waiver is signed. The caller stores the signature
-- image and the PDF; the PDF path is fixed here.
create function public.sign_outgoing_waiver(p_id uuid, p_signer_name text, p_signature_path text, p_hash text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_waiver public.lien_waivers;
begin
  select * into v_waiver from public.lien_waivers w where w.id = p_id;
  if v_waiver.id is null
     or not private.has_role(v_waiver.organization_id, array['owner', 'admin']::public.app_role[]) then
    raise exception 'permission denied' using errcode = '42501';
  end if;

  select * into v_waiver from public.lien_waivers w where w.id = p_id for update;
  if v_waiver.direction <> 'outgoing' or v_waiver.status <> 'draft' then
    raise exception 'only a draft outgoing waiver can be signed' using errcode = '55000';
  end if;
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$'
     or p_signature_path is null or not starts_with(p_signature_path, v_waiver.organization_id::text || '/') then
    raise exception 'invalid signature' using errcode = '22023';
  end if;

  insert into public.signatures (
    organization_id, document_type, document_id, action, signer_name, signature_path, consent, document_hash
  ) values (
    v_waiver.organization_id, 'lien_waiver', v_waiver.id, 'accepted', btrim(p_signer_name), p_signature_path, true, p_hash
  );

  update public.lien_waivers w
  set status = 'signed', signer_name = btrim(p_signer_name), signature_path = p_signature_path, document_hash = p_hash,
      signed_pdf_path = w.organization_id::text || '/' || w.job_id::text || '/waiver-' || w.id::text || '.pdf'
  where w.id = v_waiver.id;
end;
$$;

-- Called by the server only, after it received the token of a portal link:
-- p_contact is the contact of that link.
create function public.sign_incoming_waiver(
  p_id uuid, p_contact uuid, p_signer_name text, p_signature_path text, p_hash text, p_ip text, p_user_agent text
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_waiver public.lien_waivers;
begin
  select * into v_waiver from public.lien_waivers w
  where w.id = p_id and w.contact_id = p_contact and w.direction = 'incoming'
  for update;

  if v_waiver.status = 'signed' then
    return jsonb_build_object('status', 'already_signed');
  end if;
  if v_waiver.id is null or v_waiver.status <> 'requested' then
    return jsonb_build_object('status', 'invalid');
  end if;
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$'
     or p_signature_path is null or not starts_with(p_signature_path, v_waiver.organization_id::text || '/') then
    raise exception 'invalid signature' using errcode = '22023';
  end if;

  insert into public.signatures (
    organization_id, document_type, document_id, action, signer_name, signature_path,
    consent, ip, user_agent, document_hash
  ) values (
    v_waiver.organization_id, 'lien_waiver', v_waiver.id, 'accepted', btrim(p_signer_name),
    p_signature_path, true, p_ip, p_user_agent, p_hash
  );

  update public.lien_waivers w
  set status = 'signed', signer_name = btrim(p_signer_name), signature_path = p_signature_path, document_hash = p_hash,
      signed_pdf_path = w.organization_id::text || '/' || w.job_id::text || '/waiver-' || w.id::text || '.pdf'
  where w.id = v_waiver.id;

  return jsonb_build_object('status', 'signed');
end;
$$;

-- Privileges -------------------------------------------------------------------

revoke all on public.lien_waivers from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.lien_waivers to service_role;
grant select, delete on public.lien_waivers to authenticated;

-- signature, hash, PDF and signing time are written by the signing functions only
grant insert (
  organization_id, job_id, direction, form, status, amount_cents, through_date, payment_id, bill_payment_id,
  contact_id, county, contractor_name, work_description, project_title, city, property_county, owner_name,
  property_description, signer_company, signer_address
) on public.lien_waivers to authenticated;
grant update (
  form, status, amount_cents, through_date, county, contractor_name, work_description, project_title, city,
  property_county, owner_name, property_description, signer_company, signer_address, upload_file_id
) on public.lien_waivers to authenticated;

revoke all on function public.sign_outgoing_waiver(uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.sign_outgoing_waiver(uuid, text, text, text) to authenticated;
revoke all on function public.sign_incoming_waiver(uuid, uuid, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.sign_incoming_waiver(uuid, uuid, text, text, text, text, text) to service_role;

alter table public.lien_waivers enable row level security;

create policy lien_waivers_select on public.lien_waivers
  for select to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[])
    or (direction = 'incoming' and private.has_role(organization_id, array['pm']::public.app_role[]))
  );
create policy lien_waivers_insert on public.lien_waivers
  for insert to authenticated
  with check (
    private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[])
    and (status = 'draft' or (direction = 'incoming' and status = 'requested'))
  );
-- a user never signs here: outgoing goes through sign_outgoing_waiver; incoming
-- becomes signed only with the scanned paper
create policy lien_waivers_update on public.lien_waivers
  for update to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[])
    and status in ('draft', 'requested')
  )
  with check (
    private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[])
    and (status <> 'signed' or (direction = 'incoming' and upload_file_id is not null))
  );
create policy lien_waivers_delete on public.lien_waivers
  for delete to authenticated
  using (
    private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[])
    and status = 'draft'
  );
