-- Portal of subs and vendors (Phase 2 spec §7.6): one link per contact, no
-- password. The database keeps only the SHA-256 of the token. A link lasts 30
-- days, can be revoked, and a new one revokes the previous one. Roles as in
-- src/lib/auth/permissions.ts: portal.manage is owner, admin, pm and accounting.

create table public.vendor_portal_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  contact_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, contact_id) references public.contacts (organization_id, id) on delete cascade
);

create index vendor_portal_links_contact_idx on public.vendor_portal_links (organization_id, contact_id, created_at);
create unique index vendor_portal_links_active_idx on public.vendor_portal_links (organization_id, contact_id)
  where revoked_at is null;

create trigger set_updated_at before update on public.vendor_portal_links
  for each row execute function private.set_updated_at();

-- Privileges: users only read, and never the hash. Writes go through the
-- functions below.
revoke all on public.vendor_portal_links from public, anon, authenticated;
grant all on public.vendor_portal_links to service_role;
grant select (id, organization_id, contact_id, expires_at, revoked_at, last_used_at, created_at, updated_at, created_by)
  on public.vendor_portal_links to authenticated;

alter table public.vendor_portal_links enable row level security;

create policy vendor_portal_links_select on public.vendor_portal_links
  for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]));

-- The contact whose portal the signed-in user may manage. Locked, so that two
-- links asked for at the same time are issued one after the other.
create function private.manageable_portal_contact(p_contact uuid) returns public.contacts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contact public.contacts;
begin
  select * into v_contact from public.contacts c where c.id = p_contact;
  if v_contact.id is null
     or not private.has_role(v_contact.organization_id, array['owner', 'admin', 'pm', 'accounting']::public.app_role[]) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select * into v_contact from public.contacts c where c.id = p_contact for no key update;
  return v_contact;
end;
$$;

revoke all on function private.manageable_portal_contact(uuid) from public, anon, authenticated, service_role;

create function public.issue_portal_link(p_contact uuid, p_token_hash text) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contact public.contacts;
  v_expires timestamptz := now() + interval '30 days';
begin
  v_contact := private.manageable_portal_contact(p_contact);
  if v_contact.type not in ('sub', 'vendor') then
    raise exception 'only a sub or a vendor has a portal' using errcode = 'check_violation';
  end if;

  update public.vendor_portal_links l set revoked_at = now()
  where l.organization_id = v_contact.organization_id and l.contact_id = v_contact.id and l.revoked_at is null;

  insert into public.vendor_portal_links (organization_id, contact_id, token_hash, expires_at)
  values (v_contact.organization_id, v_contact.id, p_token_hash, v_expires);
  return v_expires;
end;
$$;

create function public.revoke_portal_link(p_contact uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contact public.contacts;
begin
  v_contact := private.manageable_portal_contact(p_contact);
  update public.vendor_portal_links l set revoked_at = now()
  where l.organization_id = v_contact.organization_id and l.contact_id = v_contact.id and l.revoked_at is null;
end;
$$;

-- Called by the server only, with the hash of the token of a visitor. Unknown,
-- revoked and expired links, and contacts that are no longer a sub or a vendor,
-- all give null.
create function public.resolve_portal_link(p_token_hash text) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_found jsonb;
begin
  update public.vendor_portal_links l set last_used_at = now()
  from public.contacts c
  where l.token_hash = p_token_hash and l.revoked_at is null and l.expires_at > now()
    and c.organization_id = l.organization_id and c.id = l.contact_id and c.type in ('sub', 'vendor')
  returning jsonb_build_object('orgId', l.organization_id, 'contactId', l.contact_id, 'linkId', l.id) into v_found;
  return v_found;
end;
$$;

revoke all on function
  public.issue_portal_link(uuid, text), public.revoke_portal_link(uuid), public.resolve_portal_link(text)
  from public, anon, authenticated, service_role;
grant execute on function public.issue_portal_link(uuid, text), public.revoke_portal_link(uuid) to authenticated;
grant execute on function public.resolve_portal_link(text) to service_role;
