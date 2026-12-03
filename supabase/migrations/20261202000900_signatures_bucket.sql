-- Private files of signed documents: drawn signatures and signed PDFs.
-- Path: {organization_id}/{job_id}/... Members read their company's files;
-- only the server (service role) writes, and nobody else changes them.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('signatures', 'signatures', false, 524288, array['image/png']),
  ('documents', 'documents', false, 10485760, array['application/pdf']);

create policy signatures_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'signatures' and private.is_member(private.path_org(name)));

create policy documents_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and private.is_member(private.path_org(name)));
