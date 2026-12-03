-- Uploads through the portal of subs and vendors (Phase 2 spec §7.6, §9 item 7):
-- at most 20 per link per New York day, so a link in the wrong hands cannot fill
-- the free storage plan. Only the server counts; users have no grant on the new
-- columns.

alter table public.vendor_portal_links
  add column upload_day date,
  add column upload_count integer not null default 0 check (upload_count between 0 and 20);

-- Takes one upload out of today's allowance of the link, or says false. One
-- statement: concurrent uploads wait for each other on the row and cannot both
-- take the last one. A revoked, expired or unknown link has no allowance.
create function public.portal_upload_allowed(p_link uuid) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/New_York')::date;
begin
  update public.vendor_portal_links l
  set upload_count = case when l.upload_day = v_today then l.upload_count + 1 else 1 end,
      upload_day = v_today
  where l.id = p_link and l.revoked_at is null and l.expires_at > now()
    and (l.upload_day is distinct from v_today or l.upload_count < 20);
  return found;
end;
$$;

revoke all on function public.portal_upload_allowed(uuid) from public, anon, authenticated, service_role;
grant execute on function public.portal_upload_allowed(uuid) to service_role;
