\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set vol2 '00000000-0000-0000-0000-000000000012'
\set aud  '00000000-0000-0000-0000-000000000041'
\set tre  '00000000-0000-0000-0000-000000000031'

select t.ok(exists (select 1 from storage.buckets where id = 'proofs' and not public), 'proofs bucket exists and is private');

-- Uploading: only into your own folder, only with the permission.
select t.as_user(:'vol1');
select t.lives($$insert into storage.objects (bucket_id, name) values ('proofs', '00000000-0000-0000-0000-000000000011/a.webp')$$, 'volunteer uploads into own folder');
select t.throws($$insert into storage.objects (bucket_id, name) values ('proofs', '00000000-0000-0000-0000-000000000012/a.webp')$$, 'row-level security', 'cannot upload into someone else''s folder');
select t.throws($$insert into storage.objects (bucket_id, name) values ('proofs', 'loose.webp')$$, 'row-level security', 'cannot upload outside a user folder');
select t.as_user(:'aud');
select t.throws($$insert into storage.objects (bucket_id, name) values ('proofs', '00000000-0000-0000-0000-000000000041/a.webp')$$, 'row-level security', 'auditor has no proof.upload');
select t.as_anon();
select t.throws($$insert into storage.objects (bucket_id, name) values ('proofs', 'x/a.webp')$$, 'permission denied', 'anonymous cannot upload');
select t.as_owner();

-- Stored proof is immutable: nobody can change or remove it.
select t.as_user(:'vol1');
with u as (update storage.objects set name = name || 'x' where bucket_id = 'proofs' returning 1) select t.is((select count(*) from u)::int, 0, 'no update policy: nothing can be renamed');
with d as (delete from storage.objects where bucket_id = 'proofs' returning 1) select t.is((select count(*) from d)::int, 0, 'no delete policy: nothing can be removed');
select t.as_owner();
select t.is((select count(*) from storage.objects)::int, 1, 'the file is still there');

-- Reading: your own folder, or a file whose attachment row you can see.
select t.as_user(:'vol2');
select t.is((select count(*) from storage.objects)::int, 0, 'another volunteer cannot see it');
select t.as_user(:'vol1');
select t.is((select count(*) from storage.objects)::int, 1, 'the uploader sees their own file');

-- Attach a proof to a donation; people who can see the attachment can then read the file.
select public.record_donation(:'y', (select id from public.donors limit 1), 500, :'m_upi', current_date, 'TX1', null, null, null) as p1 \gset
select id as k_shot from public.proof_kinds order by sort_order limit 1 \gset
select public.attach_proof(:'k_shot', '00000000-0000-0000-0000-000000000011/a.webp', 'a.webp', 'image/webp', 90000, repeat('a', 64), :'p1');
select t.as_user(:'tre');
select t.is((select count(*) from storage.objects)::int, 1, 'a reader with money.read_all sees the attached file');
select t.as_user(:'vol2');
select t.is((select count(*) from storage.objects)::int, 0, 'still not visible to a different volunteer');
select t.as_owner();
select t.settle();
rollback;
