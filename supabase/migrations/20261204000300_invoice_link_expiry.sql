-- BAIXO-1: the public link of an invoice lasts 90 days after it is paid in full.
-- While there is a balance it does not expire.

-- Runs after set_invoice_status (triggers fire in name order), so new.status is final.
create function private.set_invoice_token_expiry() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'paid' then
    -- also when a new link is made for a paid invoice: it clears the date
    if tg_op = 'INSERT' or old.status <> 'paid' or new.token_expires_at is null then
      new.token_expires_at := now() + interval '90 days';
    end if;
  elsif tg_op = 'UPDATE' and old.status = 'paid' then
    new.token_expires_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.set_invoice_token_expiry() from public, anon, authenticated, service_role;

create trigger set_invoice_token_expiry before insert or update on public.invoices
  for each row execute function private.set_invoice_token_expiry();

-- Invoices paid before this rule get their 90 days from now.
update public.invoices set token_expires_at = now() + interval '90 days'
where status = 'paid' and token_expires_at is null;
