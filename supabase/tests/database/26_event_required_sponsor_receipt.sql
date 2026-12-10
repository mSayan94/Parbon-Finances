-- A promise is always against an event; receiving from a sponsor reduces an open promise or records a new, fully paid one.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set aud  '00000000-0000-0000-0000-000000000041'
\set tre  '00000000-0000-0000-0000-000000000031'

select t.as_owner();
insert into public.events (year_id, name) values (:'y', 'Event A'), (:'y', 'Event B');
select id as ea from public.events where name = 'Event A' \gset
select id as eb from public.events where name = 'Event B' \gset
insert into public.sponsors (name) values ('Pledged Co'), ('Fresh Co');
select id as sp_old from public.sponsors where name = 'Pledged Co' \gset
select id as sp_new from public.sponsors where name = 'Fresh Co' \gset

select t.as_user(:'vol1');
select t.throws(format($$select public.create_sponsorship(%L, %L, 500)$$, :'y', :'sp_old'), 'against an event', 'a sponsorship needs an event');
select t.throws(format($$select public.create_commitment(%L, %L, 500)$$, :'y', :'d_asha'), 'against an event', 'a donor promise needs an event');
select public.create_sponsorship(:'y', :'sp_old', 10000, null, :'ea') as s_old \gset

-- An existing promise for the event is reduced by the payment.
select (public.receive_from_sponsor(:'y', :'sp_old', :'ea', 4000, :'m_cash', date '2026-03-05')->>'new_promise')::boolean as is_new \gset
select t.as_owner();
select t.is(:'is_new'::boolean, false, 'the open promise for that event is used');
select t.is((select outstanding from public.v_sponsorship_status where sponsorship_id = :'s_old'), 6000.00, 'the payment is deducted from the promised amount');
select t.is((select count(*)::int from public.sponsorships where sponsor_id = :'sp_old'), 1, 'and no second promise is made');

-- No promise for another event: the amount is recorded as the promise and paid at once.
select t.as_user(:'vol1');
select public.receive_from_sponsor(:'y', :'sp_old', :'eb', 2500, :'m_cash', date '2026-03-06') as r2 \gset
select t.as_owner();
select t.is((select outstanding from public.v_sponsorship_status where event_id = :'eb' and sponsor_id = :'sp_old'), 0.00, 'a different event gets its own promise, paid in full');
select t.is((select committed_amount from public.v_sponsorship_status where event_id = :'eb' and sponsor_id = :'sp_old'), 2500.00, 'the promise equals the amount received');

-- A sponsor with no promise at all.
select t.as_user(:'vol1');
select public.receive_from_sponsor(:'y', :'sp_new', :'ea', 700, :'m_cash', date '2026-03-07') as r3 \gset
select t.as_owner();
select t.is((select outstanding from public.v_sponsorship_status where sponsor_id = :'sp_new'), 0.00, 'a new sponsor has nothing outstanding after paying');
select t.is((select received from public.v_sponsorship_status where sponsor_id = :'sp_new'), 700.00, 'and the money is counted as received');

-- Guards.
select t.as_user(:'vol1');
select t.throws(format($$select public.receive_from_sponsor(%L, %L, null, 10, %L, date '2026-03-07')$$, :'y', :'sp_new', :'m_cash'), 'against an event', 'receiving from a sponsor needs an event');
select t.as_user(:'aud');
select t.throws(format($$select public.receive_from_sponsor(%L, %L, %L, 10, %L, date '2026-03-07')$$, :'y', :'sp_new', :'ea', :'m_cash'), 'permission denied', 'an auditor cannot record a sponsor receipt');
select t.as_owner();

-- A sponsor paying a vendor directly, logged by a volunteer: it waits for an approver; when approved, income and spending are both booked and bank and cash do not move.
create function t.proof(p_kind uuid, p_n text) returns jsonb language sql as $$
  select jsonb_build_object('kind_id', p_kind, 'storage_path', 'x/' || p_n || '.webp', 'file_name', p_n || '.webp', 'mime', 'image/webp', 'size_bytes', 1000, 'sha256', repeat('a', 64)) $$;
select t.as_owner();
select balance as bank_before from public.v_account_balances where account_id = :'a_bank' \gset
select balance as cash_before from public.v_account_balances where account_id = :'a_cash' \gset
select t.as_user(:'vol1');
select (public.record_sponsor_paid_expense(:'y', :'sp_old', :'ea', :'c_idol', :'v1', 'Tent paid by sponsor', 3000, date '2026-03-08', 'INV-SP', null, null, false, null, t.proof(:'k_bill', 'sp1'))->>'expense_id')::uuid as spx \gset
select t.as_owner();
select t.is((select status from public.expenses where id = :'spx'), 'submitted', 'a volunteer''s sponsor-paid bill is routed for approval');
select t.is((select outstanding from public.v_sponsorship_status where sponsorship_id = :'s_old'), 6000.00, 'nothing is deducted from the sponsor''s promise yet');
select t.is((select count(*)::int from public.expense_payments where expense_id = :'spx'), 0, 'and nothing is booked yet');
select t.as_user(:'vol1');
select t.throws(format($$select public.approve_expense(%L)$$, :'spx'), 'permission denied', 'the volunteer cannot approve their own entry');
select t.as_user(:'tre');
select public.approve_expense(:'spx');
select t.as_owner();
select t.is((select outstanding from public.v_sponsorship_status where sponsorship_id = :'s_old'), 3000.00, 'approved: the bill is deducted from that promise (6000 - 3000)');
select t.is((select status from public.expenses where invoice_no = 'INV-SP'), 'paid', 'and the bill is paid');
select t.is((select pm.name from public.expense_payments ep join public.payment_modes pm on pm.id = ep.mode_id join public.expenses x on x.id = ep.expense_id where x.invoice_no = 'INV-SP'), 'N/A', 'the payment mode is N/A');
select t.is((select is_active from public.payment_modes where is_not_applicable), false, 'and N/A is never offered in a list');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), :'bank_before'::numeric, 'the bank does not move');
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), :'cash_before'::numeric, 'the cash box does not move');
select t.is((select count(*)::int from public.ledger_entries where source_type = 'donor_funded_in' and account_id = :'a_pass' and amount = 3000), 1, 'the sponsor contribution is booked as money in');
select t.is((select count(*)::int from public.ledger_entries where source_type = 'donor_funded_out' and account_id = :'a_pass' and amount = 3000), 1, 'and the same amount as spent');
select t.is((select spent from public.v_event_summary where event_id = :'ea'), 3000.00, 'the event shows it as spent');
select t.is((select count(*)::int from public.v_payables where doc_no = (select doc_no from public.expenses where invoice_no = 'INV-SP')), 0, 'and nothing is left to pay');

-- A sponsor with no promise for the event: once approved, the bill becomes the promise and is paid in full.
select t.as_user(:'vol1');
select (public.record_sponsor_paid_expense(:'y', :'sp_new', :'eb', :'c_idol', :'v1', 'Lights', 800, date '2026-03-09', 'INV-L', null, null, false, null, t.proof(:'k_bill', 'sp2'))->>'expense_id')::uuid as spl \gset
select t.as_owner();
select t.is((select count(*)::int from public.sponsorships where sponsor_id = :'sp_new' and event_id = :'eb'), 0, 'no promise is made while the bill waits');
select t.as_user(:'tre');
select public.approve_expense(:'spl');
select t.as_owner();
select t.is((select outstanding from public.v_sponsorship_status where sponsor_id = :'sp_new' and event_id = :'eb'), 0.00, 'a new promise made by a sponsor-paid bill has nothing outstanding');

-- The Treasurer logging one is booked at once (there is nobody else to approve it).
select t.as_user(:'tre');
select (public.record_sponsor_paid_expense(:'y', :'sp_old', :'ea', :'c_idol', :'v1', 'Banner paid by sponsor', 100, date '2026-03-09', 'INV-TR', null, null, false, null, t.proof(:'k_bill', 'sp3'))->>'pending_approval')::boolean as tre_pending \gset
select t.as_owner();
select t.is(:'tre_pending'::boolean, false, 'a bill logged by the Treasurer is not left waiting');
select t.is((select status from public.expenses where invoice_no = 'INV-TR'), 'paid', 'and is booked');
select t.as_user(:'vol1');
select t.throws(format($$select public.record_sponsor_paid_expense(%L, %L, null, %L, %L, 'x', 10, date '2026-03-09', null, null, null, false, null, t.proof(%L, 'z'))$$, :'y', :'sp_new', :'c_idol', :'v1', :'k_bill'), 'against an event', 'a sponsor-paid bill needs an event');
select t.throws(format($$select public.record_sponsor_paid_expense(%L, %L, %L, %L, %L, 'x', 10, date '2026-03-09')$$, :'y', :'sp_new', :'ea', :'c_idol', :'v1'), 'attach the bill', 'a sponsor-paid bill needs the bill on file');
select t.as_owner();

-- How the vendor was paid can be set on an ordinary bill, by the person who entered it only.
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'Plain bill', 200, 'INV-PB', date '2026-03-10') as pb \gset
select public.set_expense_payment_mode(:'pb', :'m_cash');
select t.as_owner();
select t.is((select d2v_payment_mode_id from public.expenses where id = :'pb'), :'m_cash'::uuid, 'the payment mode is saved on the bill');
select t.as_user('00000000-0000-0000-0000-000000000012');
select t.throws(format($$select public.set_expense_payment_mode(%L, %L)$$, :'pb', :'m_bank'), 'only the person who entered', 'someone else cannot change it');
select t.as_user(:'vol1');
select t.throws(format($$select public.set_expense_payment_mode(%L, (select id from public.payment_modes where is_not_applicable))$$, :'pb'), 'unknown or inactive', 'N/A cannot be chosen by hand');
select t.as_owner();
