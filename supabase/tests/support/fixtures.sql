-- Test fixtures (literal names are fine here). Each test file runs inside one transaction
-- and rolls back, so nothing leaks between files. Load with: \ir ../support/fixtures.sql
begin;
select set_config('t.n', '0', false);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000011', 'vol1@test', '{"full_name":"Vol One"}'),
  ('00000000-0000-0000-0000-000000000012', 'vol2@test', '{"full_name":"Vol Two"}'),
  ('00000000-0000-0000-0000-000000000021', 'com1@test', '{"full_name":"Com One"}'),
  ('00000000-0000-0000-0000-000000000022', 'com2@test', '{"full_name":"Com Two"}'),
  ('00000000-0000-0000-0000-000000000031', 'tre@test',  '{"full_name":"Treasurer"}'),
  ('00000000-0000-0000-0000-000000000041', 'aud@test',  '{"full_name":"Auditor"}'),
  ('00000000-0000-0000-0000-000000000051', 'adm@test',  '{"full_name":"Admin One"}'),
  ('00000000-0000-0000-0000-000000000052', 'adm2@test', '{"full_name":"Admin Two"}'),
  ('00000000-0000-0000-0000-000000000099', 'none@test', '{"full_name":"No Roles"}');

-- Unlisted sign-ups start disabled; the fixtures represent already-onboarded people.
update public.profiles set status = 'active';

insert into public.user_roles (user_id, role_id)
select v.uid::uuid, r.id from (values
  ('00000000-0000-0000-0000-000000000011', 'volunteer'),
  ('00000000-0000-0000-0000-000000000012', 'volunteer'),
  ('00000000-0000-0000-0000-000000000021', 'committee'),
  ('00000000-0000-0000-0000-000000000022', 'committee'),
  ('00000000-0000-0000-0000-000000000031', 'treasurer'),
  ('00000000-0000-0000-0000-000000000041', 'auditor'),
  ('00000000-0000-0000-0000-000000000051', 'admin'),
  ('00000000-0000-0000-0000-000000000052', 'admin')) v(uid, rn)
join public.roles r on r.name = v.rn;

insert into public.expense_categories (name) values ('Idol'), ('Banquet');
insert into public.donors (full_name, donor_category_id, block, flat)
select n, (select id from public.donor_categories where name = 'External Devotee'), 'A', f
from (values ('Asha Roy', '101'), ('Bimal Sen', '102'), ('Chitra Das', '103')) v(n, f);
insert into public.vendors (name) values ('Test Vendor');

select id as y from public.puja_years where label = '2026' \gset
select id as m_cash from public.payment_modes where name = 'Cash' \gset
select id as m_upi from public.payment_modes where name = 'UPI' \gset
select id as m_bank from public.payment_modes where name = 'Bank Transfer' \gset
select id as a_bank from public.accounts where name = 'Bank' \gset
select id as a_cash from public.accounts where name = 'Cash box' \gset
select id as a_pass from public.accounts where type = 'pass_through' \gset
select id as d_asha from public.donors where full_name = 'Asha Roy' \gset
select id as d_bimal from public.donors where full_name = 'Bimal Sen' \gset
select id as d_chitra from public.donors where full_name = 'Chitra Das' \gset
select id as c_idol from public.expense_categories where name = 'Idol' \gset
select id as c_banq from public.expense_categories where name = 'Banquet' \gset
select id as v1 from public.vendors where name = 'Test Vendor' \gset
select id as k_shot from public.proof_kinds where name = 'Screenshot' \gset
select id as k_bill from public.proof_kinds where name = 'Bill' \gset
select id as st_adv from public.payment_stages where name = 'Advance' \gset
select id as st_full from public.payment_stages where name = 'Full Payment' \gset
select id as f_bank from public.funded_by_types where not is_donor_funded limit 1 \gset
select id as f_donor from public.funded_by_types where is_donor_funded limit 1 \gset

-- Budget lines, set the way the app would (as the treasurer).
select t.as_user('00000000-0000-0000-0000-000000000031');
select public.set_budget_line(:'y', :'c_idol', 40000) is not null;
select public.set_budget_line(:'y', :'c_banq', 60000) is not null;
select t.as_owner();
-- Opening balance: 100000 in the bank.
select t.as_user('00000000-0000-0000-0000-000000000051');
select public.set_opening_balance(:'y', :'a_bank', 100000, date '2025-11-01') is not null;
select t.as_owner();

-- Most tests are about other rules, so proofs are not demanded here; 16_proofs_reminders_carry.sql turns them back on.
update public.settings set value = 'false' where key like 'proof.required.%';
update public.payment_modes set requires_proof = false;
