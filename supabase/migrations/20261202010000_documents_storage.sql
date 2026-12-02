-- StudentStay: document storage access and limits (applied to the live database on 2 Dec 2026)

-- 1. Reviewers and owners can read a file in the private "documents" bucket
--    when they could read its row in public.documents. The subquery runs with
--    the caller's own rights, so the existing doc_read rules decide who sees what.
drop policy if exists "documents read when document is visible" on storage.objects;
create policy "documents read when document is visible" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'documents'
    and exists (select 1 from public.documents d where d.storage_path = storage.objects.name)
  );

-- 2. Size and type limits on the bucket: 5 MB, PDF, JPEG or PNG only.
update storage.buckets
   set file_size_limit = 5242880,
       allowed_mime_types = array['application/pdf','image/jpeg','image/png']
 where id = 'documents';
