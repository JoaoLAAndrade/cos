-- Phase 2 role matrix (spec §6), part 1: sales and finance. Same roles as
-- CAPABILITIES in src/lib/auth/permissions.ts (tests/db/role-matrix.test.ts).
-- Only policies and permission checks change; grants stay as they were.

-- contacts: everyone reads; field does not write. Delete stays owner/admin.

drop policy contacts_insert on public.contacts;
create policy contacts_insert on public.contacts
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]));
drop policy contacts_update on public.contacts;
create policy contacts_update on public.contacts
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]));

-- jobs: everyone reads (no money column); only owner/admin write.

drop policy jobs_insert on public.jobs;
create policy jobs_insert on public.jobs
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy jobs_update on public.jobs;
create policy jobs_update on public.jobs
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));

-- catalog: pm gets cost through catalog_cost_items(). Cost codes hold no price,
-- so whoever reads costs reads them. Delete stays owner/admin.

drop policy cost_codes_select on public.cost_codes;
create policy cost_codes_select on public.cost_codes
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]));
drop policy cost_codes_insert on public.cost_codes;
create policy cost_codes_insert on public.cost_codes
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy cost_codes_update on public.cost_codes;
create policy cost_codes_update on public.cost_codes
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy catalog_items_select on public.catalog_items;
create policy catalog_items_select on public.catalog_items
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy catalog_items_insert on public.catalog_items;
create policy catalog_items_insert on public.catalog_items
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy catalog_items_update on public.catalog_items;
create policy catalog_items_update on public.catalog_items
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));

-- estimates and change orders: owner/admin write, accounting reads.
-- Deleting a header stays owner/admin on drafts only.

drop policy estimates_select on public.estimates;
create policy estimates_select on public.estimates
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy estimates_insert on public.estimates;
create policy estimates_insert on public.estimates
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy estimates_update on public.estimates;
create policy estimates_update on public.estimates
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy estimate_areas_select on public.estimate_areas;
create policy estimate_areas_select on public.estimate_areas
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy estimate_areas_insert on public.estimate_areas;
create policy estimate_areas_insert on public.estimate_areas
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy estimate_areas_update on public.estimate_areas;
create policy estimate_areas_update on public.estimate_areas
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy estimate_areas_delete on public.estimate_areas;
create policy estimate_areas_delete on public.estimate_areas
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy estimate_lines_select on public.estimate_lines;
create policy estimate_lines_select on public.estimate_lines
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy estimate_lines_insert on public.estimate_lines;
create policy estimate_lines_insert on public.estimate_lines
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy estimate_lines_update on public.estimate_lines;
create policy estimate_lines_update on public.estimate_lines
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy estimate_lines_delete on public.estimate_lines;
create policy estimate_lines_delete on public.estimate_lines
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy change_orders_select on public.change_orders;
create policy change_orders_select on public.change_orders
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy change_orders_insert on public.change_orders;
create policy change_orders_insert on public.change_orders
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy change_orders_update on public.change_orders;
create policy change_orders_update on public.change_orders
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy change_order_lines_select on public.change_order_lines;
create policy change_order_lines_select on public.change_order_lines
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy change_order_lines_insert on public.change_order_lines;
create policy change_order_lines_insert on public.change_order_lines
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy change_order_lines_update on public.change_order_lines;
create policy change_order_lines_update on public.change_order_lines
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));
drop policy change_order_lines_delete on public.change_order_lines;
create policy change_order_lines_delete on public.change_order_lines
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));

-- written by the server only

drop policy proposals_select on public.proposals;
create policy proposals_select on public.proposals
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy signatures_select on public.signatures;
create policy signatures_select on public.signatures
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy budgets_select on public.budgets;
create policy budgets_select on public.budgets
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy budget_lines_select on public.budget_lines;
create policy budget_lines_select on public.budget_lines
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy budget_lines_update on public.budget_lines;
create policy budget_lines_update on public.budget_lines
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.app_role[]));

-- invoices and payments: owner/admin/accounting. Deleting a draft final invoice
-- stays owner/admin (invoices_delete). A wrong payment is deleted and typed again.

drop policy invoices_select on public.invoices;
create policy invoices_select on public.invoices
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy invoices_insert on public.invoices;
create policy invoices_insert on public.invoices
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy invoices_update on public.invoices;
create policy invoices_update on public.invoices
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy invoice_lines_select on public.invoice_lines;
create policy invoice_lines_select on public.invoice_lines
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy invoice_lines_insert on public.invoice_lines;
create policy invoice_lines_insert on public.invoice_lines
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy invoice_lines_update on public.invoice_lines;
create policy invoice_lines_update on public.invoice_lines
  for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy invoice_lines_delete on public.invoice_lines;
create policy invoice_lines_delete on public.invoice_lines
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy payments_select on public.payments;
create policy payments_select on public.payments
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy payments_insert on public.payments;
create policy payments_insert on public.payments
  for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));
drop policy payments_delete on public.payments;
create policy payments_delete on public.payments
  for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'accounting']::public.app_role[]));

-- signed documents and signatures show prices
drop policy signatures_files_select on storage.objects;
create policy signatures_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'signatures' and private.has_role(private.path_org(name), array['owner', 'admin', 'accounting']::public.app_role[]));

drop policy documents_files_select on storage.objects;
create policy documents_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and private.has_role(private.path_org(name), array['owner', 'admin', 'accounting']::public.app_role[]));

-- SECURITY DEFINER RPCs skip the policies above, so they check the role ------

do $do$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('public.duplicate_estimate(uuid)',
       'not private.is_member(v_source.organization_id)',
       'not private.has_role(v_source.organization_id, array[''owner'', ''admin'']::public.app_role[])'),
      ('public.create_final_invoice(uuid, uuid)',
       'not private.is_member(p_org)',
       'not private.has_role(p_org, array[''owner'', ''admin'', ''accounting'']::public.app_role[])')
    ) as t (fn, old, new)
  loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if position(r.old in v_def) = 0 then
      raise exception '% no longer has the expected check', r.fn;
    end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end;
$do$;

-- Cost without price (spec §5.1) ---------------------------------------------

-- budget_lines keeps only the cost total, so the unit cost is derived from it.
create function public.job_cost_budget(p_job uuid)
returns table (
  budget_line_id uuid, description text, cost_type public.cost_type, cost_code_id uuid,
  qty numeric, unit public.unit, unit_cost_cents bigint, cost_cents bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select j.organization_id into v_org from public.jobs j where j.id = p_job;
  -- same answer for "does not exist" and "belongs to someone else"
  if v_org is null or not private.has_role(v_org, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]) then
    raise exception 'permission denied: job costs' using errcode = '42501';
  end if;

  return query
  select l.id, l.description, l.cost_type, l.cost_code_id, l.qty::numeric, l.unit,
         round(l.cost_cents / nullif(l.qty, 0))::bigint, l.cost_cents
  from public.budgets b
  join public.budget_lines l on l.organization_id = b.organization_id and l.budget_id = b.id
  where b.organization_id = v_org and b.job_id = p_job
  order by l.created_at, l.id;
end;
$$;

create function public.catalog_cost_items()
returns table (
  id uuid, name text, cost_type public.cost_type, unit public.unit,
  unit_cost_cents bigint, cost_code_id uuid, active boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_orgs uuid[];
begin
  select array_agg(m.organization_id) into v_orgs from public.memberships m
  where m.user_id = (select auth.uid())
    and m.role = any (array['owner', 'admin', 'pm', 'accounting']::public.app_role[]);
  if v_orgs is null then
    raise exception 'permission denied: catalog costs' using errcode = '42501';
  end if;

  return query
  select i.id, i.name, i.cost_type, i.unit, i.unit_cost_cents, i.cost_code_id, i.active
  from public.catalog_items i
  where i.organization_id = any (v_orgs)
  order by i.name, i.id;
end;
$$;

revoke all on function public.job_cost_budget(uuid), public.catalog_cost_items()
  from public, anon, authenticated, service_role;
grant execute on function public.job_cost_budget(uuid), public.catalog_cost_items() to authenticated;
