-- Private bucket for receipts, screenshots and bills. Files are uploaded to <uploader id>/<file>,
-- then registered with attach_proof(), which checks type and size against settings and ownership.
-- There is no update or delete policy: stored proof is immutable (replace = supersede).
-- Uploads that are never attached are orphans; a periodic clean-up (Phase 7) lists them.

insert into storage.buckets (id, name, public) values ('proofs', 'proofs', false) on conflict (id) do nothing;

create policy proofs_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'proofs' and app.has_permission('proof.upload')
              and (storage.foldername(name))[1] = (select auth.uid())::text);

-- You can read a file if you could read the attachment row that points at it (that row is
-- itself protected by RLS), or if it is in your own upload folder.
create policy proofs_read on storage.objects for select to authenticated
  using (bucket_id = 'proofs' and app.is_active_user() and (
           (storage.foldername(name))[1] = (select auth.uid())::text
           or exists (select 1 from public.attachments a where a.storage_path = name)));
