-- Bills to pay and payments to subs and vendors (Phase 2 spec §7.4, §7.5).
-- Roles as in src/lib/auth/permissions.ts: bills.read and bills.write are owner,
-- admin, pm and accounting; bills.approve and bills.pay are owner, admin and
-- accounting; field sees nothing. A sub without an accepted W-9, or without a
-- general liability COI valid on the payment date, is not paid: the database
-- refuses, whoever asks.

create type public.bill_status as enum ('submitted', 'approved', 'rejected', 'partially_paid', 'paid', 'void');
create type public.bill_source as enum ('internal', 'portal');

-- lets a bill require a purchase order of its own job and contact
alter table public.purchase_orders add unique (organization_id, job_id, contact_id, id);

create table public.bills (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_id uuid not null,
  contact_id uuid not null,
  purchase_order_id uuid,
  -- where the bill goes in job costing
  cost_type public.cost_type not null default 'subcontractor',
  cost_code_id uuid,
  -- the vendor's own invoice number
  vendor_ref text check (length(vendor_ref) <= 100),
  bill_date date not null,
  due_on date,
  amount_cents bigint not null check (amount_cents > 0),
  -- sum of bill_payments, kept by the database
  paid_cents bigint not null default 0,
  status public.bill_status not null default 'submitted',
  source public.bill_source not null default 'internal',
  file_id uuid,
  approved_by uuid references public.profiles (id),
  approved_at timestamptz,
  rejection_reason text check (length(rejection_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, job_id) references public.jobs (organization_id, id),
  foreign key (organization_id, contact_id) references public.contacts (organization_id, id),
  foreign key (organization_id, job_id, contact_id, purchase_order_id)
    references public.purchase_orders (organization_id, job_id, contact_id, id),
  foreign key (organization_id, cost_code_id) references public.cost_codes (organization_id, id),
  foreign key (organization_id, job_id, file_id) references public.files (organization_id, job_id, id),
  check (paid_cents >= 0 and paid_cents <= amount_cents),
  -- a status cannot claim money that is not there, nor hide money that is
  check (
    case status
      when 'paid' then paid_cents = amount_cents
      when 'partially_paid' then paid_cents > 0 and paid_cents < amount_cents
      else paid_cents = 0
    end
  ),
  check (status not in ('approved', 'partially_paid', 'paid') or approved_at is not null),
  check (rejection_reason is null or status in ('rejected', 'void'))
);

create index bills_job_idx on public.bills (organization_id, job_id, contact_id, purchase_order_id);
create index bills_contact_idx on public.bills (organization_id, contact_id);
create index bills_due_idx on public.bills (organization_id, status, due_on);
create index bills_cost_code_idx on public.bills (organization_id, cost_code_id);
create index bills_file_idx on public.bills (organization_id, job_id, file_id);
create index bills_approved_by_idx on public.bills (approved_by);

create table public.bill_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  bill_id uuid not null,
  amount_cents bigint not null check (amount_cents > 0),
  method public.payment_method not null,
  paid_on date not null,
  reference text check (length(reference) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, bill_id) references public.bills (organization_id, id)
);

create index bill_payments_bill_idx on public.bill_payments (organization_id, bill_id);
create index bill_payments_paid_on_idx on public.bill_payments (organization_id, paid_on);

-- Bills ------------------------------------------------------------------------

-- SECURITY DEFINER: it locks the order, which accounting may not update. It runs
-- before row level security, so it answers nothing to whoever may not write.
create function private.require_billable_order() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.po_status;
begin
  if new.purchase_order_id is null then
    return new;
  end if;
  if (select auth.uid()) is not null
     and not private.has_role(new.organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  -- waits for, and holds off, a void of the order
  select p.status into v_status from public.purchase_orders p
  where p.organization_id = new.organization_id and p.id = new.purchase_order_id
  for share;
  -- an unknown order is left to the foreign key
  if v_status in ('draft', 'declined', 'void') then
    raise exception 'this purchase order cannot be billed' using errcode = '55000';
  end if;
  return new;
end;
$$;

create function private.refuse_void_billed_order() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.bills b
    where b.organization_id = old.organization_id and b.purchase_order_id = old.id
      and b.status not in ('rejected', 'void')
  ) then
    raise exception 'purchase_order_has_bills' using errcode = '55000';
  end if;
  return new;
end;
$$;

-- For every role:
--   submitted -> approved, rejected or void
--   approved  -> void
--   rejected  -> void
-- approved, partially_paid and paid follow the payments (see the check above).
-- What was billed never changes: a wrong bill is voided and filed again.
create function private.guard_bill() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.organization_id, new.job_id, new.contact_id, new.purchase_order_id, new.amount_cents, new.source, new.created_at, new.created_by)
       is distinct from
     (old.id, old.organization_id, old.job_id, old.contact_id, old.purchase_order_id, old.amount_cents, old.source, old.created_at, old.created_by)
     or (new.status <> old.status and (old.status::text, new.status::text) not in (
           ('submitted', 'approved'), ('submitted', 'rejected'), ('submitted', 'void'),
           ('approved', 'void'), ('rejected', 'void'),
           ('approved', 'partially_paid'), ('approved', 'paid'),
           ('partially_paid', 'paid'), ('partially_paid', 'approved'),
           ('paid', 'partially_paid'), ('paid', 'approved')))
     or (new.rejection_reason is distinct from old.rejection_reason
         and not (new.status = 'rejected' and old.status = 'submitted'))
  then
    raise exception 'this part of a bill cannot be changed' using errcode = '55000';
  end if;

  -- who approved and when is the database's word
  if old.status = 'submitted' and new.status = 'approved' then
    new.approved_by := (select auth.uid());
    new.approved_at := now();
  else
    new.approved_by := old.approved_by;
    new.approved_at := old.approved_at;
  end if;
  return new;
end;
$$;

-- Payments ---------------------------------------------------------------------

-- SECURITY DEFINER: users cannot write paid_cents, and the bill is locked so two
-- payments cannot both fit in the same balance.
create function private.check_bill_payment() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill public.bills;
begin
  -- before row level security: say nothing to whoever may not pay
  if (select auth.uid()) is not null
     and not private.has_role(new.organization_id, array['owner', 'admin', 'accounting']::public.app_role[]) then
    raise exception 'permission denied' using errcode = '42501';
  end if;

  select * into v_bill from public.bills b
  where b.organization_id = new.organization_id and b.id = new.bill_id
  for update;
  if v_bill.id is null or v_bill.status not in ('approved', 'partially_paid') then
    raise exception 'bill_not_approved' using errcode = '55000';
  end if;
  if new.amount_cents > v_bill.amount_cents - v_bill.paid_cents then
    raise exception 'bill_over_balance' using errcode = '23514';
  end if;
  if not public.sub_payable_on(v_bill.contact_id, new.paid_on) then
    raise exception 'sub_not_payable' using errcode = '23514';
  end if;
  return new;
end;
$$;

create function private.apply_bill_payments() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.bill_payments := case when tg_op = 'DELETE' then old else new end;
  v_paid bigint;
begin
  perform 1 from public.bills b
  where b.organization_id = v_row.organization_id and b.id = v_row.bill_id
  for update;

  select coalesce(sum(p.amount_cents), 0) into v_paid from public.bill_payments p
  where p.organization_id = v_row.organization_id and p.bill_id = v_row.bill_id;

  -- same rule as billStatusAfter (src/lib/payables/rules.ts)
  update public.bills b
  set paid_cents = v_paid,
      status = case
        when v_paid >= b.amount_cents then 'paid'::public.bill_status
        when v_paid > 0 then 'partially_paid'::public.bill_status
        else 'approved'::public.bill_status
      end
  where b.organization_id = v_row.organization_id and b.id = v_row.bill_id;
  return null;
end;
$$;

create function private.freeze_bill_payment() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'a payment cannot be changed: delete it and record it again' using errcode = '55000';
end;
$$;

-- Contacts ---------------------------------------------------------------------

-- Only a sub is ever blocked, so taking that type away lifts the block: the pm
-- edits contacts but may not do this.
create function private.keep_sub_type() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.type = 'sub' and new.type <> 'sub' and (select auth.uid()) is not null
     and not private.has_role(old.organization_id, array['owner', 'admin', 'accounting']::public.app_role[]) then
    raise exception 'permission denied: only the office changes a subcontractor into something else' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function
  private.require_billable_order(), private.refuse_void_billed_order(), private.guard_bill(),
  private.check_bill_payment(), private.apply_bill_payments(), private.freeze_bill_payment(), private.keep_sub_type()
  from public, anon, authenticated, service_role;

-- reuses the purchase order rule: sub or vendor
create trigger require_vendor_contact before insert on public.bills
  for each row execute function private.require_vendor_contact();
create trigger require_billable_order before insert on public.bills
  for each row execute function private.require_billable_order();
create trigger guard_bill before update on public.bills
  for each row execute function private.guard_bill();
-- name order: freeze_purchase_order has already accepted the transition
create trigger refuse_void_billed_order before update of status on public.purchase_orders
  for each row when (new.status = 'void' and old.status <> 'void')
  execute function private.refuse_void_billed_order();
create trigger check_bill_payment before insert on public.bill_payments
  for each row execute function private.check_bill_payment();
create trigger apply_bill_payments after insert or delete on public.bill_payments
  for each row execute function private.apply_bill_payments();
create trigger freeze_bill_payment before update on public.bill_payments
  for each row execute function private.freeze_bill_payment();
create trigger keep_sub_type before update of type on public.contacts
  for each row execute function private.keep_sub_type();

create trigger set_updated_at before update on public.bills
  for each row execute function private.set_updated_at();

-- Privileges -------------------------------------------------------------------
-- No user deletes a bill (it is voided) and no user edits a payment.

revoke all on public.bills, public.bill_payments from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.bills, public.bill_payments to service_role;
grant select on public.bills to authenticated;
grant select, delete on public.bill_payments to authenticated;

-- status, balance, source and approval are set by the database or the server only
grant insert (
  organization_id, job_id, contact_id, purchase_order_id, cost_type, cost_code_id, vendor_ref, bill_date, due_on,
  amount_cents, file_id
) on public.bills to authenticated;
grant update (status, rejection_reason) on public.bills to authenticated;
grant insert (organization_id, bill_id, amount_cents, method, paid_on, reference) on public.bill_payments to authenticated;

-- Row level security ---------------------------------------------------------

alter table public.bills enable row level security;
alter table public.bill_payments enable row level security;

create policy bills_select on public.bills
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]));
create policy bills_insert on public.bills
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]));
create policy bills_update on public.bills
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));

create policy bill_payments_select on public.bill_payments
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]));
create policy bill_payments_insert on public.bill_payments
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
create policy bill_payments_delete on public.bill_payments
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
