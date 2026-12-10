-- Mandatory proofs, 2-hourly approver reminders, year-to-year carry-forward.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set com1 '00000000-0000-0000-0000-000000000021'
\set com2 '00000000-0000-0000-0000-000000000022'
\set tre  '00000000-0000-0000-0000-000000000031'
\set adm  '00000000-0000-0000-0000-000000000051'
\set adm2 '00000000-0000-0000-0000-000000000052'

create function t.proof(p_kind uuid, p_n text) returns jsonb language sql as $$
  select jsonb_build_object('kind_id', p_kind, 'storage_path', 'x/' || p_n || '.webp', 'file_name', p_n || '.webp', 'mime', 'image/webp', 'size_bytes', 1000, 'sha256', repeat('a', 64)) $$;

-- Proofs are mandatory unless an organisation switches a kind off (the fixture switched them off).
update public.settings set value = 'true' where key like 'proof.required.%';

-- ---------------------------------------------------------------- donations: proof comes with the receipt
select t.as_owner();
update public.payment_modes set requires_proof = true where id = :'m_bank';
select t.as_user(:'vol1');
select t.throws(format($$select public.record_donation(%L,%L,700,%L,date '2026-03-01','UTR0',700)$$, :'y', :'d_asha', :'m_bank'), 'proof is required', 'a bank or UPI donation cannot be recorded without proof (cash may be, as agreed)');
select t.is((select count(*)::int from public.donation_payments), 0, 'and nothing was saved');
select t.as_owner();
update public.payment_modes set requires_proof = false where id = :'m_bank';
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 700, :'m_cash', date '2026-03-01', null, 700, null, null, t.proof(:'k_shot', 'p1')) as p1 \gset
select t.as_owner();
select t.settle();
select t.is((select status from public.donation_payments where id = :'p1'), 'verified', 'with proof, the donation is recorded and posted');
select t.is((select count(*)::int from public.attachments where donation_payment_id = :'p1'), 1, 'the proof is stored with it');

-- ---------------------------------------------------------------- sponsorship payments
select t.as_user(:'vol1');
insert into public.sponsors (name) values ('Proof Sweets');
select t.as_owner();
select id as sp1 from public.sponsors \gset
select t.as_owner();
insert into public.events (year_id, name) values (:'y', 'Test event 16');
select id as tev from public.events where name = 'Test event 16' \gset
select t.as_user(:'vol1');
select public.create_sponsorship(:'y', :'sp1', 9000, null, :'tev', null) as s1 \gset
select t.throws(format($$select public.record_sponsorship_payment(%L, 3000, %L, date '2026-03-10', 'UTR-P1')$$, :'s1', :'m_bank'), 'proof is required', 'a sponsorship payment cannot be recorded without proof');
select public.record_sponsorship_payment(:'s1', 3000, :'m_bank', date '2026-03-10', 'UTR-P1', null, t.proof(:'k_shot', 'sp1')) as sp_pay \gset
select t.as_owner();
select t.is((select status from public.sponsorship_payments where id = :'sp_pay'), 'verified', 'with proof, the sponsorship payment is recorded and posted');
select t.is((select count(*)::int from public.attachments where sponsorship_payment_id = :'sp_pay'), 1, 'the proof is stored against it');
select t.as_user(:'vol1');
select t.throws(format($$select public.remove_proof(id, 'oops') from public.attachments where sponsorship_payment_id = %L$$, :'sp_pay'), 'never removed', 'proof of a recorded sponsorship payment cannot be removed');

-- a kind can be switched off by the organisation
select t.as_owner();
update public.settings set value = 'false' where key = 'proof.required.sponsorship';
select t.as_user(:'vol1');
select t.lives(format($$select public.record_sponsorship_payment(%L, 1000, %L, date '2026-03-11', 'UTR-P2')$$, :'s1', :'m_bank'), 'switched off in settings, no proof is demanded');
select t.as_owner();
update public.settings set value = 'true' where key = 'proof.required.sponsorship';

-- ---------------------------------------------------------------- expenses
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'Needs a bill', 3000, null, date '2026-03-01') as e1 \gset
select public.submit_expense(:'y', :'c_idol', :'v1', 'Small, auto approved', 1500, null, date '2026-03-01') as e2 \gset
select t.as_user(:'adm');
select t.throws(format($$select public.approve_expense(%L)$$, :'e1'), 'proof is required', 'an expense cannot be approved without its bill');
select t.as_user(:'vol1');
select public.attach_proof(:'k_bill', 'x/e1.webp', 'e1.webp', 'image/webp', 1000, repeat('c', 64), null, :'e1') is not null;
select t.as_user(:'adm');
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
update public.settings set value = '2' where key = 'reminder.interval_hours';
select set_config('request.jwt.claims', '', true);
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'Waiting for approval', 4000, null, date '2026-03-03') as e3 \gset
select public.attach_proof(:'k_bill', 'x/e3.webp', 'e3.webp', 'image/webp', 1000, repeat('e', 64), null, :'e3') is not null;
select t.is((select count(*)::int from public.my_pending_work() where kind = 'expense'), 0, 'the person who submitted it is not asked to approve it');
select t.as_user(:'adm2');
select t.is((select count(*)::int from public.my_pending_work() where kind = 'expense'), 1, 'an approver sees the expense waiting');
select t.is((select count(*)::int from public.my_pending_work() where kind <> 'expense'), 0, 'receipts never wait, so only expenses are ever pending');
select t.as_owner();
select set_config('request.jwt.claims', '', true);

select t.ok(app.send_approval_reminders() >= 2, 'the reminder run notifies the people who have something waiting');
select t.is(app.send_approval_reminders(), 0, 'running again straight away sends nothing (the interval has not passed)');
select t.as_user(:'adm2');
select t.is((select (counts ->> 'expenses')::int from public.notifications where kind = 'approval_reminder' and dismissed_at is null), 1, 'the reminder says how many expenses wait');
select t.is((select count(*)::int from public.notifications where user_id <> :'adm2'), 0, 'nobody reads anyone else''s reminders');
select t.as_user(:'vol1');
select t.is((select count(*)::int from public.notifications where counts ->> 'expenses' <> '0'), 0, 'the submitter has no expense reminder');
select t.as_owner();
select set_config('request.jwt.claims', '', true);

update public.notifications set created_at = created_at - interval '3 hours';
select t.ok(app.send_approval_reminders() >= 2, 'after the interval the reminder is sent again');
select t.is((select count(*)::int from public.notifications where user_id = :'adm2' and kind = 'approval_reminder' and dismissed_at is null), 1, 'the old unread reminder is replaced, not piled up');

update public.settings set value = '4' where key = 'reminder.interval_hours';
update public.notifications set created_at = created_at - interval '3 hours';
select t.is(app.send_approval_reminders(), 0, 'the interval is a setting (4 hours: 3 hours is too soon)');
update public.settings set value = 'false' where key = 'reminder.enabled';
update public.notifications set created_at = created_at - interval '5 hours';
select t.is(app.send_approval_reminders(), 0, 'reminders can be switched off');
update public.settings set value = 'true' where key = 'reminder.enabled';
select t.as_user(:'adm2');
select t.ok(public.mark_notifications_read() >= 1, 'a person can mark their reminders read');
select t.is((select count(*)::int from public.notifications where read_at is null), 0, 'and none are left unread');
select t.as_owner();
select set_config('request.jwt.claims', '', true);

-- everything handled: nothing left to remind about
select t.as_user(:'adm'); select public.approve_expense(:'e3');
select t.as_owner();
select set_config('request.jwt.claims', '', true);
update public.notifications set created_at = created_at - interval '9 hours';
select t.is(app.send_approval_reminders(), 0, 'an empty queue sends nothing');

-- ---------------------------------------------------------------- carry-forward
select t.as_user(:'tre');
select public.create_fund('Carried fund', 'unrestricted') as f1 \gset
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_chitra', 5000, :'m_bank', date '2026-04-01', 'UTR-F1', 5000, null, null, t.proof(:'k_shot', 'p3')) as p3 \gset
select t.as_owner(); select t.settle();
select t.as_user(:'tre'); select public.designate_payment_fund('donation_payment', :'p3', :'f1');
select t.as_owner();
select t.settle();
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
select public.record_donation(:'y', :'d_asha', 2500, :'m_bank', date '2026-05-01', 'UTR-L1', 2500, null, null, t.proof(:'k_shot', 'p4')) as p4 \gset
select t.as_owner();
select t.settle();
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
