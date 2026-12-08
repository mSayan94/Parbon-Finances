\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set com1 '00000000-0000-0000-0000-000000000021'
\set com2 '00000000-0000-0000-0000-000000000022'
\set tre  '00000000-0000-0000-0000-000000000031'

-- A UPI donation needs a transaction reference.
select t.as_user(:'vol1');
select t.throws(format($$select public.record_donation(%L,%L,500,%L,date '2026-03-01')$$, :'y', :'d_asha', :'m_upi'), 'transaction reference', 'UPI needs a transaction reference');
select public.record_donation(:'y', :'d_asha', 500, :'m_upi', date '2026-03-01', 'UTR1', 1000) as p1 \gset
select t.as_owner();
select t.settle();
select t.is((select status from public.donation_payments where id = :'p1'), 'verified', 'a new donation is recorded as received straight away');
select t.is((select doc_no from public.donation_payments where id = :'p1'), 'DON-2026-0001', 'first document number');
select t.is((select committed_amount from public.pledges where donor_id = :'d_asha'), 1000.00, 'pledge created with the committed amount');
select t.is((select account_id from public.donation_payments where id = :'p1'), :'a_bank'::uuid, 'the payment mode decides the account (UPI -> bank)');
select t.is((select amount from public.ledger_entries where source_id = :'p1' and direction = 'in'), 500.00, 'recording posts the amount into the cash book at once');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 100500.00, 'bank balance = opening + donation');
select t.ok(exists (select 1 from pg_proc where proname = 'verify_donations'), 'a treasurer can validate donations one by one or all at once');

-- Cash lands in the cash box.
select t.as_user(:'com1');
select public.record_donation(:'y', :'d_bimal', 300, :'m_cash', date '2026-03-02') as p2 \gset
select t.as_owner();
select t.settle();
select t.is((select account_id from public.donation_payments where id = :'p2'), :'a_cash'::uuid, 'cash lands in the cash box');
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 300.00, 'cash in hand');
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_chitra', 50, :'m_cash', date '2026-03-03') as p3 \gset
select t.as_owner();
select t.settle();

-- Proof comes with the receipt when the mode (or the organisation) demands it.
update public.payment_modes set requires_proof = true where id = :'m_upi';
select t.as_user(:'vol1');
select t.throws(format($$select public.record_donation(%L,%L,40,%L,date '2026-03-03','UTR9')$$, :'y', :'d_asha', :'m_upi'), 'proof is required', 'a UPI payment cannot be recorded without proof');
select public.record_donation(:'y', :'d_asha', 40, :'m_upi', date '2026-03-03', 'UTR9', null, null, null,
  jsonb_build_object('kind_id', :'k_shot', 'storage_path', 'p/utr9.webp', 'file_name', 'utr9.webp', 'mime', 'image/webp', 'size_bytes', 9000, 'sha256', repeat('a', 64))) as p_pf \gset
select t.as_owner();
select t.settle();
select t.is((select count(*)::int from public.attachments where donation_payment_id = :'p_pf'), 1, 'the proof is stored with the receipt, in the same step');
select t.is((select amount from public.ledger_entries where source_id = :'p_pf'), 40.00, 'and the money is in the cash book');
update public.payment_modes set requires_proof = false where id = :'m_upi';

-- Void: treasurer, with a reason; adds an opposite entry, never edits.
select t.as_user(:'com1');
select t.throws(format($$select public.void_donation(%L, 'oops')$$, :'p2'), 'permission denied', 'committee cannot void');
select t.as_owner();
select t.as_user(:'tre');
select t.throws(format($$select public.void_donation(%L, '')$$, :'p2'), 'reason', 'void needs a reason');
select public.void_donation(:'p2', 'entered twice');
select t.as_owner();
select t.is((select status from public.donation_payments where id = :'p2'), 'void', 'voided');
select t.is((select count(*)::int from public.ledger_entries where source_id = :'p2'), 2, 'void adds a reversing entry; the original stays');
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 50.00, 'cash in hand is back to what it was before that donation');
select t.ok(exists (select 1 from public.ledger_entries where source_id = :'p2' and reverses_entry_id is not null), 'the reversal points at the entry it reverses');

-- Immutability, even for the owner.
select t.throws(format($$update public.donation_payments set amount = 999 where id = %L$$, :'p1'), 'cannot be edited', 'a recorded amount cannot be edited');
select t.throws(format($$update public.donation_payments set status = 'pending_verification' where id = %L$$, :'p1'), 'invalid donation status', 'a verified payment cannot go back to pending');
select t.throws(format($$delete from public.donation_payments where id = %L$$, :'p1'), 'never deleted', 'a donation payment cannot be deleted');
select t.throws($$update public.ledger_entries set amount = 1$$, 'append-only', 'the ledger cannot be updated');
select t.throws($$delete from public.ledger_entries$$, 'append-only', 'the ledger cannot be deleted from');

-- Validation.
select t.as_user(:'vol1');
select t.throws(format($$select public.record_donation(%L,%L,0,%L,date '2026-03-01')$$, :'y', :'d_asha', :'m_cash'), 'greater than zero', 'amount must be positive');
select t.throws(format($$select public.record_donation(%L,%L,-5,%L,date '2026-03-01')$$, :'y', :'d_asha', :'m_cash'), 'greater than zero', 'amount cannot be negative');
select t.throws(format($$select public.record_donation(%L,%L,99999999,%L,date '2026-03-01')$$, :'y', :'d_asha', :'m_cash'), 'above the maximum', 'amount has a configurable ceiling');
select t.throws(format($$select public.record_donation(%L,%L,10,%L,null)$$, :'y', :'d_asha', :'m_cash'), 'date is required', 'an undated receipt is impossible');
select t.throws(format($$select public.record_donation(%L,%L,10,%L,date '2020-01-01')$$, :'y', :'d_asha', :'m_cash'), 'outside the year', 'a date outside the year is refused');
select t.throws(format($$select public.record_donation(%L,%L,10,%L,date '2999-01-01')$$, :'y', :'d_asha', :'m_cash'), 'outside the year', 'a far-future date is refused');
select t.throws(format($$select public.record_donation(%L,gen_random_uuid(),10,%L,date '2026-03-01')$$, :'y', :'m_cash'), 'donor', 'an unknown donor is refused');
select t.as_owner();

-- A pledge only goes up.
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 100, :'m_cash', date '2026-03-04', null, 800) as p4 \gset
select t.as_owner();
select t.settle();
select t.is((select committed_amount from public.pledges where donor_id = :'d_asha'), 1000.00, 'a lower committed amount does not reduce the pledge');
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 100, :'m_cash', date '2026-03-05', null, 1500) as p5 \gset
select t.as_owner();
select t.settle();
select t.is((select committed_amount from public.pledges where donor_id = :'d_asha'), 1500.00, 'a higher committed amount raises it');
select t.is((select doc_no from public.donation_payments where id = :'p5'), 'DON-2026-0006', 'document numbers run on without gaps');

-- Pledge status is derived, with an explicit overpaid state.
select t.is((select status from public.v_pledge_status where donor_id = :'d_asha'), 'partial', '740 of 1500 received in parts = partial');
select t.is((select balance_due from public.v_pledge_status where donor_id = :'d_asha'), 760.00, 'what is still to come is the promise less what was paid');
select t.is((select status from public.v_pledge_status where donor_id = :'d_chitra'), 'overpaid', 'a payment with no promise is shown as more than promised');
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 900, :'m_cash', date '2026-03-06') as p6 \gset
select t.as_owner();
select t.settle();
select t.is((select status from public.v_pledge_status where donor_id = :'d_asha'), 'overpaid', 'received above committed is flagged overpaid');
select t.ok(exists (select 1 from public.v_flags where flag = 'overpaid'), 'overpayment appears in the flags view');
rollback;
