-- Invoices and payments screens.

-- Free text shown to the client on the public invoice page.
alter table public.organizations
  add column payment_instructions text check (length(payment_instructions) <= 5000);

grant update (payment_instructions) on public.organizations to authenticated;

-- Two clicks must not bill the rest of a contract twice.
create unique index invoices_one_open_final_idx
  on public.invoices (organization_id, job_id)
  where kind = 'final' and status <> 'void';
