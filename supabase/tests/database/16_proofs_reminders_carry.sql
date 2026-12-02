-- Mandatory proofs, 2-hourly approver reminders, year-to-year carry-forward.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set com1 '00000000-0000-0000-0000-000000000021'
\set com2 '00000000-0000-0000-0000-000000000022'
\set tre  '00000000-0000-0000-0000-000000000031'
\set adm  '00000000-0000-0000-0000-000000000051'

-- Proofs are mandatory unless an organisation switches a kind off (the fixture switched them off).
update public.settings set value = 'true' where key like 'proof.required.%';

-- ---------------------------------------------------------------- donations
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 700, :'m_cash', date '2026-03-01', null, 700) as p1 \gset
select t.as_user(:'com1');
select t.throws(format($$select public.verify_donation(%L)$$, :'p1'), 'proof is required', 'a donation cannot be verified without proof, even in cash');
select t.as_user(:'vol1');
select public.attach_proof(:'k_shot', 'x/p1.webp', 'p1.webp', 'image/webp', 1000, repeat('a', 64), :'p1') is not null;
select t.as_user(:'com1');
select public.verify_donation(:'p1');
select t.as_owner();
select t.is((select status from public.donation_payments where id = :'p1'), 'verified', 'with proof, the donation verifies');

-- ---------------------------------------------------------------- sponsorship payments
select t.as_user(:'vol1');
insert into public.sponsors (name) values ('Proof Sweets');
select t.as_owner();
select id as sp1 from public.sponsors \gset
select t.as_user(:'vol1');
select public.create_sponsorship(:'y', :'sp1', 9000, null, null, null) as s1 \gset
select public.record_sponsorship_payment(:'s1', 3000, :'m_bank', date '2026-03-10', 'UTR-P1') as sp_pay \gset
select t.as_user(:'tre');
select t.throws(format($$select public.verify_sponsorship_payment(%L)$$, :'sp_pay'), 'proof is required', 'a sponsorship payment cannot be verified without proof');
select t.as_user(:'vol1');
select public.attach_proof(:'k_shot', 'x/sp1.webp', 'sp1.webp', 'image/webp', 1000, repeat('b', 64), null, null, null, null, :'sp_pay') is not null;
select t.as_user(:'tre');
select public.verify_sponsorship_payment(:'sp_pay');
select t.as_owner();
select t.is((select status from public.sponsorship_payments where id = :'sp_pay'), 'verified', 'with proof, the sponsorship payment verifies');
select t.as_user(:'com1');
select t.is((select count(*)::int from public.attachments where sponsorship_payment_id = :'sp_pay'), 1, 'the proof is stored against the sponsorship payment');
select t.as_user(:'vol1');
select t.throws(format($$select public.remove_proof(id, 'oops') from public.attachments where sponsorship_payment_id = %L$$, :'sp_pay'), 'never removed', 'proof of a verified sponsorship payment cannot be removed');

-- a kind can be switched off by the organisation
select t.as_owner();
update public.settings set value = 'false' where key = 'proof.required.sponsorship';
select t.as_user(:'vol1');
select public.record_sponsorship_payment(:'s1', 1000, :'m_bank', date '2026-03-11', 'UTR-P2') as sp_pay2 \gset
select t.as_user(:'tre');
select t.lives(format($$select public.verify_sponsorship_payment(%L)$$, :'sp_pay2'), 'switched off in settings, no proof is demanded');
select t.as_owner();
update public.settings set value = 'true' where key = 'proof.required.sponsorship';

-- ---------------------------------------------------------------- expenses
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'Needs a bill', 3000, null, date '2026-03-01') as e1 \gset
select public.submit_expense(:'y', :'c_idol', :'v1', 'Small, auto approved', 1500, null, date '2026-03-01') as e2 \gset
select t.as_user(:'com1');
select t.throws(format($$select public.approve_expense(%L)$$, :'e1'), 'proof is required', 'an expense cannot be approved without its bill');
select t.as_user(:'vol1');
select public.attach_proof(:'k_bill', 'x/e1.webp', 'e1.webp', 'image/webp', 1000, repeat('c', 64), null, :'e1') is not null;
select t.as_user(:'com1');
select public.approve_expense(:'e1');
select t.as_owner();
select t.is((select status from public.expenses where id = :'e1'), 'approved', 'with the bill, the expense is approved');
select t.as_user(:'vol1');
select t.throws(format($$select public.remove_proof(id, 'oops') from public.attachments where expense_id = %L$$, :'e1'), 'never removed', 'the bill of an approved expense cannot be removed');
select t.as_user(:'tre');
select t.throws(format($$select public.pay_expense(%L, 1500, %L, %L, %L, date '2026-03-02', null, null, 'no bill exists')$$, :'e2', :'m_cash', :'st_full', :'f_bank'),
  'proof is required', 'a "no bill" reason no longer replaces the bill');
select t.as_user(:'vol1');
select public.attach_proof(:'k_bill', 'x/e2.webp', 'e2.webp', 'image/webp', 1000, repeat('d', 64), null, :'e2') is not null;
select t.as_user(:'tre');
select t.lives(format($$select public.pay_expense(%L, 1500, %L, %L, %L, date '2026-03-02')$$, :'e2', :'m_cash', :'st_full', :'f_bank'), 'with the bill on file, the expense can be paid');
select t.as_owner();

-- ---------------------------------------------------------------- reminders
select set_config('request.jwt.claims', '', true);
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'Waiting for approval', 4000, null, date '2026-03-03') as e3 \gset
select public.attach_proof(:'k_bill', 'x/e3.webp', 'e3.webp', 'image/webp', 1000, repeat('e', 64), null, :'e3') is not null;
select public.record_donation(:'y', :'d_bimal', 300, :'m_cash', date '2026-03-04', null, 300) as p2 \gset
select public.attach_proof(:'k_shot', 'x/p2.webp', 'p2.webp', 'image/webp', 1000, repeat('9', 64), :'p2') is not null;
select t.is((select count(*)::int from public.my_pending_work() where kind = 'expense'), 0, 'the person who submitted it is not asked to approve it');
select t.as_user(:'com2');
select t.is((select count(*)::int from public.my_pending_work() where kind = 'expense'), 1, 'a committee member sees the expense waiting');
select t.is((select count(*)::int from public.my_pending_work() where kind = 'donation'), 1, 'and the donation waiting');
select t.as_owner();
select set_config('request.jwt.claims', '', true);

select t.ok(app.send_approval_reminders() >= 2, 'the reminder run notifies the people who have something waiting');
select t.is(app.send_approval_reminders(), 0, 'running again straight away sends nothing (the interval has not passed)');
select t.as_user(:'com2');
select t.is((select (counts ->> 'expenses')::int from public.notifications where kind = 'approval_reminder' and dismissed_at is null), 1, 'the reminder says how many expenses wait');
select t.is((select count(*)::int from public.notifications where user_id <> :'com2'), 0, 'nobody reads anyone else''s reminders');
select t.as_user(:'vol1');
select t.is((select count(*)::int from public.notifications where counts ->> 'expenses' <> '0'), 0, 'the submitter has no expense reminder');
select t.as_owner();
select set_config('request.jwt.claims', '', true);

update public.notifications set created_at = created_at - interval '3 hours';
select t.ok(app.send_approval_reminders() >= 2, 'after the interval the reminder is sent again');
select t.is((select count(*)::int from public.notifications where user_id = :'com2' and kind = 'approval_reminder' and dismissed_at is null), 1, 'the old unread reminder is replaced, not piled up');

update public.settings set value = '4' where key = 'reminder.interval_hours';
update public.notifications set created_at = created_at - interval '3 hours';
select t.is(app.send_approval_reminders(), 0, 'the interval is a setting (4 hours: 3 hours is too soon)');
update public.settings set value = 'false' where key = 'reminder.enabled';
update public.notifications set created_at = created_at - interval '5 hours';
select t.is(app.send_approval_reminders(), 0, 'reminders can be switched off');
update public.settings set value = 'true' where key = 'reminder.enabled';
select t.as_user(:'com2');
select t.ok(public.mark_notifications_read() >= 1, 'a person can mark their reminders read');
select t.is((select count(*)::int from public.notifications where read_at is null), 0, 'and none are left unread');
select t.as_owner();
select set_config('request.jwt.claims', '', true);

-- everything handled: nothing left to remind about
select t.as_user(:'com1'); select public.approve_expense(:'e3'); select t.as_user(:'tre'); select public.verify_donation(:'p2');
select t.as_owner();
select set_config('request.jwt.claims', '', true);
update public.notifications set created_at = created_at - interval '9 hours';
select t.is(app.send_approval_reminders(), 0, 'an empty queue sends nothing');

-- ---------------------------------------------------------------- carry-forward
select t.as_user(:'tre');
select public.create_fund('Carried fund', 'unrestricted') as f1 \gset
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_chitra', 5000, :'m_bank', date '2026-04-01', 'UTR-F1', 5000) as p3 \gset
select public.attach_proof(:'k_shot', 'x/p3.webp', 'p3.webp', 'image/webp', 1000, repeat('f', 64), :'p3') is not null;
select t.as_user(:'tre'); select public.designate_payment_fund('donation_payment', :'p3', :'f1'); select public.verify_donation(:'p3');
select t.as_owner();
select (coalesce(sum(case direction when 'in' then amount else -amount end), 0)) as bank_close from public.ledger_entries where year_id = :'y' and account_id = :'a_bank' \gset

select t.as_user(:'adm');
select public.open_new_year('2027', date '2027-01-01', date '2027-12-31') as y2 \gset
select t.as_owner();
select t.is((select coalesce(sum(case direction when 'in' then amount else -amount end), 0) from public.ledger_entries where year_id = :'y2' and account_id = :'a_bank'),
            :'bank_close'::numeric, 'the new year opens with last year''s closing balance, without asking');
select t.ok((select bool_and(ok) from public.v_carry_forward where year_id = :'y2'), 'every account carried exactly');
select t.is((select count(*)::int from public.budget_lines where year_id = :'y2'), 0, 'budgets are copied only when asked');
select t.is((select opening from public.v_fund_year_position where fund_id = :'f1' and year_id = :'y2'), 5000.00, 'the fund''s unspent balance is its opening next year');
select t.is((select closing from public.v_fund_year_position where fund_id = :'f1' and year_id = :'y'), 5000.00, 'and was its closing balance last year');
select t.is((select opening from public.v_fund_year_position where fund_id = :'f1' and year_id = :'y'), 0.00, 'the first year has nothing to carry in');

-- last year moves after the carry: the gap is visible and can be closed, nothing posted is edited
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 2500, :'m_bank', date '2026-05-01', 'UTR-L1', 2500) as p4 \gset
select public.attach_proof(:'k_shot', 'x/p4.webp', 'p4.webp', 'image/webp', 1000, repeat('1', 64), :'p4') is not null;
select t.as_user(:'tre'); select public.verify_donation(:'p4');
select t.as_owner();
select t.is((select difference from public.v_carry_forward where year_id = :'y2' and account_id = :'a_bank'), 2500.00, 'the late entry shows as a gap');
select t.as_user(:'vol1');
select t.throws(format($$select public.carry_forward_sync(%L)$$, :'y2'), 'permission denied', 'only year managers can sync');
select t.as_user(:'adm');
select t.is(public.carry_forward_sync(:'y2'), 1, 'syncing posts one adjustment');
select t.as_owner();
select t.ok((select bool_and(ok) from public.v_carry_forward where year_id = :'y2'), 'the books agree again');
select t.is((select count(*)::int from public.ledger_entries where year_id = :'y2' and source_type = 'carry_forward'), 1, 'as a new entry, not an edit');
select t.is((select count(*)::int from public.v_books_integrity where not ok), 0, 'the double-entry books still balance');
select t.as_user(:'adm');
select t.is(public.carry_forward_sync(:'y2'), 0, 'syncing again changes nothing');
select t.as_owner();
