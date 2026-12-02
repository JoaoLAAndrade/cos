-- Finance: budget, invoices and payments.
-- paid_cents and the invoice status are kept by the database. An invoice can only
-- change while it is a draft, and it can never be paid beyond its total.

create type public.invoice_kind as enum ('deposit', 'final', 'change_order');
create type public.invoice_status as enum ('draft', 'sent', 'partially_paid', 'paid', 'void');
create type public.payment_method as enum ('check', 'zelle', 'ach', 'cash', 'card', 'other');

-- Tables ---------------------------------------------------------------------

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_id uuid not null,
  estimate_id uuid not null,
  contract_total_cents bigint not null check (contract_total_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  -- one budget per job
  unique (organization_id, job_id),
  foreign key (organization_id, job_id)
    references public.jobs (organization_id, id),
  foreign key (organization_id, estimate_id)
    references public.estimates (organization_id, id)
);

create index budgets_organization_estimate_idx on public.budgets (organization_id, estimate_id);

create table public.budget_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  budget_id uuid not null,
  -- the change_orders migration adds the foreign key
  change_order_id uuid,
  cost_type public.cost_type not null,
  cost_code_id uuid,
  description text not null check (btrim(description) <> ''),
  qty numeric(12, 3) not null check (qty >= 0),
  unit public.unit not null,
  cost_cents bigint not null check (cost_cents >= 0),
  price_cents bigint not null check (price_cents >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, budget_id)
    references public.budgets (organization_id, id) on delete cascade,
  foreign key (organization_id, cost_code_id)
    references public.cost_codes (organization_id, id)
);

create index budget_lines_organization_budget_idx on public.budget_lines (organization_id, budget_id);
create index budget_lines_organization_cost_code_idx
  on public.budget_lines (organization_id, cost_code_id);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_id uuid not null,
  -- filled from the INV counter when omitted (see trigger below)
  number text not null check (btrim(number) <> ''),
  kind public.invoice_kind not null,
  -- the change_orders migration adds the foreign key
  change_order_id uuid,
  status public.invoice_status not null default 'draft',
  -- stamped the first time the status becomes sent
  sent_at timestamptz,
  issue_date date not null default ((now() at time zone 'America/New_York')::date),
  due_date date,
  language text not null default 'en' check (language in ('en', 'pt-BR')),
  subtotal_cents bigint not null default 0 check (subtotal_cents >= 0),
  tax_cents bigint not null default 0 check (tax_cents >= 0),
  total_cents bigint not null default 0 check (total_cents >= 0),
  paid_cents bigint not null default 0,
  public_token_hash text unique,
  token_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  unique (organization_id, number),
  check (total_cents = subtotal_cents + tax_cents),
  check (paid_cents between 0 and total_cents),
  foreign key (organization_id, job_id)
    references public.jobs (organization_id, id)
);

create index invoices_organization_job_idx on public.invoices (organization_id, job_id);

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  invoice_id uuid not null,
  description text not null check (btrim(description) <> ''),
  qty numeric(12, 3) not null default 1 check (qty >= 0),
  unit public.unit not null default 'each',
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  amount_cents bigint not null check (amount_cents >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, invoice_id)
    references public.invoices (organization_id, id) on delete cascade
);

create index invoice_lines_organization_invoice_idx
  on public.invoice_lines (organization_id, invoice_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  invoice_id uuid not null,
  amount_cents bigint not null check (amount_cents > 0),
  method public.payment_method not null,
  paid_on date not null default ((now() at time zone 'America/New_York')::date),
  reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  -- no cascade: an invoice that holds money cannot be deleted
  foreign key (organization_id, invoice_id)
    references public.invoices (organization_id, id)
);

create index payments_organization_invoice_idx on public.payments (organization_id, invoice_id);

-- Triggers -------------------------------------------------------------------

-- SECURITY INVOKER: next_document_number checks the caller's membership.
create function private.set_invoice_number() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.number is null then
    new.number := public.next_document_number(new.organization_id, 'invoice');
  end if;
  return new;
end;
$$;

-- Same rule as invoiceStatus in src/lib/invoicing. Also freezes the content of an
-- invoice that already left draft, for every role.
create function private.set_invoice_status() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status <> 'draft' and (
    new.organization_id, new.job_id, new.number, new.kind, new.change_order_id,
    new.issue_date, new.due_date, new.language,
    new.subtotal_cents, new.tax_cents, new.total_cents
  ) is distinct from (
    old.organization_id, old.job_id, old.number, old.kind, old.change_order_id,
    old.issue_date, old.due_date, old.language,
    old.subtotal_cents, old.tax_cents, old.total_cents
  ) then
    raise exception 'only draft invoices can be changed' using errcode = '55000';
  end if;

  if new.status = 'sent' then
    new.sent_at := coalesce(new.sent_at, now());
  end if;

  if new.status <> 'void' then
    new.status := case
      when new.paid_cents > 0 and new.paid_cents >= new.total_cents then 'paid'
      when new.paid_cents > 0 then 'partially_paid'
      when new.sent_at is not null then 'sent'
      else 'draft'
    end::public.invoice_status;
  end if;
  return new;
end;
$$;

-- SECURITY INVOKER: a non-member finds no invoice here and is then stopped by
-- RLS. A missing invoice also means it is being deleted (cascade).
create function private.require_draft_invoice() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.invoice_status;
begin
  if tg_op <> 'INSERT' then
    select i.status into v_status from public.invoices i
    where i.organization_id = old.organization_id and i.id = old.invoice_id
    for share;
    if v_status <> 'draft' then
      raise exception 'only draft invoices can be changed' using errcode = '55000';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  select i.status into v_status from public.invoices i
  where i.organization_id = new.organization_id and i.id = new.invoice_id
  for share;
  if v_status <> 'draft' then
    raise exception 'only draft invoices can be changed' using errcode = '55000';
  end if;
  return new;
end;
$$;

-- Recalculates one invoice from its payments. The row lock serializes concurrent
-- payments; "no key" so it does not deadlock with the foreign key check.
create function private.refresh_invoice_paid(p_org uuid, p_invoice uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total bigint;
  v_paid bigint;
begin
  select i.total_cents into v_total from public.invoices i
  where i.organization_id = p_org and i.id = p_invoice
  for no key update;
  -- unknown invoice: the foreign key rejects the payment
  if not found then
    return;
  end if;

  select coalesce(sum(p.amount_cents), 0) into v_paid from public.payments p
  where p.organization_id = p_org and p.invoice_id = p_invoice;
  if v_paid > v_total then
    raise exception 'payment exceeds the invoice balance' using errcode = '23514';
  end if;

  update public.invoices i set paid_cents = v_paid
  where i.organization_id = p_org and i.id = p_invoice;
end;
$$;

-- SECURITY DEFINER: users cannot write paid_cents. It runs after RLS accepted the
-- payment row, and the composite key keeps it inside one organization.
create function private.apply_payment() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- removing money from a void invoice is fine, putting money into it is not
  if tg_op <> 'DELETE' and exists (
    select 1 from public.invoices i
    where i.organization_id = new.organization_id and i.id = new.invoice_id and i.status = 'void'
  ) then
    raise exception 'a void invoice cannot receive payments' using errcode = '55000';
  end if;

  if tg_op <> 'INSERT' then
    perform private.refresh_invoice_paid(old.organization_id, old.invoice_id);
  end if;
  if tg_op <> 'DELETE' then
    perform private.refresh_invoice_paid(new.organization_id, new.invoice_id);
  end if;
  return null;
end;
$$;

revoke all on function
  private.set_invoice_number(), private.set_invoice_status(), private.require_draft_invoice(),
  private.refresh_invoice_paid(uuid, uuid), private.apply_payment()
  from public, anon, authenticated, service_role;

create trigger set_invoice_number before insert on public.invoices
  for each row execute function private.set_invoice_number();
create trigger set_invoice_status before insert or update on public.invoices
  for each row execute function private.set_invoice_status();
create trigger require_draft_invoice before insert or update or delete on public.invoice_lines
  for each row execute function private.require_draft_invoice();
create trigger apply_payment after insert or update or delete on public.payments
  for each row execute function private.apply_payment();

create trigger set_updated_at before update on public.budgets
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.budget_lines
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.invoices
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.invoice_lines
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.payments
  for each row execute function private.set_updated_at();

-- Privileges -----------------------------------------------------------------

revoke all on public.budgets, public.budget_lines, public.invoices, public.invoice_lines,
  public.payments from public, anon, authenticated;
grant all on public.budgets, public.budget_lines, public.invoices, public.invoice_lines,
  public.payments to service_role;

-- A budget is created by accepting a document (server); users only annotate it.
grant select on public.budgets, public.budget_lines to authenticated;
grant update (notes) on public.budget_lines to authenticated;

-- number, status, paid_cents and the public link are set by the database or the
-- server only.
grant select, delete on public.invoices, public.invoice_lines to authenticated;
grant insert (
  organization_id, job_id, kind, issue_date, due_date, language,
  subtotal_cents, tax_cents, total_cents
) on public.invoices to authenticated;
grant update (issue_date, due_date, language, subtotal_cents, tax_cents, total_cents)
  on public.invoices to authenticated;

grant insert (
  organization_id, invoice_id, description, qty, unit, unit_price_cents, amount_cents, sort_order
) on public.invoice_lines to authenticated;
grant update (description, qty, unit, unit_price_cents, amount_cents, sort_order)
  on public.invoice_lines to authenticated;

-- a wrong payment is deleted and typed again, never edited
grant select, delete on public.payments to authenticated;
grant insert (organization_id, invoice_id, amount_cents, method, paid_on, reference)
  on public.payments to authenticated;

-- Row level security ---------------------------------------------------------

alter table public.budgets enable row level security;
alter table public.budget_lines enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
alter table public.payments enable row level security;

create policy budgets_select on public.budgets
  for select to authenticated
  using (private.is_member(organization_id));

create policy budget_lines_select on public.budget_lines
  for select to authenticated
  using (private.is_member(organization_id));
create policy budget_lines_update on public.budget_lines
  for update to authenticated
  using (private.is_member(organization_id))
  with check (private.is_member(organization_id));

create policy invoices_select on public.invoices
  for select to authenticated
  using (private.is_member(organization_id));
create policy invoices_insert on public.invoices
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy invoices_update on public.invoices
  for update to authenticated
  using (private.is_member(organization_id))
  with check (private.is_member(organization_id));
-- a sent invoice is history; it is voided, never deleted by users
create policy invoices_delete on public.invoices
  for delete to authenticated
  using (
    status = 'draft'
    and private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
  );

create policy invoice_lines_select on public.invoice_lines
  for select to authenticated
  using (private.is_member(organization_id));
create policy invoice_lines_insert on public.invoice_lines
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy invoice_lines_update on public.invoice_lines
  for update to authenticated
  using (private.is_member(organization_id))
  with check (private.is_member(organization_id));
create policy invoice_lines_delete on public.invoice_lines
  for delete to authenticated
  using (private.is_member(organization_id));

create policy payments_select on public.payments
  for select to authenticated
  using (private.is_member(organization_id));
create policy payments_insert on public.payments
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy payments_delete on public.payments
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
