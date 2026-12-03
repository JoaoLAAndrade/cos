-- Members screen and company logos.

-- Colleague names ------------------------------------------------------------
-- RLS filters rows, not columns, so profiles stays "own row only" and this
-- hands out nothing but the names of people in a company the caller belongs to.

create function public.member_names(p_org uuid)
returns table (user_id uuid, full_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, p.full_name
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  where m.organization_id = p_org
    and private.is_member(p_org);
$$;

revoke all on function public.member_names(uuid) from public, anon, authenticated, service_role;
grant execute on function public.member_names(uuid) to authenticated, service_role;

-- A company always keeps an owner --------------------------------------------

create function private.keep_last_owner() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner' or new.organization_id <> old.organization_id) then
    -- Locking the company serialises two owners stepping down at the same time.
    -- No row means the company itself is being deleted.
    perform 1 from public.organizations o where o.id = old.organization_id for no key update;
    if found and not exists (
      select 1 from public.memberships m
      where m.organization_id = old.organization_id and m.role = 'owner' and m.id <> old.id
    ) then
      raise exception 'last_owner: a company must keep at least one owner' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function private.keep_last_owner() from public, anon, authenticated, service_role;

create trigger keep_last_owner before update or delete on public.memberships
  for each row execute function private.keep_last_owner();

-- Document numbers: recognise the server by its token ------------------------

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

-- Logos ----------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', false, 1048576, array['image/png', 'image/jpeg']);

-- The company a storage path belongs to (its first folder), or null.
create function private.path_org(path text) returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when (storage.foldername(path))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then ((storage.foldername(path))[1])::uuid
  end;
$$;

revoke all on function private.path_org(text) from public, anon, authenticated, service_role;
grant execute on function private.path_org(text) to authenticated, service_role;

create policy logos_select on storage.objects
  for select to authenticated
  using (bucket_id = 'logos' and private.is_member(private.path_org(name)));

create policy logos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'logos'
    and private.has_role(private.path_org(name), array['owner', 'admin']::public.app_role[])
  );

create policy logos_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'logos'
    and private.has_role(private.path_org(name), array['owner', 'admin']::public.app_role[])
  )
  with check (
    bucket_id = 'logos'
    and private.has_role(private.path_org(name), array['owner', 'admin']::public.app_role[])
  );

create policy logos_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'logos'
    and private.has_role(private.path_org(name), array['owner', 'admin']::public.app_role[])
  );

-- The server reads logo files with its own key, so a company must not be able
-- to point at another company's file.
alter table public.organizations add constraint organizations_logo_path_own_folder
  check (logo_path is null or starts_with(logo_path, id::text || '/'));
