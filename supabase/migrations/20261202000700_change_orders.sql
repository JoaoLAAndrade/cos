-- Change orders: extra work on a sold job. Same flow as a proposal (snapshot,
-- hash, public link, signature). Accepting adds budget lines and a draft invoice
-- in one transaction. Only a draft can change; a signed one is kept forever.

create type public.co_status as enum ('draft', 'sent', 'accepted', 'declined', 'revoked');

-- Tables ---------------------------------------------------------------------

create table public.change_orders (
  id uuid primary key default gen_random_uuid(),
  -- no cascade: signed documents are kept
  organization_id uuid not null references public.organizations (id),
  job_id uuid not null,
  -- filled from the CO counter when omitted (see trigger below)
  number text not null check (btrim(number) <> ''),
  title text not null check (btrim(title) <> ''),
  description text,
  status public.co_status not null default 'draft',
  language text not null default 'en' check (language in ('en', 'pt-BR')),
  snapshot jsonb,
  document_hash text check (document_hash ~ '^[0-9a-f]{64}$'),
  public_token_hash text unique check (public_token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz,
  signed_pdf_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  -- lets an invoice require a change order of its own job
  unique (organization_id, job_id, id),
  unique (organization_id, number),
  check (status not in ('sent', 'accepted', 'declined')
         or num_nulls(snapshot, document_hash, public_token_hash, expires_at) = 0),
  check (snapshot is null or (snapshot ->> 'number' is not distinct from number
                              and snapshot ->> 'language' is not distinct from language)),
  foreign key (organization_id, job_id)
    references public.jobs (organization_id, id)
);

create index change_orders_organization_job_idx on public.change_orders (organization_id, job_id);

create table public.change_order_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  change_order_id uuid not null,
  catalog_item_id uuid,
  cost_type public.cost_type not null,
  cost_code_id uuid,
  description text not null check (btrim(description) <> ''),
  unit public.unit not null,
  -- no areas here, so the quantity is typed
  qty_mode text not null default 'manual' check (qty_mode in ('area_with_waste', 'area', 'manual')),
  manual_qty numeric(12, 3) check (manual_qty >= 0),
  qty numeric(12, 3) not null default 0 check (qty >= 0),
  unit_cost_cents bigint not null default 0 check (unit_cost_cents >= 0),
  markup_bp integer not null default 0 check (markup_bp >= 0),
  unit_price_cents bigint not null default 0 check (unit_price_cents >= 0),
  cost_cents bigint not null default 0 check (cost_cents >= 0),
  price_cents bigint not null default 0 check (price_cents >= 0),
  taxable boolean not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, change_order_id)
    references public.change_orders (organization_id, id) on delete cascade,
  foreign key (organization_id, catalog_item_id)
    references public.catalog_items (organization_id, id),
  foreign key (organization_id, cost_code_id)
    references public.cost_codes (organization_id, id)
);

create index change_order_lines_organization_change_order_idx
  on public.change_order_lines (organization_id, change_order_id);
create index change_order_lines_organization_catalog_item_idx
  on public.change_order_lines (organization_id, catalog_item_id);
create index change_order_lines_organization_cost_code_idx
  on public.change_order_lines (organization_id, cost_code_id);

-- the links the finance migration left open
alter table public.budget_lines
  add foreign key (organization_id, change_order_id)
    references public.change_orders (organization_id, id);
alter table public.invoices
  add foreign key (organization_id, job_id, change_order_id)
    references public.change_orders (organization_id, job_id, id);

create index budget_lines_organization_change_order_idx
  on public.budget_lines (organization_id, change_order_id);
create index invoices_organization_job_change_order_idx
  on public.invoices (organization_id, job_id, change_order_id);

-- Triggers -------------------------------------------------------------------

-- A change order changes a contract, so the contract must exist and be open.
-- SECURITY INVOKER: a non-member finds no job here and is refused.
create function private.require_sold_job() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> 'draft' then
    raise exception 'a change order starts as a draft' using errcode = '55000';
  end if;
  if not exists (
    select 1 from public.jobs j
    join public.budgets b on b.organization_id = j.organization_id and b.job_id = j.id
    where j.organization_id = new.organization_id and j.id = new.job_id
      and j.status in ('sold', 'in_progress')
  ) then
    raise exception 'a change order needs a sold job with a budget' using errcode = '55000';
  end if;
  return new;
end;
$$;

-- SECURITY INVOKER: next_document_number checks the caller's membership.
create function private.set_change_order_number() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.number is null then
    new.number := public.next_document_number(new.organization_id, 'change_order');
  end if;
  return new;
end;
$$;

-- For every role:
--   draft    -> sent (snapshot must match the lines) or revoked
--   sent     -> accepted, declined or revoked; only the link may be replaced
--   decided or revoked: final; the signed PDF is attached once
create function private.freeze_change_order() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count bigint;
  v_subtotal bigint;
begin
  if tg_op = 'DELETE' then
    if old.status in ('accepted', 'declined') then
      raise exception 'a signed change order cannot be changed' using errcode = '55000';
    end if;
    return old;
  end if;

  if (new.id, new.organization_id, new.job_id, new.number, new.created_at)
       is distinct from (old.id, old.organization_id, old.job_id, old.number, old.created_at)
     or (old.status <> 'draft' and (new.title, new.description, new.language, new.snapshot, new.document_hash)
           is distinct from (old.title, old.description, old.language, old.snapshot, old.document_hash))
     or (old.status not in ('draft', 'sent') and (new.status, new.public_token_hash, new.expires_at)
           is distinct from (old.status, old.public_token_hash, old.expires_at))
     or (old.status = 'sent' and new.status = 'draft')
     or (old.status = 'draft' and new.status in ('accepted', 'declined'))
     or (old.signed_pdf_path is not null and new.signed_pdf_path is distinct from old.signed_pdf_path)
  then
    raise exception 'this part of a change order cannot be changed' using errcode = '55000';
  end if;

  -- this row is locked and line writes take "for share", so the sum is stable
  if old.status = 'draft' and new.status = 'sent' then
    select count(*), coalesce(sum(l.price_cents), 0) into v_count, v_subtotal
    from public.change_order_lines l
    where l.organization_id = new.organization_id and l.change_order_id = new.id;
    if v_count = 0 or v_subtotal is distinct from (new.snapshot -> 'totals' ->> 'subtotalCents')::bigint then
      raise exception 'snapshot does not match the change order lines' using errcode = '55000';
    end if;
  end if;
  return new;
end;
$$;

-- Same rule as require_draft_estimate.
create function private.require_draft_change_order() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.co_status;
begin
  if tg_op <> 'INSERT' then
    select c.status into v_status from public.change_orders c
    where c.organization_id = old.organization_id and c.id = old.change_order_id
    for share;
    if v_status <> 'draft' then
      raise exception 'only draft change orders can be changed' using errcode = '55000';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  select c.status into v_status from public.change_orders c
  where c.organization_id = new.organization_id and c.id = new.change_order_id
  for share;
  if v_status <> 'draft' then
    raise exception 'only draft change orders can be changed' using errcode = '55000';
  end if;
  return new;
end;
$$;

revoke all on function
  private.require_sold_job(), private.set_change_order_number(), private.freeze_change_order(),
  private.require_draft_change_order()
  from public, anon, authenticated, service_role;

-- same event: triggers run in name order, so no number is spent on a refused row
create trigger require_sold_job before insert on public.change_orders
  for each row execute function private.require_sold_job();
create trigger set_change_order_number before insert on public.change_orders
  for each row execute function private.set_change_order_number();
create trigger freeze_change_order before update or delete on public.change_orders
  for each row execute function private.freeze_change_order();
create trigger require_draft_change_order before insert or update or delete on public.change_order_lines
  for each row execute function private.require_draft_change_order();

create trigger set_updated_at before update on public.change_orders
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.change_order_lines
  for each row execute function private.set_updated_at();

-- View -----------------------------------------------------------------------

-- Revised contract = original contract + accepted change orders (tax included in
-- both). security_invoker: the caller's row level security applies.
create view public.job_contract_totals
with (security_invoker = true) as
select b.organization_id,
       b.job_id,
       b.contract_total_cents as original_cents,
       coalesce(sum((c.snapshot -> 'totals' ->> 'totalCents')::bigint), 0)::bigint as change_orders_cents,
       (b.contract_total_cents
         + coalesce(sum((c.snapshot -> 'totals' ->> 'totalCents')::bigint), 0))::bigint as revised_cents
from public.budgets b
left join public.change_orders c
  on c.organization_id = b.organization_id and c.job_id = b.job_id and c.status = 'accepted'
group by b.id;

-- RPCs -------------------------------------------------------------------------
-- Called by the server only, after it received the token of a public link.

-- Same lock order as lock_proposal: job first, document second.
create function private.lock_change_order(p_token_hash text) returns public.change_orders
language plpgsql
set search_path = ''
as $$
declare
  v_order public.change_orders;
begin
  select * into v_order from public.change_orders c where c.public_token_hash = p_token_hash;
  if v_order.id is null then
    return v_order;
  end if;

  perform 1 from public.jobs j
  where j.organization_id = v_order.organization_id and j.id = v_order.job_id
  for no key update;

  -- the token is checked again: the link may have been replaced while waiting
  select * into v_order from public.change_orders c
  where c.id = v_order.id and c.public_token_hash = p_token_hash
  for update;
  return v_order;
end;
$$;

create function public.accept_change_order(
  p_token_hash text, p_signer_name text, p_signature_path text, p_ip text, p_user_agent text
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_order public.change_orders;
  v_budget uuid;
  v_invoice uuid;
  v_total bigint;
  v_tax bigint;
begin
  v_order := private.lock_change_order(p_token_hash);

  if v_order.status = 'accepted' then
    return jsonb_build_object('status', 'already_accepted');
  end if;

  select b.id into v_budget from public.budgets b
  join public.jobs j on j.organization_id = b.organization_id and j.id = b.job_id
  where b.organization_id = v_order.organization_id and b.job_id = v_order.job_id
    and j.status in ('sold', 'in_progress');

  if v_order.id is null
     or v_order.status <> 'sent'
     or v_order.expires_at <= now()
     or v_budget is null
  then
    return jsonb_build_object('status', 'invalid');
  end if;

  insert into public.signatures (
    organization_id, document_type, document_id, action, signer_name, signature_path,
    consent, ip, user_agent, document_hash
  ) values (
    v_order.organization_id, 'change_order', v_order.id, 'accepted', btrim(p_signer_name),
    p_signature_path, true, p_ip, p_user_agent, v_order.document_hash
  );

  update public.change_orders c set status = 'accepted' where c.id = v_order.id;

  insert into public.budget_lines (
    organization_id, budget_id, change_order_id, cost_type, cost_code_id, description, qty, unit,
    cost_cents, price_cents
  )
  select l.organization_id, v_budget, v_order.id, l.cost_type, l.cost_code_id, l.description, l.qty,
         l.unit, l.cost_cents, l.price_cents
  from public.change_order_lines l
  where l.organization_id = v_order.organization_id and l.change_order_id = v_order.id;

  -- money comes from the signed snapshot, never from current settings
  v_total := (v_order.snapshot -> 'totals' ->> 'totalCents')::bigint;
  v_tax := (v_order.snapshot -> 'totals' ->> 'taxCents')::bigint;

  insert into public.invoices (
    organization_id, job_id, kind, change_order_id, language, subtotal_cents, tax_cents, total_cents
  ) values (
    v_order.organization_id, v_order.job_id, 'change_order', v_order.id, v_order.language,
    v_total - v_tax, v_tax, v_total
  ) returning id into v_invoice;

  insert into public.invoice_lines (
    organization_id, invoice_id, description, qty, unit, unit_price_cents, amount_cents, sort_order
  )
  select v_order.organization_id, v_invoice, s.line ->> 'description', (s.line ->> 'qty')::numeric,
         (s.line ->> 'unit')::public.unit, (s.line ->> 'unitPriceCents')::bigint,
         (s.line ->> 'amountCents')::bigint, s.position
  from jsonb_array_elements(v_order.snapshot -> 'looseLines') with ordinality as s(line, position);

  return jsonb_build_object('status', 'accepted', 'budgetId', v_budget, 'invoiceId', v_invoice);
end;
$$;

create function public.decline_change_order(
  p_token_hash text, p_signer_name text, p_reason text, p_ip text, p_user_agent text
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_order public.change_orders;
begin
  v_order := private.lock_change_order(p_token_hash);

  if v_order.status = 'declined' then
    return jsonb_build_object('status', 'already_declined');
  end if;
  if v_order.id is null or v_order.status <> 'sent' or v_order.expires_at <= now() then
    return jsonb_build_object('status', 'invalid');
  end if;

  insert into public.signatures (
    organization_id, document_type, document_id, action, signer_name, consent,
    ip, user_agent, document_hash, decline_reason
  ) values (
    v_order.organization_id, 'change_order', v_order.id, 'declined', btrim(p_signer_name), false,
    p_ip, p_user_agent, v_order.document_hash, nullif(btrim(p_reason), '')
  );

  update public.change_orders c set status = 'declined' where c.id = v_order.id;

  return jsonb_build_object('status', 'declined');
end;
$$;

-- Privileges -----------------------------------------------------------------

revoke all on public.change_orders, public.change_order_lines, public.job_contract_totals
  from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.change_orders, public.change_order_lines to service_role;
grant select on public.job_contract_totals to authenticated, service_role;
grant select, delete on public.change_orders, public.change_order_lines to authenticated;

-- number, status, snapshot and the public link are set by the database or the
-- server only.
grant insert (organization_id, job_id, title, description, language)
  on public.change_orders to authenticated;
grant update (title, description, language) on public.change_orders to authenticated;

grant insert (
  organization_id, change_order_id, catalog_item_id, cost_type, cost_code_id, description, unit,
  qty_mode, manual_qty, qty, unit_cost_cents, markup_bp, unit_price_cents, cost_cents,
  price_cents, taxable, sort_order
) on public.change_order_lines to authenticated;
grant update (
  catalog_item_id, cost_type, cost_code_id, description, unit, qty_mode, manual_qty, qty,
  unit_cost_cents, markup_bp, unit_price_cents, cost_cents, price_cents, taxable, sort_order
) on public.change_order_lines to authenticated;

revoke all on function private.lock_change_order(text) from public, anon, authenticated, service_role;
grant execute on function private.lock_change_order(text) to service_role;

revoke all on function
  public.accept_change_order(text, text, text, text, text),
  public.decline_change_order(text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.accept_change_order(text, text, text, text, text),
  public.decline_change_order(text, text, text, text, text)
  to service_role;

-- Row level security ---------------------------------------------------------

alter table public.change_orders enable row level security;
alter table public.change_order_lines enable row level security;

create policy change_orders_select on public.change_orders
  for select to authenticated
  using (private.is_member(organization_id));
create policy change_orders_insert on public.change_orders
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy change_orders_update on public.change_orders
  for update to authenticated
  using (private.is_member(organization_id))
  with check (private.is_member(organization_id));
-- a sent or decided change order is history and is never deleted by users
create policy change_orders_delete on public.change_orders
  for delete to authenticated
  using (
    status = 'draft'
    and private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
  );

create policy change_order_lines_select on public.change_order_lines
  for select to authenticated
  using (private.is_member(organization_id));
create policy change_order_lines_insert on public.change_order_lines
  for insert to authenticated
  with check (private.is_member(organization_id));
create policy change_order_lines_update on public.change_order_lines
  for update to authenticated
  using (private.is_member(organization_id))
  with check (private.is_member(organization_id));
create policy change_order_lines_delete on public.change_order_lines
  for delete to authenticated
  using (private.is_member(organization_id));
