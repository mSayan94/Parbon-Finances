-- "Everything is dynamic": with no code or migration change an admin adds a new year, donor
-- category, payment mode, account, role and expense category, and each works end to end.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set com1 '00000000-0000-0000-0000-000000000021'
\set tre  '00000000-0000-0000-0000-000000000031'
\set adm  '00000000-0000-0000-0000-000000000051'

select t.as_user(:'adm');
select t.throws($$insert into public.accounts (name, type) values ('Second bank', 'bank')$$, 'accounts_one_bank_one_cash', 'only one active Bank account is allowed');
-- Accounts are data: the Cash account is renamed and a new payment mode points at it (a second Bank or Cash is not allowed).
update public.accounts set name = 'Wallet' where name = 'Cash box';
insert into public.donor_categories (name, color) values ('Corporate Sponsor', '#336699');
insert into public.expense_categories (name) values ('Sound System');
insert into public.proof_kinds (name) values ('Delivery Note');
insert into public.funded_by_types (name, is_donor_funded) values ('Petty Cash', false);
select id as w from public.accounts where name = 'Wallet' \gset
insert into public.payment_modes (name, default_account_id, requires_proof, requires_txn_ref) values ('Card', :'w', false, false);
insert into public.roles (name, description) values ('Gate Keeper', 'Can only see totals');
insert into public.role_permissions (role_id, permission_code) select id, 'totals.read' from public.roles where name = 'Gate Keeper';
select public.grant_role('00000000-0000-0000-0000-000000000099', (select id from public.roles where name = 'Gate Keeper'));
select t.as_owner();
select id as m_card from public.payment_modes where name = 'Card' \gset
select id as cat_corp from public.donor_categories where name = 'Corporate Sponsor' \gset
select id as c_sound from public.expense_categories where name = 'Sound System' \gset

-- A new year, copying the budget and carrying the closing balance forward.
select t.as_user(:'tre');
select public.set_budget_line(:'y', :'c_sound', 5000) is not null;
select t.as_owner();
select t.as_user(:'adm');
update public.settings set value = '4000' where key = 'date.future_allowance_days';   -- a setting, so a future year can be tried today
select public.open_new_year('2027', date '2027-01-01', date '2027-12-31', :'y') as y2 \gset
select t.as_owner();
select t.is((select count(*)::int from public.budget_lines where year_id = :'y2' and is_current), 3, 'the new year copied the budget lines');
select t.is((select opening from public.v_fund_summary where year_id = :'y2'), 100000.00, 'and carried the closing balance forward as the opening entry');

-- Use all of it end to end in the new year.
select t.as_user(:'vol1');
select public.record_donation(:'y2', :'d_asha', 2500, :'m_card', date '2027-02-01', null, 2500, :'cat_corp') as p1 \gset
select t.as_owner();
select t.settle();
select t.as_user(:'com1'); select t.as_owner();
select t.is((select balance from public.v_account_balances where account_id = :'w'), 2500.00, 'a new mode posts to its new account');
select t.is((select donor_category_id from public.pledges where year_id = :'y2' and donor_id = :'d_asha'), :'cat_corp'::uuid, 'the new donor category is used on the pledge');
select t.is((select (x ->> 'received')::numeric from jsonb_array_elements(public.dashboard_totals(:'y2') -> 'by_category') x where x ->> 'name' = 'Corporate Sponsor'), 2500.00, 'and appears on the dashboard by category without any code');
select t.is((select doc_no from public.donation_payments where id = :'p1'), 'DON-2027-0001', 'document numbers restart in the new year');
select t.as_user(:'vol1');
select public.submit_expense(:'y2', :'c_sound', :'v1', 'PA hire', 1800, null, date '2027-02-02') as e1 \gset
select t.as_owner();
select t.as_user(:'tre');
select public.pay_expense(:'e1', 1800, :'m_card', null, (select id from public.funded_by_types where name = 'Petty Cash'), date '2027-02-03', null, null, 'cash memo lost') is not null;
select t.as_owner();
select t.is((select balance from public.v_account_balances where account_id = :'w'), 700.00, 'a new account balance moves with the new mode');
select t.is((select spent from public.v_budget_vs_actual where year_id = :'y2' and category_id = :'c_sound'), 1800.00, 'a new expense category reports against its budget');
select t.is((select count(*)::int from public.v_integrity_results where not ok), 0, 'integrity checks still pass');

-- A new role's permissions apply immediately.
select t.as_user('00000000-0000-0000-0000-000000000099');
select t.ok(public.my_permissions() = array['totals.read'], 'a new role grants exactly its permissions');
select t.ok((public.dashboard_totals(:'y2') -> 'fund' ->> 'collected')::numeric = 2500, 'and they work at once');
select t.throws(format($$select public.record_donation(%L,%L,5,%L,date '2027-02-01')$$, :'y2', :'d_asha', :'m_card'), 'permission denied', 'but nothing more');
select t.as_owner();
-- Changing a mode's default account affects only future postings.
select t.as_user(:'adm');
update public.payment_modes set default_account_id = :'a_bank' where id = :'m_card';
select t.as_owner();
select t.is((select balance from public.v_account_balances where account_id = :'w'), 700.00, 'changing a mode''s account leaves past postings where they were');
select t.is((select account_id from public.donation_payments where id = :'p1'), :'w'::uuid, 'the payment keeps the account it was posted to');
rollback;
