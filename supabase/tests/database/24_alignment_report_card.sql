-- Report-card corrections: cash is collected at once, one active event, closing cancels uncollected
-- commitments, Cash cannot be overdrawn, sponsorship counts in the fund summary, summary for everyone.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set tre  '00000000-0000-0000-0000-000000000031'
\set adm  '00000000-0000-0000-0000-000000000051'

-- Cash donations: three donors, one volunteer, all collected immediately; non-cash still waits.
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha',   100, :'m_cash', date '2026-03-10') as c1 \gset
select public.record_donation(:'y', :'d_bimal',  200, :'m_cash', date '2026-03-10') as c2 \gset
select public.record_donation(:'y', :'d_chitra', 300, :'m_cash', date '2026-03-10') as c3 \gset
select public.record_donation(:'y', :'d_asha',    50, :'m_upi',  date '2026-03-10', 'UTR-X') as u1 \gset
select t.as_owner();
select t.is((select count(*)::int from public.donation_payments where id in (:'c1', :'c2', :'c3') and status = 'verified'), 3, 'three cash donations are collected at once');
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 600.00, 'and are in the cash balance');
select t.ok((select thank_you_note from public.donation_payments where id = :'c1') is not null, 'cash donation gets its Thank You note');
select t.is((select status from public.donation_payments where id = :'u1'), 'pending_verification', 'UPI waits for the Treasurer');
select t.is((select collector_id from public.donation_payments where id = :'c2'), :'vol1'::uuid, 'the collecting volunteer is identifiable');
select t.as_user(:'vol1');
select public.submit_cash_handover(:'y', array[:'c1'::uuid, :'c2'::uuid, :'c3'::uuid], date '2026-03-11') as ho \gset
select t.as_user(:'tre');
select public.reconcile_cash_handover(:'ho');
select t.as_owner();
select t.is((select count(*)::int from public.cash_handover_items where handover_id = :'ho'), 3, 'the handover keeps each donor separate');
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 600.00, 'reconciling leaves the donations and balance unchanged');

-- Cash to Bank: cannot exceed Cash, and is neither income nor spending.
select collected as coll_before, spent as spent_before from public.v_fund_summary where year_id = :'y' \gset
select t.as_user(:'tre');
select t.throws(format($$select public.transfer_funds(%L, %L, 100000, date '2026-03-12')$$, :'a_cash', :'a_bank'), 'holds only', 'a transfer cannot exceed the Cash balance');
select public.transfer_funds(:'a_cash', :'a_bank', 400, date '2026-03-12', 'deposit') is not null;
select t.as_owner();
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 200.00, 'Cash falls by the amount deposited');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 100400.00, 'Bank rises by the same amount');
select t.is((select collected from public.v_fund_summary where year_id = :'y'), :'coll_before'::numeric, 'income is unchanged by a transfer');
select t.is((select spent from public.v_fund_summary where year_id = :'y'), :'spent_before'::numeric, 'and so is spending');

-- One active event at a time.
select t.as_user(:'tre');
select public.save_event_v2(null, :'y', null, 'First event', null, date '2026-10-01', date '2026-10-04') as e1 \gset
select public.save_event_v2(null, :'y', null, 'Second event', null, date '2026-11-01', date '2026-11-04') as e2 \gset
select public.activate_event(:'e1');
select t.throws(format($$select public.activate_event(%L)$$, :'e2'), 'only one event', 'a second event cannot be activated while one is active');
select t.is((select status from public.events where id = :'e2'), 'planned', 'the second event stays planned');

-- Closing cancels uncollected commitments and keeps what was received.
select public.create_commitment(:'y', :'d_asha', 500, null, :'e1') as pl_open \gset
select public.finalise_event(:'e1', 'done');
select t.as_owner();
select t.is((select status from public.pledges where id = :'pl_open'), 'cancelled', 'an uncollected commitment is cancelled on closing');
select t.as_user(:'tre');
select public.activate_event(:'e2');
select t.as_owner();
select t.is((select status from public.events where id = :'e2'), 'active', 'the next event can be activated once the first is closed');

-- Every signed-in person gets the high-level summary; detail stays permission-controlled.
delete from public.role_permissions where role_id = (select id from public.roles where name = 'volunteer') and permission_code = 'totals.read';
select t.as_user(:'vol1');
select t.ok((select public.dashboard_totals(:'y') -> 'fund') is not null, 'a volunteer sees the high-level fund summary');
select t.is(jsonb_array_length(public.dashboard_totals(:'y') -> 'budget'), 0, 'but not the budget detail');
select t.as_owner();
-- Opening a new year carries balances forward; the all-time balance must not count them twice.
select balance as bank_before from public.v_account_balances where account_id = :'a_bank' \gset
select balance as cash_before from public.v_account_balances where account_id = :'a_cash' \gset
select t.as_user(:'adm');
select public.open_new_year('2099', date '2099-01-01', date '2099-12-31') as ny \gset
select t.as_owner();
select t.ok((select count(*) from public.ledger_entries where year_id = :'ny' and source_type = 'opening') >= 1, 'the new year opens with carried balances');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), :'bank_before'::numeric, 'Bank is not doubled by the carry-forward');
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), :'cash_before'::numeric, 'Cash is not doubled by the carry-forward');

rollback;
