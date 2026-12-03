-- Fixes from docs/reviews/2026-12-03-auditoria-fase-1.md.

-- MEDIO-1: one company per sign-up -------------------------------------------

-- "create or replace" keeps its existing privileges.
create or replace function public.create_organization(p_name text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_org uuid;
begin
  if v_user is null then
    raise exception 'permission denied: sign in to create an organization'
      using errcode = '42501';
  end if;

  -- two calls at once must not both pass the check below
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 0));
  if exists (select 1 from public.memberships m where m.user_id = v_user) then
    raise exception 'permission denied: this user already belongs to an organization'
      using errcode = '42501';
  end if;

  insert into public.organizations (name, created_by)
  values (btrim(p_name), v_user)
  returning id into v_org;

  insert into public.memberships (user_id, organization_id, role, created_by)
  values (v_user, v_org, 'owner', v_user);

  perform public.seed_organization_defaults(v_org);

  return v_org;
end;
$$;

-- MEDIO-2: invoice money is written by the server only -----------------------

revoke insert (
  organization_id, job_id, kind, issue_date, due_date, language,
  subtotal_cents, tax_cents, total_cents
) on public.invoices from authenticated;
revoke update (subtotal_cents, tax_cents, total_cents) on public.invoices from authenticated;

revoke insert (
  organization_id, invoice_id, description, qty, unit, unit_price_cents, amount_cents, sort_order
) on public.invoice_lines from authenticated;
revoke update (qty, unit, unit_price_cents, amount_cents) on public.invoice_lines from authenticated;
-- removing a line changes what was billed too
revoke delete on public.invoice_lines from authenticated;

-- The rest of the original contract. The deposit carried its share of the tax;
-- the final takes what is left of the tax the client signed.
create function public.create_final_invoice(p_org uuid, p_job uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contract bigint;
  v_deposit public.invoices;
  v_proposal public.proposals;
  v_total bigint;
  v_tax bigint;
  v_invoice uuid;
begin
  if not private.is_member(p_org) then
    raise exception 'permission denied: not a member of this organization'
      using errcode = '42501';
  end if;

  -- two clicks wait for each other here
  perform 1 from public.jobs j where j.organization_id = p_org and j.id = p_job for no key update;

  if exists (select 1 from public.invoices i
             where i.organization_id = p_org and i.job_id = p_job
               and i.kind = 'final' and i.status <> 'void') then
    raise exception 'finalExists';
  end if;

  select b.contract_total_cents into v_contract from public.budgets b
  where b.organization_id = p_org and b.job_id = p_job;
  select * into v_deposit from public.invoices i
  where i.organization_id = p_org and i.job_id = p_job
    and i.kind = 'deposit' and i.status <> 'void'
  order by i.created_at limit 1;
  select * into v_proposal from public.proposals p
  where p.organization_id = p_org and p.job_id = p_job and p.status = 'accepted';
  if v_contract is null or v_deposit.id is null or v_proposal.id is null then
    raise exception 'noDeposit';
  end if;

  v_total := v_contract - v_deposit.total_cents;
  if v_total <= 0 then
    raise exception 'nothingLeft';
  end if;
  v_tax := least(
    greatest((v_proposal.snapshot -> 'totals' ->> 'taxCents')::bigint - v_deposit.tax_cents, 0),
    v_total
  );

  insert into public.invoices (
    organization_id, job_id, kind, language, subtotal_cents, tax_cents, total_cents
  ) values (
    p_org, p_job, 'final', v_deposit.language, v_total - v_tax, v_tax, v_total
  ) returning id into v_invoice;

  -- text mirrors documents.finalLine in messages/ (a test keeps them equal)
  insert into public.invoice_lines (
    organization_id, invoice_id, description, qty, unit, unit_price_cents, amount_cents
  ) values (
    p_org, v_invoice,
    case v_deposit.language when 'pt-BR' then 'Pagamento final' else 'Final payment' end
      || ' - ' || v_proposal.number,
    1, 'each', v_total - v_tax, v_total - v_tax
  );

  return v_invoice;
end;
$$;

revoke all on function public.create_final_invoice(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.create_final_invoice(uuid, uuid) to authenticated;

-- BAIXO-9: only a final invoice can be thrown away; the deposit and change
-- order invoices come from signed documents and could never be billed again.
drop policy invoices_delete on public.invoices;
create policy invoices_delete on public.invoices
  for delete to authenticated
  using (
    status = 'draft'
    and kind = 'final'
    and private.has_role(organization_id, array['owner', 'admin']::public.app_role[])
  );

-- BAIXO-2: only triggers and the server take document numbers ----------------

-- As definer the triggers may still call the counter; it keeps checking that the
-- signed-in user is a member of the company.
alter function private.set_estimate_number() security definer;
alter function private.set_invoice_number() security definer;
alter function private.set_change_order_number() security definer;

revoke execute on function public.next_document_number(uuid, text) from authenticated;

-- BAIXO-3: recognise the server by its token ---------------------------------

do $do$
declare
  v_old text := 'current_setting(''role'', true) is distinct from ''service_role''';
  v_def text := pg_get_functiondef('public.duplicate_estimate(uuid)'::regprocedure);
begin
  if position(v_old in v_def) = 0 then
    raise exception 'duplicate_estimate no longer has the expected check';
  end if;
  execute replace(v_def, v_old, '(select auth.role()) is distinct from ''service_role''');
end;
$do$;

-- BAIXO-6: what a refused expense may throw away -----------------------------

-- Only the caller's own upload of the last minutes, in this job, that nothing
-- uses. SECURITY INVOKER: row level security still applies.
create function public.discard_receipt(p_org uuid, p_job uuid, p_file uuid) returns text
language sql
set search_path = ''
as $$
  delete from public.files f
  where f.organization_id = p_org and f.job_id = p_job and f.id = p_file
    and f.daily_log_id is null
    and f.uploaded_by = (select auth.uid())
    and f.created_at > now() - interval '10 minutes'
    and not exists (
      select 1 from public.job_expenses e
      where e.organization_id = p_org and e.job_id = p_job and e.receipt_file_id = p_file
    )
  returning f.storage_path;
$$;

revoke all on function public.discard_receipt(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.discard_receipt(uuid, uuid, uuid) to authenticated;

-- BAIXO-7: a loose object belongs to whoever uploaded it ---------------------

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
    and not exists (select 1 from public.files f where f.storage_path = objects.name)
  );
