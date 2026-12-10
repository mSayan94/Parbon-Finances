-- v2.0: donations are recorded at once but count only once validated; OBO, solicitor, handover, duplicates.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set vol2 '00000000-0000-0000-0000-000000000012'
\set com1 '00000000-0000-0000-0000-000000000021'
\set tre  '00000000-0000-0000-0000-000000000031'
\set adm  '00000000-0000-0000-0000-000000000051'
\set aud  '00000000-0000-0000-0000-000000000041'

-- A volunteer's donation is recorded but does not count yet.
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 500, :'m_upi', date '2026-03-01', 'UTR1', 1000) as p1 \gset
select t.as_owner();
select t.is((select status from public.donation_payments where id = :'p1'), 'pending_verification', 'a volunteer''s donation waits for validation');
select t.is((select count(*)::int from public.ledger_entries where source_id = :'p1'), 0, 'nothing reaches the cash book yet');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 100000.00, 'the bank balance has not moved');
select t.is((select received from public.v_pledge_status where donor_id = :'d_asha'), 0.00, 'the commitment is not reduced yet');
select t.ok((select thank_you_note from public.donation_payments where id = :'p1') is null, 'and no Thank You note exists yet');
select t.ok(exists (select 1 from public.notifications where kind = 'donation_pending'), 'treasurers are told it is waiting');

-- Only someone with the validation permission can validate, and never their own entry.
select t.as_user(:'vol2');
select t.throws(format($$select public.verify_donation(%L)$$, :'p1'), 'permission denied', 'a volunteer cannot validate');
select t.as_user(:'tre');
select public.verify_donation(:'p1');
select t.as_owner();
select t.is((select status from public.donation_payments where id = :'p1'), 'verified', 'the treasurer validates it');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 100500.00, 'now the bank balance includes it');
select t.is((select received from public.v_pledge_status where donor_id = :'d_asha'), 500.00, 'and the commitment falls');
select t.ok((select thank_you_note from public.donation_payments where id = :'p1') like '%Asha Roy%', 'the Thank You note is written on validation');

-- The treasurer's own entries are validated on the spot.
select t.as_user(:'tre');
select public.record_donation(:'y', :'d_bimal', 200, :'m_cash', date '2026-03-02') as p2 \gset
select t.as_owner();
select t.is((select status from public.donation_payments where id = :'p2'), 'verified', 'a treasurer''s own entry counts at once');
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 200.00, 'cash balance includes it');

-- Bulk validation: everything pending except the caller's own.
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 100, :'m_upi', date '2026-03-03', 'UTR3') as p3 \gset
select public.record_donation(:'y', :'d_bimal', 150, :'m_upi', date '2026-03-03', 'UTR4') as p4 \gset
select t.as_user(:'tre');
select public.verify_donations(:'y') as nverified \gset
select t.as_owner();
select t.is(:'nverified'::int, 2, 'validate all clears both pending donations');
select t.is((select count(*)::int from public.donation_payments where status = 'pending_verification'), 0, 'nothing is left waiting');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 100750.00, 'the bank now includes all three');

-- Rejecting keeps it out of the books, with a reason.
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_chitra', 999, :'m_upi', date '2026-03-04', 'UTR5') as p5 \gset
select t.as_user(:'tre');
select t.throws(format($$select public.reject_donation(%L, '')$$, :'p5'), 'reason', 'rejecting needs a reason');
select public.reject_donation(:'p5', 'could not find it in the bank statement');
select t.as_owner();
select t.is((select status from public.donation_payments where id = :'p5'), 'rejected', 'rejected');
select t.is((select count(*)::int from public.ledger_entries where source_id = :'p5'), 0, 'a rejected donation never reaches the books');

-- On behalf of someone else needs the OBO permission; solicitor is kept apart.
select t.as_user(:'vol1');
select t.throws(format($$select public.record_donation(%L,%L,50,%L,date '2026-03-05',null,null,null,null,null,null,null,null,null,%L)$$, :'y', :'d_asha', :'m_cash', :'vol2'), 'permission denied', 'a volunteer without the OBO role cannot record for someone else');
select t.as_user(:'tre');
select public.record_donation(:'y', :'d_asha', 60, :'m_cash', date '2026-03-05', null, null, null, null, null, null, null, null, null, :'vol2', :'com1') as p6 \gset
select t.as_owner();
select t.is((select created_by from public.donation_payments where id = :'p6'), :'tre'::uuid, 'created by the treasurer');
select t.is((select created_for from public.donation_payments where id = :'p6'), :'vol2'::uuid, 'created for the other person');
select t.is((select solicitor_id from public.donation_payments where id = :'p6'), :'com1'::uuid, 'and solicited by a third person');

-- Duplicate warning (a warning, not a block).
select t.as_user(:'vol1');
select t.ok(exists (select 1 from public.find_duplicate_donations(:'d_asha', 500, date '2026-03-01', :'m_upi')), 'the same donor, amount, date and mode is flagged');
select t.lives(format($$select public.record_donation(%L,%L,500,%L,date '2026-03-01','UTR1B')$$, :'y', :'d_asha', :'m_upi'), 'but a duplicate is still allowed to be recorded');
select t.as_owner();

-- Several commitments for one donor and year.
select t.as_owner();
insert into public.events (year_id, name) values (:'y', 'Test event 20');
select id as tev from public.events where name = 'Test event 20' \gset
select t.as_user(:'vol1');
select public.create_commitment(:'y', :'d_chitra', 3000, null, :'tev', null, 'Bhog') as c1 \gset
select public.create_commitment(:'y', :'d_chitra', 2000, null, :'tev', null, 'Lighting') as c2 \gset
select t.as_owner();
select t.is((select count(*)::int from public.pledges where donor_id = :'d_chitra' and purpose in ('Bhog', 'Lighting')), 2, 'one donor can have two commitments');
select t.is((select status from public.v_pledge_status where pledge_id = :'c1'), 'pending', 'each starts as pending collection');
select t.ok((select days_pending from public.v_pledge_status where pledge_id = :'c1') >= 0, 'with an ageing figure');

-- Cash handover: cash counts as collected when recorded; the volunteer hands it over donor by donor and the treasurer reconciles the total.
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 300, :'m_cash', date '2026-03-06') as h1 \gset
select public.record_donation(:'y', :'d_bimal', 200, :'m_cash', date '2026-03-06') as h2 \gset
select t.as_owner();
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 760.00, 'cash counts as collected the moment it is recorded');
select t.is((select count(*)::int from public.v_unhanded_cash_donations where collector_id = :'vol1'), 2, 'both show as cash still held by the volunteer');
select t.as_user(:'vol1');
select public.submit_cash_handover(:'y', array[:'h1'::uuid, :'h2'::uuid], date '2026-03-07') as ho \gset
select t.as_owner();
select t.is((select total_amount from public.cash_handovers where id = :'ho'), 500.00, 'the handover totals the items');
select t.is((select count(*)::int from public.cash_handover_items where handover_id = :'ho'), 2, 'and keeps each donor''s donation separate');
select t.as_user(:'vol1');
select t.throws(format($$select public.reconcile_cash_handover(%L)$$, :'ho'), 'permission denied', 'the collector cannot reconcile their own handover');
select t.as_user(:'tre');
select public.reconcile_cash_handover(:'ho');
select t.as_owner();
select t.is((select count(*)::int from public.donation_payments where id in (:'h1', :'h2') and status = 'verified'), 2, 'both donations were already collected, and stay untouched');
select t.is((select status from public.cash_handovers where id = :'ho'), 'reconciled', 'the handover is reconciled');
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 760.00, 'reconciling does not change the cash balance');

-- Read-only persona cannot record.
select t.as_user(:'aud');
select t.throws(format($$select public.record_donation(%L,%L,5,%L,date '2026-03-08')$$, :'y', :'d_asha', :'m_cash'), 'permission denied', 'an auditor cannot record donations');
select t.as_owner();
rollback;
