-- Atomic proposal issue (BAIXO-4) and line hash check (BAIXO-5): a document is
-- accepted only if the lines the client will read are the lines in the database,
-- not merely lines with the same subtotal.

-- Hash ------------------------------------------------------------------------

-- Same text canonicalHash (src/lib/documents/snapshot.ts) hashes: no spaces,
-- keys in alphabetical order, numbers without trailing zeros. jsonb escapes
-- strings the way JSON.stringify does.
create function public.lines_hash(p_lines jsonb) returns text
language sql
stable
set search_path = ''
as $$
  select encode(sha256(convert_to(
    '[' || coalesce(string_agg(
      '{"description":' || (e.line -> 'description')::text
        || ',"qty":' || trim_scale((e.line ->> 'qty')::numeric)::text
        || ',"unit":' || (e.line -> 'unit')::text
        || ',"unitPriceCents":' || trim_scale((e.line ->> 'unitPriceCents')::numeric)::text
        || '}', ',' order by e.n), '') || ']',
    'UTF8')), 'hex')
  from jsonb_array_elements(p_lines) with ordinality as e (line, n)
$$;

revoke all on function public.lines_hash(jsonb) from public, anon;
grant execute on function public.lines_hash(jsonb) to authenticated, service_role;

-- Triggers ---------------------------------------------------------------------

-- The order of the lines (sort_order, created_at, id) is the one the server
-- reads them in when it builds the snapshot.
create or replace function private.lock_proposed_estimate() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.estimate_status;
  v_subtotal bigint;
  v_hash text;
begin
  select e.status into v_status from public.estimates e
  where e.organization_id = new.organization_id and e.job_id = new.job_id and e.id = new.estimate_id
  for update;

  select coalesce(sum(l.price_cents), 0),
         public.lines_hash(coalesce(jsonb_agg(jsonb_build_object(
             'description', l.description, 'qty', l.qty, 'unit', l.unit, 'unitPriceCents', l.unit_price_cents)
           order by l.sort_order, l.created_at, l.id), '[]'::jsonb))
  into v_subtotal, v_hash
  from public.estimate_lines l
  where l.organization_id = new.organization_id and l.estimate_id = new.estimate_id;

  if v_status is null
     or v_status not in ('draft', 'sent')
     or v_subtotal is distinct from (new.snapshot -> 'totals' ->> 'subtotalCents')::bigint
     or v_hash is distinct from new.snapshot ->> 'linesHash' then
    raise exception 'proposal does not match an open estimate' using errcode = '55000';
  end if;

  update public.estimates e set status = 'sent'
  where e.id = new.estimate_id and e.status = 'draft';
  return new;
end;
$$;

create or replace function private.freeze_change_order() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count bigint;
  v_subtotal bigint;
  v_hash text;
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

  -- this row is locked and line writes lock it too, so the lines are stable
  if old.status = 'draft' and new.status = 'sent' then
    select count(*), coalesce(sum(l.price_cents), 0),
           public.lines_hash(coalesce(jsonb_agg(jsonb_build_object(
               'description', l.description, 'qty', l.qty, 'unit', l.unit, 'unitPriceCents', l.unit_price_cents)
             order by l.sort_order, l.created_at, l.id), '[]'::jsonb))
    into v_count, v_subtotal, v_hash
    from public.change_order_lines l
    where l.organization_id = new.organization_id and l.change_order_id = new.id;
    if v_count = 0
       or v_subtotal is distinct from (new.snapshot -> 'totals' ->> 'subtotalCents')::bigint
       or v_hash is distinct from new.snapshot ->> 'linesHash' then
      raise exception 'snapshot does not match the change order lines' using errcode = '55000';
    end if;
  end if;
  return new;
end;
$$;

-- Same checks as before, but a line write now takes the lock it needs to touch
-- the change order below: two shared locks being upgraded would deadlock.
create or replace function private.require_draft_change_order() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.co_status;
begin
  if tg_op <> 'INSERT' then
    select c.status into v_status from public.change_orders c
    where c.organization_id = old.organization_id and c.id = old.change_order_id
    for no key update;
    if v_status <> 'draft' then
      raise exception 'only draft change orders can be changed' using errcode = '55000';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  select c.status into v_status from public.change_orders c
  where c.organization_id = new.organization_id and c.id = new.change_order_id
  for no key update;
  if v_status <> 'draft' then
    raise exception 'only draft change orders can be changed' using errcode = '55000';
  end if;
  return new;
end;
$$;

-- A line is part of the document: sending refuses a change order whose
-- updated_at moved since it was read.
create function private.touch_change_order() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' then
    update public.change_orders c set updated_at = now()
    where c.organization_id = old.organization_id and c.id = old.change_order_id;
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.change_order_id <> old.change_order_id) then
    update public.change_orders c set updated_at = now()
    where c.organization_id = new.organization_id and c.id = new.change_order_id;
  end if;
  return null;
end;
$$;

revoke all on function private.touch_change_order() from public, anon, authenticated, service_role;

create trigger touch_change_order after insert or update or delete on public.change_order_lines
  for each row execute function private.touch_change_order();

-- RPC --------------------------------------------------------------------------

-- Revoking the open proposals of the job and creating the new one is one
-- transaction: if the new one is refused, the old link keeps working. The
-- insert triggers check the snapshot against the estimate.
create function public.issue_proposal(
  p_estimate uuid, p_snapshot jsonb, p_document_hash text, p_token_hash text, p_expires_at timestamptz
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_job uuid;
  v_id uuid;
begin
  select e.organization_id, e.job_id into v_org, v_job from public.estimates e where e.id = p_estimate;
  if v_org is null or not private.has_role(v_org, array['owner', 'admin']::public.app_role[]) then
    raise exception 'permission denied' using errcode = '42501';
  end if;

  -- job first, then proposals: the lock order of accept_proposal
  perform 1 from public.jobs j where j.organization_id = v_org and j.id = v_job for update;

  update public.proposals p set status = 'revoked'
  where p.organization_id = v_org and p.job_id = v_job and p.status = 'sent';

  insert into public.proposals
    (organization_id, job_id, estimate_id, number, language, snapshot, document_hash, public_token_hash, expires_at)
  values
    (v_org, v_job, p_estimate, p_snapshot ->> 'number', p_snapshot ->> 'language', p_snapshot,
     p_document_hash, p_token_hash, p_expires_at)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.issue_proposal(uuid, jsonb, text, text, timestamptz) from public, anon, service_role;
grant execute on function public.issue_proposal(uuid, jsonb, text, text, timestamptz) to authenticated;
