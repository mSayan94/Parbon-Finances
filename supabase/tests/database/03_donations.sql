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
select t.is((select status from public.donation_payments where id = :'p1'), 'pending_verification', 'a new donation waits for verification');
select t.is((select doc_no from public.donation_payments where id = :'p1'), 'DON-2026-0001', 'first document number');
select t.is((select committed_amount from public.pledges where donor_id = :'d_asha'), 1000.00, 'pledge created with the committed amount');
select t.is((select count(*)::int from public.ledger_entries where source_id = :'p1'), 0, 'nothing reaches the ledger before verification');

-- Maker cannot verify; proof is required; then a checker can.
select t.as_user(:'com1');
select t.throws(format($$select public.verify_donation(%L)$$, :'p1'), 'receipt or screenshot', 'UPI payment cannot be verified without proof');
select t.as_owner();
select t.as_user(:'vol1');
select public.attach_proof(:'k_shot', 'p/' || :'p1' || '/a.webp', 'a.webp', 'image/webp', 90000, repeat('a', 64), :'p1') as att1 \gset
select t.as_owner();
select t.as_user(:'vol1');
select t.throws(format($$select public.verify_donation(%L)$$, :'p1'), 'permission denied', 'a volunteer cannot verify');
select t.as_owner();
select t.as_user(:'com1');
select public.verify_donation(:'p1');
select t.as_owner();
select t.is((select status from public.donation_payments where id = :'p1'), 'verified', 'verified');
select t.is((select account_id from public.donation_payments where id = :'p1'), :'a_bank'::uuid, 'the payment mode decides the account (UPI -> bank)');
select t.is((select amount from public.ledger_entries where source_id = :'p1' and direction = 'in'), 500.00, 'verification posts the amount into the ledger');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 100500.00, 'bank balance = opening + verified donation');

-- Maker-checker: the person who recorded it cannot verify it.
select t.as_user(:'com1');
select public.record_donation(:'y', :'d_bimal', 300, :'m_cash', date '2026-03-02') as p2 \gset
select t.throws(format($$select public.verify_donation(%L)$$, :'p2'), 'maker-checker', 'you cannot verify your own entry');
select t.throws(format($$select public.reject_donation(%L, 'no')$$, :'p2'), 'maker-checker', 'you cannot reject your own entry');
select t.as_owner();
select t.as_user(:'com2');
select public.verify_donation(:'p2');
select t.as_owner();
select t.is((select account_id from public.donation_payments where id = :'p2'), :'a_cash'::uuid, 'cash lands in the cash box without needing proof');
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 300.00, 'cash in hand');

-- Reject needs a reason and leaves no ledger trace.
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_chitra', 50, :'m_cash', date '2026-03-03') as p3 \gset
select t.as_owner();
select t.as_user(:'com1');
select t.throws(format($$select public.reject_donation(%L, '')$$, :'p3'), 'reason', 'rejecting needs a reason');
select public.reject_donation(:'p3', 'amount mismatch');
select t.as_owner();
select t.is((select status from public.donation_payments where id = :'p3'), 'rejected', 'rejected');
select t.is((select count(*)::int from public.ledger_entries where source_id = :'p3'), 0, 'a rejected payment never reaches the ledger');
select t.as_user(:'com2');
select t.throws(format($$select public.verify_donation(%L)$$, :'p3'), 'only a pending', 'a rejected payment cannot be verified afterwards');
select t.as_owner();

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
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 0.00, 'cash in hand is back to zero');
select t.ok(exists (select 1 from public.ledger_entries where source_id = :'p2' and reverses_entry_id is not null), 'the reversal points at the entry it reverses');

-- Immutability, even for the owner.
select t.throws(format($$update public.donation_payments set amount = 999 where id = %L$$, :'p1'), 'cannot be edited', 'a recorded amount cannot be edited');
select t.throws(format($$update public.donation_payments set status = 'pending_verification' where id = %L$$, :'p1'), 'invalid donation status', 'a verified payment cannot go back to pending');
select t.throws(format($$update public.donation_payments set status = 'verified' where id = %L$$, :'p3'), 'invalid donation status', 'a rejected payment cannot be reopened');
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
select t.is((select committed_amount from public.pledges where donor_id = :'d_asha'), 1000.00, 'a lower committed amount does not reduce the pledge');
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 100, :'m_cash', date '2026-03-05', null, 1500) as p5 \gset
select t.as_owner();
select t.is((select committed_amount from public.pledges where donor_id = :'d_asha'), 1500.00, 'a higher committed amount raises it');
select t.is((select doc_no from public.donation_payments where id = :'p5'), 'DON-2026-0005', 'document numbers run on without gaps');

-- Pledge status is derived, with an explicit overpaid state.
select t.as_user(:'com2');
select public.verify_donation(:'p4'); select public.verify_donation(:'p5');
select t.as_owner();
select t.is((select status from public.v_pledge_status where donor_id = :'d_asha'), 'partial', '700 of 1500 received = partial');
select t.is((select status from public.v_pledge_status ps join public.donors d on d.id = ps.donor_id where d.id = :'d_bimal'), 'pending', 'a pledge with nothing verified is pending');
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 900, :'m_cash', date '2026-03-06') as p6 \gset
select t.as_owner();
select t.as_user(:'com2');
select public.verify_donation(:'p6');
select t.as_owner();
select t.is((select status from public.v_pledge_status where donor_id = :'d_asha'), 'overpaid', 'received above committed is flagged overpaid');
select t.ok(exists (select 1 from public.v_flags where flag = 'overpaid'), 'overpayment appears in the flags view');
rollback;
