\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set com1 '00000000-0000-0000-0000-000000000021'
\set com2 '00000000-0000-0000-0000-000000000022'
\set tre  '00000000-0000-0000-0000-000000000031'
\set adm  '00000000-0000-0000-0000-000000000051'
\set adm2 '00000000-0000-0000-0000-000000000052'

-- Up to the threshold (2000): no approval step.
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'Small item', 2000, 'INV1', date '2026-03-01') as e1 \gset
select public.submit_expense(:'y', :'c_idol', :'v1', 'Big item', 2001, 'INV2', date '2026-03-01') as e2 \gset
select t.as_owner();
select t.is((select status from public.expenses where id = :'e1'), 'approved', 'exactly the threshold needs no approval');
select t.ok((select auto_approved from public.expenses where id = :'e1'), 'marked as auto-approved');
select t.is((select status from public.expenses where id = :'e2'), 'submitted', 'above the threshold waits for an approver');
select t.is((select doc_no from public.expenses where id = :'e2'), 'EXP-2026-0002', 'expense numbers are sequential');

-- Approval: not your own, needs an approval permission.
select t.as_user(:'vol1');
select t.throws(format($$select public.approve_expense(%L)$$, :'e2'), 'permission denied', 'a volunteer cannot approve');
select t.as_owner();
select t.as_user(:'tre');
select public.submit_expense(:'y', :'c_banq', :'v1', 'Treasurer bill', 5000, 'INV3', date '2026-03-01') as e3 \gset
select t.throws(format($$select public.approve_expense(%L)$$, :'e3'), 'maker-checker', 'you cannot approve your own expense');
select public.approve_expense(:'e2', 'ok');
select t.as_owner();
select t.is((select status from public.expenses where id = :'e2'), 'approved', 'one approval is enough by default');
select t.as_user(:'adm');
select t.throws(format($$select public.approve_expense(%L)$$, :'e2'), 'only a submitted', 'an approved expense cannot be approved again');
select t.as_owner();

-- The number of approvers is a setting, not code.
select t.as_user(:'adm');
update public.settings set value = '2' where key = 'approval.required_count';
select t.as_owner();
select t.is((select value #>> '{}' from public.settings where key = 'approval.required_count'), '2', 'admin changed the approver count in settings');
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'Needs two', 3000, null, date '2026-03-01') as e4 \gset
select t.as_owner();
select t.as_user(:'adm'); select public.approve_expense(:'e4'); select t.as_owner();
select t.is((select status from public.expenses where id = :'e4'), 'submitted', 'still waiting after one of two approvals');
select t.as_user(:'adm');
select t.throws(format($$select public.approve_expense(%L)$$, :'e4'), 'duplicate', 'the same approver cannot count twice');
select t.as_owner();
select t.as_user(:'adm2'); select public.approve_expense(:'e4'); select t.as_owner();
select t.is((select status from public.expenses where id = :'e4'), 'approved', 'approved after two distinct approvers');

-- Reject and cancel.
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'To reject', 4000, null, date '2026-03-01') as e5 \gset
select public.submit_expense(:'y', :'c_idol', :'v1', 'To cancel', 4000, null, date '2026-03-01') as e6 \gset
select public.cancel_expense(:'e6', 'not needed');
select t.as_owner();
select t.is((select status from public.expenses where id = :'e6'), 'cancelled', 'the requester can withdraw their own expense');
select t.as_user(:'adm');
select t.throws(format($$select public.reject_expense(%L, '')$$, :'e5'), 'reason', 'rejecting needs a reason');
select public.reject_expense(:'e5', 'duplicate bill');
select t.as_owner();
select t.is((select status from public.expenses where id = :'e5'), 'rejected', 'rejected');

-- Paying needs the right permission, a bill (or a stated reason), and respects the bill amount.
select t.as_user(:'com1');
select t.throws(format($$select public.pay_expense(%L, 100, %L, %L, %L, date '2026-03-02', null, 'U1')$$, :'e1', :'m_upi', :'st_adv', :'f_bank'), 'permission denied', 'committee cannot pay');
select t.as_owner();
select t.as_user(:'tre');
select t.throws(format($$select public.pay_expense(%L, 100, %L, %L, %L, date '2026-03-02', null, 'U1')$$, :'e1', :'m_upi', :'st_adv', :'f_bank'), 'bill or receipt', 'paying needs a bill on file or a reason');
select t.throws(format($$select public.pay_expense(%L, 100, %L, %L, %L, date '2026-03-02', null, null, 'seller gave none')$$, :'e1', :'m_upi', :'st_adv', :'f_bank'), 'transaction reference', 'UPI payment needs a reference');
select t.throws(format($$select public.pay_expense(%L, 5000, %L, %L, %L, date '2026-03-02', null, 'U1', 'no bill')$$, :'e1', :'m_upi', :'st_adv', :'f_bank'), 'the bill is', 'cannot pay more than the bill');
select t.throws(format($$select public.pay_expense(%L, 100, %L, %L, %L, date '2026-03-02', null, 'U1', 'x')$$, :'e5', :'m_upi', :'st_adv', :'f_bank'), 'only an approved', 'a rejected expense cannot be paid');
select t.as_owner();

-- Pay in two parts: bank balance falls, status turns paid on the last part.
select t.as_user(:'tre');
select public.pay_expense(:'e1', 800, :'m_upi', :'st_adv', :'f_bank', date '2026-03-02', null, 'U2', 'seller gave no bill') as ep1 \gset
select t.as_owner();
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 99200.00, 'bank balance falls by the payment');
select t.is((select status from public.expenses where id = :'e1'), 'approved', 'still approved after a part payment');
select t.ok(exists (select 1 from public.v_flags where flag = 'no_bill' and record_id = :'ep1'), 'a payment without a bill is flagged');
select t.as_user(:'vol1');
select public.attach_proof(:'k_bill', 'e/' || :'e1' || '/b.webp', 'b.webp', 'image/webp', 50000, repeat('b', 64), null, :'e1') as bill1 \gset
select t.as_owner();
select t.as_user(:'tre');
select public.pay_expense(:'e1', 1200, :'m_upi', :'st_full', :'f_bank', date '2026-03-03', null, 'U3') as ep2 \gset
select t.as_owner();
select t.is((select status from public.expenses where id = :'e1'), 'paid', 'paid once payments reach the bill');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 98000.00, 'bank balance after both parts');
select t.is((select actual from public.v_budget_position where year_id = :'y' and category_id = :'c_idol'), 2000.00, 'budget "spent" follows payments');

-- Void a payment: reversal entry, status steps back.
select t.as_user(:'tre');
select t.throws(format($$select public.void_expense_payment(%L, '')$$, :'ep2'), 'reason', 'void needs a reason');
select public.void_expense_payment(:'ep2', 'wrong amount');
select t.as_owner();
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 99200.00, 'the voided payment is reversed in the ledger');
select t.is((select status from public.expenses where id = :'e1'), 'approved', 'a paid expense steps back to approved after a void');
select t.throws(format($$update public.expense_payments set amount = 1 where id = %L$$, :'ep1'), 'cannot be edited', 'a posted payment cannot be edited');
select t.throws(format($$update public.expenses set bill_amount = 1 where id = %L$$, :'e1'), 'cannot be edited', 'a submitted bill cannot be edited');

-- Donor-funded: counts as a donation AND an expense, touches neither bank nor cash.
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_chitra', 100, :'m_cash', date '2026-03-04', null, 5000) is not null;
select public.submit_expense(:'y', :'c_banq', :'v1', 'Caterer', 1500, 'INV9', date '2026-03-04') as e7 \gset
select t.as_owner();
select t.settle();
select t.as_user(:'tre');
select t.throws(format($$select public.pay_expense(%L, 1500, %L, %L, %L, date '2026-03-04', null, null, 'handed over')$$, :'e7', :'m_cash', :'st_full', :'f_donor'), 'donor is required', 'a donor-funded payment must name the donor');
select public.pay_expense(:'e7', 1500, :'m_cash', :'st_full', :'f_donor', date '2026-03-04', :'d_chitra', null, 'donor paid caterer directly') as ep3 \gset
select t.as_owner();
select t.is((select count(*)::int from public.ledger_entries where source_id = :'ep3'), 2, 'donor-funded posts an in and an out');
select t.is((select balance from public.v_account_balances where account_id = :'a_pass'), 0.00, 'the pass-through account nets to zero');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 99200.00, 'bank balance unchanged by a donor-funded payment');
select t.is((select received from public.v_pledge_status where donor_id = :'d_chitra'), 1600.00, 'the donor-funded amount (1500) counts toward what the donor gave, on top of the 100 paid to us');
select t.is((select actual from public.v_budget_position where year_id = :'y' and category_id = :'c_banq'), 1500.00, 'and counts against the category budget');

-- Unbudgeted categories are blocked unless the setting allows them (then flagged).
select t.as_owner();
insert into public.expense_categories (name) values ('Unplanned');
select t.as_user(:'vol1');
select t.throws(format($$select public.submit_expense(%L, (select id from public.expense_categories where name = 'Unplanned'), null, 'x', 100, null, date '2026-03-01')$$, :'y'), 'no budget line', 'a category without a budget line is refused');
select t.as_owner();
select t.as_user(:'adm');
update public.settings set value = 'true' where key = 'expense.allow_unbudgeted';
select t.as_owner();
select t.as_user(:'vol1');
select public.submit_expense(:'y', (select id from public.expense_categories where name = 'Unplanned'), null, 'x', 100, null, date '2026-03-01') as e8 \gset
select t.as_owner();
select t.ok((select unbudgeted from public.expenses where id = :'e8'), 'allowed when the setting says so, and marked unbudgeted');
select t.ok(exists (select 1 from public.v_flags where flag = 'unbudgeted' and record_id = :'e8'), 'and flagged for review');
rollback;
