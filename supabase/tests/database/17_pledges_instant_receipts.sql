-- Promises and payments are separate; payments post at once; a donor paying a vendor reduces the promise.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set com1 '00000000-0000-0000-0000-000000000021'
\set tre  '00000000-0000-0000-0000-000000000031'
\set adm  '00000000-0000-0000-0000-000000000051'
\set adm2 '00000000-0000-0000-0000-000000000052'

-- A promise alone moves no money.
select t.as_user(:'vol1');
select public.set_pledge(:'y', :'d_asha', 5000) as pl \gset
select t.as_owner();
select t.is((select count(*)::int from public.ledger_entries where source_type = 'donation_payment'), 0, 'a promise reaches neither donations nor the cash book');
select t.is((select balance_due from public.v_pledge_status where pledge_id = :'pl'), 5000.00, 'the whole promise is due');
select t.is((select status from public.v_pledge_status where pledge_id = :'pl'), 'pending', 'and it is pending');

-- Part payments: each is recorded and posted at once, the promise falls.
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 1000, :'m_cash', date '2026-03-01') as pay1 \gset
select t.as_owner();
select t.settle();
select t.is((select amount from public.ledger_entries where source_id = :'pay1'), 1000.00, 'the first part payment is in the cash book immediately');
select t.is((select balance_due from public.v_pledge_status where pledge_id = :'pl'), 4000.00, 'the promise falls by what was paid');
select t.is((select status from public.v_pledge_status where pledge_id = :'pl'), 'partial', 'status: partial');

-- The donor pays a vendor directly: the promise falls by that amount; the expense still follows its own rules.
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'Idol advance paid by donor', 3000, null, date '2026-03-02') as ex \gset
select t.as_user(:'tre');
select t.throws(format($$select public.pay_expense(%L, 1500, %L, %L, %L, date '2026-03-03', %L)$$, :'ex', :'m_cash', :'st_adv', :'f_donor', :'d_asha'),
  'only an approved expense', 'a donor''s direct payment still needs the expense to be approved first');
select t.as_owner();
select t.is((select balance_due from public.v_pledge_status where pledge_id = :'pl'), 4000.00, 'so the promise has not moved yet');
select t.as_user(:'adm'); select public.approve_expense(:'ex');
select t.as_user(:'tre');
select public.pay_expense(:'ex', 1500, :'m_cash', :'st_adv', :'f_donor', date '2026-03-03', :'d_asha', null, 'donor paid vendor') as epay \gset
select t.as_owner();
select t.is((select balance_due from public.v_pledge_status where pledge_id = :'pl'), 2500.00, 'once paid, the donor''s direct payment is deducted from the promise');
select t.is((select received from public.v_pledge_status where pledge_id = :'pl'), 2500.00, 'and counts as received from this donor');
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 1000.00, 'cash in hand is untouched by the direct payment');

-- Undo the expense payment and the promise comes back.
select t.as_user(:'tre');
select public.void_expense_payment(:'epay', 'wrong donor');
select t.as_owner();
select t.is((select balance_due from public.v_pledge_status where pledge_id = :'pl'), 4000.00, 'voiding the expense payment restores the promise');

-- Paying more than promised is allowed and flagged, never blocked.
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 4500, :'m_cash', date '2026-03-04') as pay2 \gset
select t.as_owner();
select t.settle();
select t.is((select status from public.v_pledge_status where pledge_id = :'pl'), 'overpaid', 'more than promised is shown as overpaid');

-- ---------------------------------------------------------------- the same for a sponsor paying a vendor directly
select t.as_user(:'vol1');
insert into public.sponsors (name) values ('Direct Sweets');
select t.as_owner();
select id as spr from public.sponsors where name = 'Direct Sweets' \gset
select t.as_owner();
insert into public.events (year_id, name) values (:'y', 'Test event 17');
select id as tev from public.events where name = 'Test event 17' \gset
select t.as_user(:'vol1');
select public.create_sponsorship(:'y', :'spr', 10000, null, :'tev') as sps \gset
select public.record_sponsorship_payment(:'sps', 1000, :'m_cash', date '2026-03-05') as sp1 \gset
select public.submit_expense(:'y', :'c_banq', :'v1', 'Catering paid by the sponsor', 3000, null, date '2026-03-06') as ex2 \gset
select t.as_user(:'adm'); select public.approve_expense(:'ex2');
select t.as_user(:'tre');
select t.throws(format($$select public.pay_expense(%L, 2000, %L, %L, %L, date '2026-03-07', %L, null, 'x', %L)$$, :'ex2', :'m_cash', :'st_adv', :'f_donor', :'d_asha', :'spr'),
  'not both', 'a payment is by a donor or a sponsor, not both');
select t.throws(format($$select public.pay_expense(%L, 2000, %L, %L, %L, date '2026-03-07', null, null, 'x', %L)$$, :'ex2', :'m_cash', :'st_adv', :'f_bank', :'spr'),
  'only be given for a payment made directly', 'a sponsor cannot be named on an ordinary payment');
select public.pay_expense(:'ex2', 2000, :'m_cash', :'st_adv', :'f_donor', date '2026-03-07', null, null, 'sponsor paid caterer', :'spr') as ep2 \gset
select t.as_owner();
select t.is((select outstanding from public.v_sponsorship_status where sponsorship_id = :'sps'), 7000.00, 'the sponsor''s direct payment is deducted from what they promised');
select t.is((select received from public.v_sponsorship_status where sponsorship_id = :'sps'), 3000.00, 'and counts as received from them (1000 to us + 2000 to the caterer)');
select t.is((select paid_to_vendors from public.v_sponsorship_status where sponsorship_id = :'sps'), 2000.00, 'the view shows how much went straight to vendors');
select t.is((select count(*)::int from public.v_books_integrity where not ok), 0, 'the double-entry books still balance');
select t.ok(exists (select 1 from public.journal_lines jl join public.journal_entries je on je.id = jl.entry_id join public.ledger_accounts la on la.id = jl.ledger_account_id
                     where je.source_id = :'ep2' and la.system_key = 'sponsorship_income'), 'it is booked as sponsorship income, not donation income');
select t.as_user(:'tre');
select public.void_expense_payment(:'ep2', 'wrong sponsor');
select t.as_owner();
select t.is((select outstanding from public.v_sponsorship_status where sponsorship_id = :'sps'), 9000.00, 'voiding it restores the promise');
select t.ok(not exists (select 1 from public.permissions where code = 'sponsorship.verify')
                and not exists (select 1 from public.role_permissions where permission_code = 'sponsorship.verify'),
         'sponsorship payments still post at once: there is no sponsorship verify permission');
rollback;
