-- Supabase only. Apply once after database/014_security_grants.sql.
-- App uploads are write-only. Reading evidence requires get_file_access via a trusted service.
begin;
insert into storage.buckets (id, name, public) values ('proofs', 'proofs', false);
create policy "Parbon entry evidence uploads"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'proofs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select parbon.current_user_role()) in ('treasurer_admin', 'volunteer')
);
commit;
