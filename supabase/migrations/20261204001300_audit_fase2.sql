-- Findings of the Phase 2 audit (docs/reviews/2026-12-04-auditoria-fase-2.md).

-- ALTO-1: a back date does not lift the block --------------------------------
-- No payment is dated in the future, and a sub must be payable today in New
-- York too, whatever date is typed. No exception, not even for the owner.

create or replace function private.check_bill_payment() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill public.bills;
  v_today date := (now() at time zone 'America/New_York')::date;
begin
  -- before row level security: say nothing to whoever may not pay
  if (select auth.uid()) is not null
     and not private.has_role(new.organization_id, array['owner', 'admin', 'accounting']::public.app_role[]) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if new.paid_on > v_today then
    raise exception 'payment_in_future' using errcode = '23514';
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
  if not public.sub_payable_on(v_bill.contact_id, greatest(new.paid_on, v_today)) then
    raise exception 'sub_not_payable' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- MEDIO-1: a wrong payment can be deleted ------------------------------------

-- One more change a waiver accepts: an unsigned incoming waiver is voided and
-- unlinked from a payment that is being deleted. Only delete_bill_payment does
-- it: it runs as the owner of the table, which no API role is.
create or replace function private.guard_lien_waiver() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and current_user = 'postgres'
     and old.direction = 'incoming' and old.status <> 'signed'
     and old.bill_payment_id is not null and new.bill_payment_id is null and new.status = 'void'
     and (to_jsonb(new) - '{status,bill_payment_id,updated_at}'::text[])
       = (to_jsonb(old) - '{status,bill_payment_id,updated_at}'::text[])
  then
    return new;
  end if;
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

create function public.delete_bill_payment(p_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.bill_payments;
begin
  select * into v_payment from public.bill_payments p where p.id = p_id;
  if v_payment.id is null
     or not private.has_role(v_payment.organization_id, array['owner', 'admin']::public.app_role[]) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  -- the bill first, as a new payment does; then the waivers, against a signature on its way
  perform 1 from public.bills b
  where b.organization_id = v_payment.organization_id and b.id = v_payment.bill_id
  for update;
  perform 1 from public.lien_waivers w
  where w.organization_id = v_payment.organization_id and w.bill_payment_id = p_id
  for update;
  if exists (
    select 1 from public.lien_waivers w
    where w.organization_id = v_payment.organization_id and w.bill_payment_id = p_id and w.status = 'signed'
  ) then
    raise exception 'waiver_signed' using errcode = '55000';
  end if;
  update public.lien_waivers w
  set status = 'void', bill_payment_id = null
  where w.organization_id = v_payment.organization_id and w.bill_payment_id = p_id;
  delete from public.bill_payments p where p.id = p_id;
end;
$$;

revoke all on function public.delete_bill_payment(uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_bill_payment(uuid) to authenticated;

-- MEDIO-2: a waiver says what was paid ---------------------------------------

revoke update (amount_cents) on public.lien_waivers from authenticated;

-- Incoming: exactly the payment to the sub. Outgoing: no more than the client's
-- payment. SECURITY DEFINER: it reads the payment whatever the caller sees.
create function private.check_waiver_amount() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_paid bigint;
begin
  if new.direction = 'incoming' then
    select p.amount_cents into v_paid from public.bill_payments p
    where p.organization_id = new.organization_id and p.id = new.bill_payment_id;
    if new.bill_payment_id is null or new.amount_cents <> v_paid then
      raise exception 'waiver_amount' using errcode = '23514';
    end if;
  else
    select p.amount_cents into v_paid from public.payments p
    where p.organization_id = new.organization_id and p.id = new.payment_id;
    -- an unknown payment is left to the foreign key
    if new.payment_id is null or new.amount_cents > v_paid then
      raise exception 'waiver_amount' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

-- name order: require_waiver_payment has already checked who asks and which job
create trigger require_waiver_value before insert or update of amount_cents on public.lien_waivers
  for each row execute function private.check_waiver_amount();

-- BAIXO-4: the scan is a fresh upload of whoever attaches it -----------------

create function private.require_fresh_scan() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not exists (
    select 1 from public.files f
    where f.organization_id = new.organization_id and f.job_id = new.job_id and f.id = new.upload_file_id
      and f.daily_log_id is null
      and f.uploaded_by = (select auth.uid())
      and f.created_at > now() - interval '30 minutes'
      and not exists (
        select 1 from public.bills b where b.organization_id = f.organization_id and b.file_id = f.id
      )
      and not exists (
        select 1 from public.job_expenses e where e.organization_id = f.organization_id and e.receipt_file_id = f.id
      )
  ) then
    raise exception 'waiver_scan' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.check_waiver_amount(), private.require_fresh_scan()
  from public, anon, authenticated, service_role;

create trigger require_fresh_scan before update of upload_file_id on public.lien_waivers
  for each row when (new.upload_file_id is not null) execute function private.require_fresh_scan();

-- BAIXO-1: nobody but owner and admin corrects their own hours ---------------

create or replace function public.edit_time_entry(p_id uuid, p_in timestamptz, p_out timestamptz, p_reason text)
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
  if v_entry.user_id = (select auth.uid())
     and not private.has_role(v_entry.organization_id, array['owner', 'admin']::public.app_role[]) then
    raise exception 'own_time_entry' using errcode = 'insufficient_privilege';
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

-- BAIXO-2: 25 MB per link per New York day, besides the 20 files -------------

alter table public.vendor_portal_links
  add column upload_bytes bigint not null default 0 check (upload_bytes between 0 and 26214400);

drop function public.portal_upload_allowed(uuid);

-- Takes one file of p_bytes out of today's allowance of the link, or says false.
create function public.portal_upload_allowed(p_link uuid, p_bytes bigint) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/New_York')::date;
begin
  if p_bytes is null or p_bytes <= 0 or p_bytes > 26214400 then
    return false;
  end if;
  update public.vendor_portal_links l
  set upload_count = case when l.upload_day = v_today then l.upload_count + 1 else 1 end,
      upload_bytes = case when l.upload_day = v_today then l.upload_bytes + p_bytes else p_bytes end,
      upload_day = v_today
  where l.id = p_link and l.revoked_at is null and l.expires_at > now()
    and (l.upload_day is distinct from v_today or (l.upload_count < 20 and l.upload_bytes + p_bytes <= 26214400));
  return found;
end;
$$;

revoke all on function public.portal_upload_allowed(uuid, bigint) from public, anon, authenticated, service_role;
grant execute on function public.portal_upload_allowed(uuid, bigint) to service_role;
