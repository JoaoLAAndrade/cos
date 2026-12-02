-- Proposals and e-signatures. A proposal freezes what the client sees (snapshot
-- and hash); only the hash of its public token is stored. Users only read: every
-- write is made by the server, and acceptance is one transaction.

create type public.proposal_status as enum ('sent', 'accepted', 'declined', 'revoked', 'expired');

-- lets a proposal require an estimate of its own job
alter table public.estimates add unique (organization_id, job_id, id);

-- Tables ---------------------------------------------------------------------

create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  -- no cascade anywhere: signed documents are kept
  organization_id uuid not null references public.organizations (id),
  job_id uuid not null,
  estimate_id uuid not null,
  number text not null check (btrim(number) <> ''),
  status public.proposal_status not null default 'sent',
  language text not null default 'en' check (language in ('en', 'pt-BR')),
  snapshot jsonb not null,
  document_hash text not null check (document_hash ~ '^[0-9a-f]{64}$'),
  public_token_hash text not null unique check (public_token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  signed_pdf_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  unique (organization_id, number),
  check (snapshot ->> 'number' is not distinct from number),
  check (snapshot ->> 'language' is not distinct from language),
  foreign key (organization_id, job_id)
    references public.jobs (organization_id, id),
  foreign key (organization_id, job_id, estimate_id)
    references public.estimates (organization_id, job_id, id)
);

create index proposals_organization_job_estimate_idx
  on public.proposals (organization_id, job_id, estimate_id);
-- a new link is made only after the previous one is revoked
create unique index proposals_one_open_per_estimate_idx
  on public.proposals (estimate_id) where status = 'sent';

create table public.signatures (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  document_type text not null check (document_type in ('proposal', 'change_order')),
  document_id uuid not null,
  action text not null check (action in ('accepted', 'declined')),
  signer_name text not null check (length(btrim(signer_name)) >= 2),
  signature_path text,
  consent boolean not null,
  ip text,
  user_agent text,
  document_hash text not null,
  decline_reason text,
  signed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  -- a document is decided once
  unique (document_type, document_id),
  check (action <> 'accepted' or (consent and coalesce(btrim(signature_path), '') <> ''))
);

create index signatures_organization_document_idx
  on public.signatures (organization_id, document_id);

-- Triggers -------------------------------------------------------------------

-- The estimate is locked from here on, so the budget created on acceptance is
-- built from the same lines the client saw. "for update" blocks line writes
-- (they take "for share") until this commits.
create function private.lock_proposed_estimate() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.estimate_status;
  v_subtotal bigint;
begin
  select e.status into v_status from public.estimates e
  where e.organization_id = new.organization_id and e.job_id = new.job_id and e.id = new.estimate_id
  for update;

  select coalesce(sum(l.price_cents), 0) into v_subtotal from public.estimate_lines l
  where l.organization_id = new.organization_id and l.estimate_id = new.estimate_id;

  if v_status is null
     or v_status not in ('draft', 'sent')
     or v_subtotal is distinct from (new.snapshot -> 'totals' ->> 'subtotalCents')::bigint then
    raise exception 'proposal does not match an open estimate' using errcode = '55000';
  end if;

  update public.estimates e set status = 'sent'
  where e.id = new.estimate_id and e.status = 'draft';
  return new;
end;
$$;

-- For every role: the content never changes, a decision is final, and the signed
-- PDF is attached once.
create function private.freeze_proposal() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status in ('accepted', 'declined') then
      raise exception 'a signed proposal cannot be changed' using errcode = '55000';
    end if;
    return old;
  end if;

  if (new.id, new.organization_id, new.job_id, new.estimate_id, new.number, new.language,
      new.snapshot, new.document_hash, new.public_token_hash, new.expires_at, new.created_at)
     is distinct from
     (old.id, old.organization_id, old.job_id, old.estimate_id, old.number, old.language,
      old.snapshot, old.document_hash, old.public_token_hash, old.expires_at, old.created_at)
     or (new.status <> old.status and old.status <> 'sent')
     or (old.signed_pdf_path is not null and new.signed_pdf_path is distinct from old.signed_pdf_path)
  then
    raise exception 'this part of a proposal cannot be changed' using errcode = '55000';
  end if;
  return new;
end;
$$;

create function private.freeze_signature() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'a signature cannot be changed' using errcode = '55000';
end;
$$;

revoke all on function
  private.lock_proposed_estimate(), private.freeze_proposal(), private.freeze_signature()
  from public, anon, authenticated, service_role;

create trigger lock_proposed_estimate before insert on public.proposals
  for each row execute function private.lock_proposed_estimate();
create trigger freeze_proposal before update or delete on public.proposals
  for each row execute function private.freeze_proposal();
create trigger set_updated_at before update on public.proposals
  for each row execute function private.set_updated_at();
create trigger freeze_signature before update or delete on public.signatures
  for each row execute function private.freeze_signature();

-- RPCs -------------------------------------------------------------------------
-- Called by the server only, after it received the token of a public link.
-- SECURITY INVOKER: service_role already has what they need.

-- Locks the job first and the proposal second, so two links of the same job
-- cannot deadlock and a double click waits for the first one to finish.
create function private.lock_proposal(p_token_hash text) returns public.proposals
language plpgsql
set search_path = ''
as $$
declare
  v_proposal public.proposals;
begin
  select * into v_proposal from public.proposals p where p.public_token_hash = p_token_hash;
  if v_proposal.id is null then
    return v_proposal;
  end if;

  perform 1 from public.jobs j
  where j.organization_id = v_proposal.organization_id and j.id = v_proposal.job_id
  for no key update;

  select * into v_proposal from public.proposals p where p.id = v_proposal.id for update;
  return v_proposal;
end;
$$;

create function public.accept_proposal(
  p_token_hash text, p_signer_name text, p_signature_path text, p_ip text, p_user_agent text
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_proposal public.proposals;
  v_total bigint;
  v_tax bigint;
  v_deposit bigint;
  v_deposit_tax bigint;
  v_budget uuid;
  v_invoice uuid;
begin
  v_proposal := private.lock_proposal(p_token_hash);

  if v_proposal.status = 'accepted' then
    return jsonb_build_object('status', 'already_accepted');
  end if;
  if v_proposal.id is null
     or v_proposal.status <> 'sent'
     or v_proposal.expires_at <= now()
     -- one budget per job: later changes are change orders
     or exists (select 1 from public.budgets b
                where b.organization_id = v_proposal.organization_id and b.job_id = v_proposal.job_id)
     or not exists (select 1 from public.estimates e
                    where e.id = v_proposal.estimate_id and e.status = 'sent')
  then
    return jsonb_build_object('status', 'invalid');
  end if;

  insert into public.signatures (
    organization_id, document_type, document_id, action, signer_name, signature_path,
    consent, ip, user_agent, document_hash
  ) values (
    v_proposal.organization_id, 'proposal', v_proposal.id, 'accepted', btrim(p_signer_name),
    p_signature_path, true, p_ip, p_user_agent, v_proposal.document_hash
  );

  update public.proposals p set status = 'accepted' where p.id = v_proposal.id;
  update public.proposals p set status = 'revoked'
  where p.organization_id = v_proposal.organization_id and p.job_id = v_proposal.job_id
    and p.status = 'sent';
  update public.estimates e set status = 'approved' where e.id = v_proposal.estimate_id;
  update public.jobs j set status = 'sold'
  where j.id = v_proposal.job_id and j.status in ('lead', 'estimating', 'lost');

  -- money comes from the signed snapshot, never from current settings
  v_total := (v_proposal.snapshot -> 'totals' ->> 'totalCents')::bigint;
  v_tax := (v_proposal.snapshot -> 'totals' ->> 'taxCents')::bigint;

  insert into public.budgets (organization_id, job_id, estimate_id, contract_total_cents)
  values (v_proposal.organization_id, v_proposal.job_id, v_proposal.estimate_id, v_total)
  returning id into v_budget;

  insert into public.budget_lines (
    organization_id, budget_id, cost_type, cost_code_id, description, qty, unit, cost_cents, price_cents
  )
  select l.organization_id, v_budget, l.cost_type, l.cost_code_id, l.description, l.qty, l.unit,
         l.cost_cents, l.price_cents
  from public.estimate_lines l
  where l.organization_id = v_proposal.organization_id and l.estimate_id = v_proposal.estimate_id;

  -- same half-up rule as depositAmount; the deposit carries its share of the tax
  v_deposit := round(v_total::numeric * (v_proposal.snapshot ->> 'depositBp')::integer / 10000);
  v_deposit_tax := case when v_total > 0 then round(v_tax::numeric * v_deposit / v_total) else 0 end;

  insert into public.invoices (
    organization_id, job_id, kind, language, subtotal_cents, tax_cents, total_cents
  ) values (
    v_proposal.organization_id, v_proposal.job_id, 'deposit', v_proposal.language,
    v_deposit - v_deposit_tax, v_deposit_tax, v_deposit
  ) returning id into v_invoice;

  -- text mirrors documents.depositLine in messages/ (a test keeps them equal)
  insert into public.invoice_lines (
    organization_id, invoice_id, description, qty, unit, unit_price_cents, amount_cents
  ) values (
    v_proposal.organization_id, v_invoice,
    case v_proposal.language when 'pt-BR' then 'Sinal' else 'Deposit' end || ' - ' || v_proposal.number,
    1, 'each', v_deposit - v_deposit_tax, v_deposit - v_deposit_tax
  );

  return jsonb_build_object('status', 'accepted', 'budgetId', v_budget, 'invoiceId', v_invoice);
end;
$$;

create function public.decline_proposal(
  p_token_hash text, p_signer_name text, p_reason text, p_ip text, p_user_agent text
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_proposal public.proposals;
begin
  v_proposal := private.lock_proposal(p_token_hash);

  if v_proposal.status = 'declined' then
    return jsonb_build_object('status', 'already_declined');
  end if;
  if v_proposal.id is null or v_proposal.status <> 'sent' or v_proposal.expires_at <= now() then
    return jsonb_build_object('status', 'invalid');
  end if;

  insert into public.signatures (
    organization_id, document_type, document_id, action, signer_name, consent,
    ip, user_agent, document_hash, decline_reason
  ) values (
    v_proposal.organization_id, 'proposal', v_proposal.id, 'declined', btrim(p_signer_name), false,
    p_ip, p_user_agent, v_proposal.document_hash, nullif(btrim(p_reason), '')
  );

  update public.proposals p set status = 'declined' where p.id = v_proposal.id;
  update public.estimates e set status = 'rejected'
  where e.id = v_proposal.estimate_id and e.status = 'sent';

  return jsonb_build_object('status', 'declined');
end;
$$;

-- Privileges -----------------------------------------------------------------

revoke all on public.proposals, public.signatures from public, anon, authenticated, service_role;
grant select on public.proposals, public.signatures to authenticated;
grant select, insert, update, delete on public.proposals to service_role;
-- nobody updates, deletes or truncates a signature
grant select, insert on public.signatures to service_role;

revoke all on function private.lock_proposal(text) from public, anon, authenticated, service_role;
grant execute on function private.lock_proposal(text) to service_role;

revoke all on function
  public.accept_proposal(text, text, text, text, text),
  public.decline_proposal(text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.accept_proposal(text, text, text, text, text),
  public.decline_proposal(text, text, text, text, text)
  to service_role;

-- Row level security ---------------------------------------------------------

alter table public.proposals enable row level security;
alter table public.signatures enable row level security;

create policy proposals_select on public.proposals
  for select to authenticated
  using (private.is_member(organization_id));

create policy signatures_select on public.signatures
  for select to authenticated
  using (private.is_member(organization_id));
