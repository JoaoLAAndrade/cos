-- Purchase orders and work orders to subs and vendors (Phase 2 spec §7.3).
-- Cost only: no sell price and no markup. Sending freezes a snapshot; the
-- vendor accepts or declines on the portal, through the server. Roles as in
-- src/lib/auth/permissions.ts: po.read is owner, admin, pm and accounting;
-- po.write is owner, admin and pm; field sees nothing.

create type public.po_kind as enum ('purchase_order', 'work_order');
create type public.po_status as enum ('draft', 'sent', 'accepted', 'declined', 'void', 'closed');

-- Numbering: both kinds share the PO sequence ---------------------------------

alter table public.document_counters drop constraint document_counters_kind_check;
alter table public.document_counters add constraint document_counters_kind_check
  check (kind in ('estimate', 'proposal', 'change_order', 'invoice', 'purchase_order'));

-- "create or replace" keeps its existing privileges.
create or replace function public.next_document_number(p_org uuid, p_kind text) returns text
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
    when 'purchase_order' then 'PO'
  end;
  v_number bigint;
begin
  if (select auth.role()) is distinct from 'service_role'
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

-- Tables ---------------------------------------------------------------------

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  -- no cascade: signed documents are kept
  organization_id uuid not null references public.organizations (id),
  job_id uuid not null,
  contact_id uuid not null,
  kind public.po_kind not null default 'purchase_order',
  -- filled from the PO counter (see trigger below)
  number text not null check (btrim(number) <> ''),
  status public.po_status not null default 'draft',
  issued_on date,
  scope text check (length(scope) <= 5000),
  language text not null default 'en' check (language in ('en', 'pt-BR')),
  snapshot jsonb,
  document_hash text check (document_hash ~ '^[0-9a-f]{64}$'),
  accepted_at timestamptz,
  accepted_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  -- lets a bill require a purchase order of its own job
  unique (organization_id, job_id, id),
  unique (organization_id, number),
  check (status in ('draft', 'void') or num_nulls(snapshot, document_hash, issued_on) = 0),
  check (status <> 'accepted' or num_nulls(accepted_at, accepted_by_name) = 0),
  foreign key (organization_id, job_id) references public.jobs (organization_id, id),
  foreign key (organization_id, contact_id) references public.contacts (organization_id, id)
);

create index purchase_orders_job_idx on public.purchase_orders (organization_id, job_id);
create index purchase_orders_contact_idx on public.purchase_orders (organization_id, contact_id);

create table public.purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  purchase_order_id uuid not null,
  budget_line_id uuid,
  cost_type public.cost_type not null,
  cost_code_id uuid,
  description text not null check (btrim(description) <> '' and length(description) <= 1000),
  qty numeric(12, 3) not null default 0 check (qty >= 0),
  unit public.unit not null,
  unit_cost_cents bigint not null default 0 check (unit_cost_cents >= 0),
  amount_cents bigint not null default 0,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  -- same rounding as poLineAmount (src/lib/purchasing/rules.ts)
  check (amount_cents = round(qty * unit_cost_cents)),
  foreign key (organization_id, purchase_order_id)
    references public.purchase_orders (organization_id, id) on delete cascade,
  foreign key (organization_id, budget_line_id) references public.budget_lines (organization_id, id),
  foreign key (organization_id, cost_code_id) references public.cost_codes (organization_id, id)
);

create index purchase_order_lines_order_idx on public.purchase_order_lines (organization_id, purchase_order_id);
create index purchase_order_lines_budget_line_idx on public.purchase_order_lines (organization_id, budget_line_id);
create index purchase_order_lines_cost_code_idx on public.purchase_order_lines (organization_id, cost_code_id);

-- Signatures now cover purchase orders; po.read sees the ones of those.
alter table public.signatures drop constraint signatures_document_type_check;
alter table public.signatures add constraint signatures_document_type_check
  check (document_type in ('proposal', 'change_order', 'purchase_order'));

create policy signatures_select_purchase_order on public.signatures
  for select to authenticated
  using (
    document_type = 'purchase_order'
    and private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[])
  );

-- Triggers -------------------------------------------------------------------

-- SECURITY INVOKER: whoever writes a purchase order reads contacts. A contact
-- that does not exist is left to the foreign key.
create function private.require_vendor_contact() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.contacts c
    where c.organization_id = new.organization_id and c.id = new.contact_id
      and c.type not in ('sub', 'vendor')
  ) then
    raise exception 'a purchase order goes to a sub or a vendor' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- As definer it may call the counter, which checks that the user is a member.
create function private.set_purchase_order_number() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.number is null then
    new.number := public.next_document_number(new.organization_id, 'purchase_order');
  end if;
  return new;
end;
$$;

-- For every role:
--   draft    -> sent (see send_purchase_order) or void
--   sent     -> accepted or declined (server only), or void
--   accepted -> closed or void
--   declined -> void
-- Only a draft changes its content or is deleted.
create function private.freeze_purchase_order() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'only draft purchase orders can be deleted: this one cannot be changed' using errcode = '55000';
    end if;
    return old;
  end if;

  if (new.id, new.organization_id, new.job_id, new.number, new.created_at)
       is distinct from (old.id, old.organization_id, old.job_id, old.number, old.created_at)
     or (old.status <> 'draft'
         and (new.contact_id, new.kind, new.scope, new.language, new.snapshot, new.document_hash, new.issued_on)
           is distinct from (old.contact_id, old.kind, old.scope, old.language, old.snapshot, old.document_hash, old.issued_on))
     or (new.status <> old.status and (old.status::text, new.status::text) not in (
           ('draft', 'sent'), ('draft', 'void'), ('sent', 'accepted'), ('sent', 'declined'), ('sent', 'void'),
           ('accepted', 'closed'), ('accepted', 'void'), ('declined', 'void')))
     or ((new.accepted_at, new.accepted_by_name) is distinct from (old.accepted_at, old.accepted_by_name)
         and not (old.status = 'sent' and new.status = 'accepted'))
  then
    raise exception 'this part of a purchase order cannot be changed' using errcode = '55000';
  end if;

  -- the vendor decides through the server, never a signed-in user
  if new.status <> old.status and new.status in ('accepted', 'declined') and (select auth.uid()) is not null then
    raise exception 'permission denied: only the vendor accepts or declines' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Same rule and lock as require_draft_change_order.
create function private.require_draft_purchase_order() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.po_status;
begin
  if tg_op <> 'INSERT' then
    select p.status into v_status from public.purchase_orders p
    where p.organization_id = old.organization_id and p.id = old.purchase_order_id
    for no key update;
    if v_status <> 'draft' then
      raise exception 'only draft purchase orders can be changed' using errcode = '55000';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  select p.status into v_status from public.purchase_orders p
  where p.organization_id = new.organization_id and p.id = new.purchase_order_id
  for no key update;
  if v_status <> 'draft' then
    raise exception 'only draft purchase orders can be changed' using errcode = '55000';
  end if;
  return new;
end;
$$;

-- SECURITY DEFINER: pm cannot read budget_lines (they carry the price).
create function private.require_job_budget_line() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job uuid;
begin
  if new.budget_line_id is null then
    return new;
  end if;
  select p.job_id into v_job from public.purchase_orders p
  where p.organization_id = new.organization_id and p.id = new.purchase_order_id;
  if v_job is not null and not exists (
    select 1 from public.budget_lines l
    join public.budgets b on b.organization_id = l.organization_id and b.id = l.budget_id
    where l.organization_id = new.organization_id and l.id = new.budget_line_id and b.job_id = v_job
  ) then
    raise exception 'budget line of another job' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke all on function
  private.require_vendor_contact(), private.set_purchase_order_number(), private.freeze_purchase_order(),
  private.require_draft_purchase_order(), private.require_job_budget_line()
  from public, anon, authenticated, service_role;

-- same event: triggers run in name order, so no number is spent on a refused row
create trigger require_vendor_contact before insert or update of contact_id on public.purchase_orders
  for each row execute function private.require_vendor_contact();
create trigger set_purchase_order_number before insert on public.purchase_orders
  for each row execute function private.set_purchase_order_number();
create trigger freeze_purchase_order before update or delete on public.purchase_orders
  for each row execute function private.freeze_purchase_order();
create trigger require_draft_purchase_order before insert or update or delete on public.purchase_order_lines
  for each row execute function private.require_draft_purchase_order();
create trigger require_job_budget_line before insert or update of budget_line_id on public.purchase_order_lines
  for each row execute function private.require_job_budget_line();

create trigger set_updated_at before update on public.purchase_orders
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.purchase_order_lines
  for each row execute function private.set_updated_at();

-- RPCs -------------------------------------------------------------------------

-- The only way to "sent". Users cannot write snapshot, hash or date, and the
-- snapshot must say what the database says: the lines themselves are compared.
create function public.send_purchase_order(p_po uuid, p_snapshot jsonb, p_hash text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_po public.purchase_orders;
  v_lines jsonb;
  v_total bigint;
begin
  select * into v_po from public.purchase_orders p where p.id = p_po;
  if v_po.id is null
     or not private.has_role(v_po.organization_id, array['owner', 'admin', 'pm']::public.app_role[]) then
    raise exception 'permission denied' using errcode = '42501';
  end if;

  -- line writes lock this row, so the lines are stable from here
  select * into v_po from public.purchase_orders p where p.id = p_po for update;
  if v_po.status <> 'draft' then
    raise exception 'only draft purchase orders can be sent' using errcode = '55000';
  end if;

  select jsonb_agg(jsonb_build_object(
             'description', l.description, 'qty', l.qty, 'unit', l.unit,
             'unitCostCents', l.unit_cost_cents, 'amountCents', l.amount_cents)
           order by l.sort_order, l.created_at, l.id),
         sum(l.amount_cents)
  into v_lines, v_total
  from public.purchase_order_lines l
  where l.organization_id = v_po.organization_id and l.purchase_order_id = v_po.id;

  if v_lines is null
     or v_lines is distinct from p_snapshot -> 'lines'
     or v_total is distinct from (p_snapshot ->> 'totalCents')::bigint
     or p_snapshot ->> 'number' is distinct from v_po.number
     or p_snapshot ->> 'kind' is distinct from v_po.kind::text
     or p_snapshot ->> 'language' is distinct from v_po.language
     or p_snapshot ->> 'scope' is distinct from nullif(regexp_replace(v_po.scope, '^\s+|\s+$', '', 'g'), '')
     or p_snapshot -> 'vendor' ->> 'name' is distinct from (
          select c.name from public.contacts c
          where c.organization_id = v_po.organization_id and c.id = v_po.contact_id and c.type in ('sub', 'vendor'))
     or p_snapshot ->> 'issuedOn' is null
  then
    raise exception 'snapshot does not match the purchase order' using errcode = '55000';
  end if;

  update public.purchase_orders p
  set status = 'sent', snapshot = p_snapshot, document_hash = p_hash,
      issued_on = (p_snapshot ->> 'issuedOn')::date
  where p.id = v_po.id;
end;
$$;

-- Called by the server only, after it received the token of a portal link:
-- p_contact is the contact of that link.
create function public.accept_purchase_order(
  p_po uuid, p_contact uuid, p_signer_name text, p_signature_path text, p_ip text, p_user_agent text
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_po public.purchase_orders;
begin
  select * into v_po from public.purchase_orders p
  where p.id = p_po and p.contact_id = p_contact
  for update;

  if v_po.status = 'accepted' then
    return jsonb_build_object('status', 'already_accepted');
  end if;
  if v_po.id is null or v_po.status <> 'sent' then
    return jsonb_build_object('status', 'invalid');
  end if;

  insert into public.signatures (
    organization_id, document_type, document_id, action, signer_name, signature_path,
    consent, ip, user_agent, document_hash
  ) values (
    v_po.organization_id, 'purchase_order', v_po.id, 'accepted', btrim(p_signer_name),
    p_signature_path, true, p_ip, p_user_agent, v_po.document_hash
  );

  update public.purchase_orders p
  set status = 'accepted', accepted_at = now(), accepted_by_name = btrim(p_signer_name)
  where p.id = v_po.id;

  return jsonb_build_object('status', 'accepted');
end;
$$;

create function public.decline_purchase_order(
  p_po uuid, p_contact uuid, p_signer_name text, p_reason text, p_ip text, p_user_agent text
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_po public.purchase_orders;
begin
  select * into v_po from public.purchase_orders p
  where p.id = p_po and p.contact_id = p_contact
  for update;

  if v_po.status = 'declined' then
    return jsonb_build_object('status', 'already_declined');
  end if;
  if v_po.id is null or v_po.status <> 'sent' then
    return jsonb_build_object('status', 'invalid');
  end if;

  insert into public.signatures (
    organization_id, document_type, document_id, action, signer_name, consent,
    ip, user_agent, document_hash, decline_reason
  ) values (
    v_po.organization_id, 'purchase_order', v_po.id, 'declined', btrim(p_signer_name), false,
    p_ip, p_user_agent, v_po.document_hash, nullif(btrim(p_reason), '')
  );

  update public.purchase_orders p set status = 'declined' where p.id = v_po.id;

  return jsonb_build_object('status', 'declined');
end;
$$;

-- Privileges -----------------------------------------------------------------

revoke all on public.purchase_orders, public.purchase_order_lines from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.purchase_orders, public.purchase_order_lines to service_role;
grant select, delete on public.purchase_orders, public.purchase_order_lines to authenticated;

-- number, snapshot, dates and acceptance are set by the database or the server only
grant insert (organization_id, job_id, contact_id, kind, scope, language) on public.purchase_orders to authenticated;
grant update (contact_id, kind, scope, language, status) on public.purchase_orders to authenticated;

grant insert (
  organization_id, purchase_order_id, budget_line_id, cost_type, cost_code_id, description, qty, unit,
  unit_cost_cents, amount_cents, sort_order
) on public.purchase_order_lines to authenticated;
grant update (
  budget_line_id, cost_type, cost_code_id, description, qty, unit, unit_cost_cents, amount_cents, sort_order
) on public.purchase_order_lines to authenticated;

revoke all on function
  public.send_purchase_order(uuid, jsonb, text),
  public.accept_purchase_order(uuid, uuid, text, text, text, text),
  public.decline_purchase_order(uuid, uuid, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.send_purchase_order(uuid, jsonb, text) to authenticated;
grant execute on function
  public.accept_purchase_order(uuid, uuid, text, text, text, text),
  public.decline_purchase_order(uuid, uuid, text, text, text, text)
  to service_role;

-- Row level security ---------------------------------------------------------

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_lines enable row level security;

create policy purchase_orders_select on public.purchase_orders
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]));
create policy purchase_orders_insert on public.purchase_orders
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'pm']::public.app_role[]));
create policy purchase_orders_update on public.purchase_orders
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'pm']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin', 'pm']::public.app_role[]));
-- a sent order is history: it is voided, never deleted
create policy purchase_orders_delete on public.purchase_orders
  for delete to authenticated
  using (status = 'draft' and private.has_role(organization_id, array['owner', 'admin', 'pm']::public.app_role[]));

create policy purchase_order_lines_select on public.purchase_order_lines
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]));
create policy purchase_order_lines_insert on public.purchase_order_lines
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'pm']::public.app_role[]));
create policy purchase_order_lines_update on public.purchase_order_lines
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'pm']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin', 'pm']::public.app_role[]));
create policy purchase_order_lines_delete on public.purchase_order_lines
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'pm']::public.app_role[]));
