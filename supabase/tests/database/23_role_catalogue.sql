-- v2.0 role catalogue: roles are permission bundles, a viewing role never edits, and the two catalogue-only switches work.
\ir ../support/fixtures.sql
\set tre '00000000-0000-0000-0000-000000000031'

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'expmgr@test',   '{"full_name":"Expense Manager"}'),
  ('00000000-0000-0000-0000-0000000000a2', 'd2vsub@test',   '{"full_name":"D2V Submitter"}'),
  ('00000000-0000-0000-0000-0000000000a3', 'docview@test',  '{"full_name":"Docs Viewer"}'),
  ('00000000-0000-0000-0000-0000000000a4', 'overview@test', '{"full_name":"Overview Viewer"}'),
  ('00000000-0000-0000-0000-0000000000a5', 'auditor2@test', '{"full_name":"Auditor Bundle"}'),
  ('00000000-0000-0000-0000-0000000000a6', 'multi@test',    '{"full_name":"Donation and Expense"}');
update public.profiles set status = 'active';
insert into public.user_roles (user_id, role_id)
select v.uid::uuid, r.id from (values
  ('00000000-0000-0000-0000-0000000000a1', 'Expense Manager'),
  ('00000000-0000-0000-0000-0000000000a2', 'Direct Vendor Payment Submitter'),
  ('00000000-0000-0000-0000-0000000000a3', 'Supporting Documents Viewer'),
  ('00000000-0000-0000-0000-0000000000a4', 'Financial Overview Viewer'),
  ('00000000-0000-0000-0000-0000000000a5', 'Auditor'),
  ('00000000-0000-0000-0000-0000000000a6', 'Donation Manager'),
  ('00000000-0000-0000-0000-0000000000a6', 'Expense Manager')) v(uid, rn)
join public.roles r on lower(r.name) = lower(v.rn);

select t.is((select count(*)::int from public.roles where lower(name) in ('administrator','donation manager','sponsorship manager','expense manager','direct vendor payment submitter','obo submitter','financial overview viewer','transaction viewer','donor information viewer','supporting documents viewer','volunteer activity viewer','auditor')), 12, 'the catalogue has twelve roles');

-- Expense Manager submits expenses and, like every volunteer, may record a direct vendor payment (it still needs payment proof).
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok(app.has_permission('expense.submit') and not app.has_permission('expense.d2v_submit'), 'Expense Manager: holds expense.submit, not the separate direct-payment switch');
select t.throws(format($$select public.record_d2v_expense(%L,%L,%L,'Sound',100,100,%L,date '2026-03-06')$$, :'y', :'c_banq', :'v1', :'m_upi'), 'proof', 'Expense Manager may record a direct vendor payment (refused here only for missing payment proof, not permission)');
select t.ok(not app.has_permission('expense.approve') and not app.has_permission('expense.verify_d2v') and not app.has_permission('expense.pay'), 'Expense Manager cannot approve, verify or pay');

-- Direct Vendor Payment Submitter records a direct payment (it then waits for verification; this only checks it is allowed to start).
select t.as_user('00000000-0000-0000-0000-0000000000a2');
select t.ok(app.has_permission('expense.d2v_submit') and not app.has_permission('expense.submit'), 'Direct Vendor Payment Submitter holds only its own switch');
select t.throws(format($$select public.record_d2v_expense(%L,%L,%L,'Sound',100,100,%L,date '2026-03-06')$$, :'y', :'c_banq', :'v1', :'m_upi'), 'proof', 'permission passes; payment proof is then required');

-- Viewing roles never edit.
select t.as_user('00000000-0000-0000-0000-0000000000a4');
select t.ok(app.has_permission('totals.read') and app.has_permission('report.read'), 'Financial Overview Viewer sees totals and reports');
select t.ok(not app.has_permission('donation.record') and not app.has_permission('expense.submit') and not app.has_permission('donor.info_read') and not app.has_permission('document.read'), 'and nothing else: no entry, no donor details, no documents');
select t.throws(format($$select public.record_donation(%L,%L,100,%L,date '2026-03-01')$$, :'y', :'d_asha', :'m_cash'), 'permission denied', 'a viewer cannot record a donation');

-- Supporting Documents Viewer reads attachments and nothing else.
select t.as_user(:'tre');
select public.submit_expense(:'y', :'c_banq', :'v1', 'Chairs', 500, 'INV-9', date '2026-03-08') as e9 \gset
select t.as_owner();
insert into public.attachments (expense_id, kind_id, storage_path, file_name, mime, size_bytes, sha256, uploaded_by)
values (:'e9', :'k_bill', 'x/doc9.webp', 'doc9.webp', 'image/webp', 1000, repeat('a', 64), :'tre');
select t.as_user('00000000-0000-0000-0000-0000000000a3');
select t.is((select count(*)::int from public.attachments where expense_id = :'e9'), 1, 'Supporting Documents Viewer can see the bill');
select t.is((select count(*)::int from public.expenses where id = :'e9'), 0, 'but not the expense it belongs to');
select t.as_user('00000000-0000-0000-0000-0000000000a4');
select t.is((select count(*)::int from public.attachments where expense_id = :'e9'), 0, 'Financial Overview Viewer cannot see the bill');

-- Auditor bundle is read only and complete.
select t.as_user('00000000-0000-0000-0000-0000000000a5');
select t.ok(app.has_permission('document.read') and app.has_permission('donor.info_read') and app.has_permission('audit.read') and app.has_permission('money.read_all'), 'Reader sees records, donors, documents and audit history');
select t.ok(not app.has_permission('expense.approve') and not app.has_permission('donation.record') and not app.has_permission('donation.void'), 'Reader cannot edit, approve or void');

-- Roles add up.
select t.as_user('00000000-0000-0000-0000-0000000000a6');
select t.ok(app.has_permission('donation.record') and app.has_permission('expense.submit') and not app.has_permission('sponsorship.record'), 'two roles give the union of their permissions and no more');

-- A Member / Auditor persona keeps only read-only permissions even if given an entry role.
select t.as_owner();
update public.organisation_memberships set persona = 'member_auditor' where user_id = '00000000-0000-0000-0000-0000000000a6';
select t.as_user('00000000-0000-0000-0000-0000000000a6');
select t.ok(not app.has_permission('donation.record'), 'the Member / Auditor persona cannot use an entry role');
-- Fundamentals: a volunteer who may enter expenses (and nothing about sponsorships) can log a bill a sponsor paid, including when the sponsor has no promise yet.
select t.as_owner();
insert into public.events (year_id, name) values (:'y', 'Fundamentals Event');
insert into public.sponsors (name) values ('Fundamentals Sponsor');
select id as fev from public.events where name = 'Fundamentals Event' \gset
select id as fsp from public.sponsors where name = 'Fundamentals Sponsor' \gset
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok(app.has_permission('expense.submit') and not app.has_permission('sponsorship.record'), 'Expense Manager has no sponsorship permission');
select t.ok((select count(*) from public.sponsors where id = :'fsp') = 1, 'and can see the sponsor list');
insert into public.sponsors (name) values ('Added By Volunteer');
select t.ok(exists (select 1 from public.sponsors where name = 'Added By Volunteer'), 'and add a sponsor by name');
select public.record_sponsor_paid_expense(:'y', :'fsp', :'fev', :'c_banq', :'v1', 'Fundamentals bill', 700, date '2026-03-09', 'FUND-1', null, null, false, null,
  jsonb_build_object('kind_id', :'k_bill', 'storage_path', 'x/fund1.webp', 'file_name', 'fund1.webp', 'mime', 'image/webp', 'size_bytes', 1000, 'sha256', repeat('a', 64))) as fr \gset
select t.as_owner();
select t.is((select status from public.expenses where invoice_no = 'FUND-1'), 'submitted', 'a sponsor-paid bill logged by a volunteer without the sponsorship permission waits for approval');
select t.as_user(:'tre');
select public.approve_expense((select id from public.expenses where invoice_no = 'FUND-1'));
select t.as_owner();
select t.is((select outstanding from public.v_sponsorship_status where sponsor_id = :'fsp' and event_id = :'fev'), 0.00, 'once approved it is recorded and nothing is left outstanding');
select t.is((select status from public.expenses where invoice_no = 'FUND-1'), 'paid', 'and it is paid');
select t.as_owner();
rollback;
