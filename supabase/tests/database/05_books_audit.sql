\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set vol2 '00000000-0000-0000-0000-000000000012'
\set com1 '00000000-0000-0000-0000-000000000021'
\set com2 '00000000-0000-0000-0000-000000000022'
\set tre  '00000000-0000-0000-0000-000000000031'
\set aud  '00000000-0000-0000-0000-000000000041'
\set adm  '00000000-0000-0000-0000-000000000051'

-- Some activity.
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 700, :'m_upi', date '2026-03-01', 'U1', 700) as p1 \gset
select public.attach_proof(:'k_shot', 'x/1.webp', 'x.webp', 'image/webp', 1000, repeat('c', 64), :'p1') is not null;
select public.record_donation(:'y', :'d_bimal', 300, :'m_cash', date '2026-03-02', null, 300) as p2 \gset
select public.submit_expense(:'y', :'c_idol', :'v1', 'Big', 5000, null, date '2026-03-03') as e1 \gset
select t.as_owner();
select t.as_user(:'com1'); select public.verify_donation(:'p1'); select public.verify_donation(:'p2'); select public.approve_expense(:'e1'); select t.as_owner();
select t.as_user(:'tre'); select public.pay_expense(:'e1', 4000, :'m_upi', :'st_adv', :'f_bank', date '2026-03-04', null, 'U9', 'no bill yet') is not null; select t.as_owner();

-- The ledger and the summary agree, and every integrity check passes.
select t.is((select closing from public.v_fund_summary where year_id = :'y'), 97000.00, 'fund closing = opening + collected - spent');
select t.is((select ledger_balance from public.v_fund_summary where year_id = :'y'), 97000.00, 'ledger balance equals the fund summary');
select t.is((select count(*)::int from public.v_integrity_results where not ok), 0, 'every integrity check passes');
select t.is((select sum(balance) from public.v_account_balances where type <> 'pass_through'), 97000.00, 'account balances add up to the fund balance');
select t.is((select collected from public.v_fund_summary where year_id = :'y'), 1000.00, 'collected = verified donations');
select t.is((select pending from public.v_fund_summary where year_id = :'y'), 0.00, 'pending = committed - collected');

-- Visibility (RLS).
select t.as_user(:'vol1');
select t.is((select count(*)::int from public.donation_payments), 2, 'a volunteer sees their own payments');
select t.is((select count(*)::int from public.ledger_entries), 0, 'a volunteer cannot read the ledger');
select t.ok((public.dashboard_totals(:'y') -> 'fund' ->> 'collected')::numeric = 1000, 'but can read dashboard totals');
select t.as_owner();
select t.as_user(:'vol2');
select t.is((select count(*)::int from public.donation_payments), 0, 'another volunteer sees none of them');
select t.is((select count(*)::int from public.expenses), 0, 'nor the expenses');
select t.is((select count(*)::int from public.pledges), 0, 'nor the pledges');
select t.is((select count(*)::int from public.attachments), 0, 'nor the attachments');
select t.as_owner();
select t.as_user(:'aud');
select t.is((select count(*)::int from public.donation_payments), 2, 'the auditor sees everything');
select t.ok((select count(*) from public.audit_log) > 0, 'and the audit log');
select t.throws(format($$select public.record_donation(%L,%L,5,%L,date '2026-03-01')$$, :'y', :'d_asha', :'m_cash'), 'permission denied', 'but cannot write');
select t.as_owner();
select t.as_user(:'vol1');
select t.is((select count(*)::int from public.audit_log), 0, 'a volunteer cannot read the audit log');
select t.throws($$select * from public.verify_audit_chain()$$, 'permission denied', 'nor verify it');
select t.as_owner();

-- Audit log: complete, labelled, chained.
select t.ok(exists (select 1 from public.audit_log where action = 'verify_donation' and record_id = :'p1' and actor_user_id = :'com1'), 'verification is logged with who did it');
select t.ok(exists (select 1 from public.audit_log where action = 'record_donation' and table_name = 'donation_payments' and new_data ->> 'amount' = '700.00'), 'recording is logged with the new values');
select t.ok(exists (select 1 from public.audit_log where table_name = 'donation_payments' and changed_fields @> array['status']), 'status changes list the changed fields');
select t.as_user(:'adm');
update public.settings set value = '"Renamed"' where key = 'org.name';
select t.as_owner();
select t.ok(exists (select 1 from public.audit_log where table_name = 'settings' and record_id = 'org.name' and old_data ->> 'value' = 'Parbon Sanskritik Samity' and new_data ->> 'value' = 'Renamed'), 'settings changes are audited with old and new values');
select t.as_user(:'tre');
select ok, rows_checked > 0 as has_rows from public.verify_audit_chain() \gset
select t.ok(:'ok'::boolean and :'has_rows'::boolean, 'the audit chain verifies');
select public.log_event('export.donations', '{"rows": 3}');
select t.throws($$select public.log_event('Bad Type!', '{}')$$, 'invalid event type', 'event types are validated');
select t.as_owner();
select t.ok(exists (select 1 from public.audit_log where action = 'event:export.donations'), 'client events land in the same log');
select t.throws($$update public.audit_log set reason = 'x'$$, 'append-only', 'audit rows cannot be updated, even by the owner');
select t.throws($$delete from public.audit_log$$, 'append-only', 'audit rows cannot be deleted');
select t.throws($$truncate public.audit_log$$, 'append-only', 'the audit log cannot be truncated');

-- Tampering is detected.
alter table public.audit_log disable trigger audit_log_no_update;
update public.audit_log set new_data = '{"amount": "1.00"}' where id = (select min(id) + 5 from public.audit_log);
alter table public.audit_log enable trigger audit_log_no_update;
select t.as_user(:'aud');
select ok, first_bad_id is not null as located from public.verify_audit_chain() \gset
select t.ok(not :'ok'::boolean and :'located'::boolean, 'a tampered audit row is detected and located');
select t.as_owner();

-- Gapless numbers: a failed attempt does not burn a number.
do $$
begin
  perform t.as_user('00000000-0000-0000-0000-000000000011');
  begin
    perform public.record_donation((select id from public.puja_years where label = '2026'),
            (select id from public.donors where full_name = 'Chitra Das'), 10,
            (select id from public.payment_modes where name = 'Cash'), date '2026-03-05');
    raise exception 'force rollback';
  exception when others then null;
  end;
  perform t.as_owner();
end $$;
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_chitra', 10, :'m_cash', date '2026-03-05', null, 10) as p3 \gset
select t.as_owner();
select t.is((select doc_no from public.donation_payments where id = :'p3'), 'DON-2026-0003', 'a rolled-back attempt left no gap in the numbers');

-- Closed years reject writes; reopening needs admin and a reason.
select t.as_user(:'tre');
select t.throws(format($$select public.close_year(%L)$$, :'y'), 'await verification', 'a year with pending items cannot be closed');
select t.as_owner();
select t.as_user(:'com1'); select public.verify_donation(:'p3'); select t.as_owner();
select t.as_user(:'tre'); select public.close_year(:'y', 'season over'); select t.as_owner();
select t.is((select status from public.puja_years where id = :'y'), 'closed', 'year closed');
select t.as_user(:'vol1');
select t.throws(format($$select public.record_donation(%L,%L,10,%L,date '2026-03-06')$$, :'y', :'d_asha', :'m_cash'), 'closed', 'recording in a closed year is refused');
select t.as_owner();
select t.throws(format($$insert into public.ledger_entries (year_id, account_id, entry_date, direction, amount, source_type) values (%L,%L,date '2026-03-01','in',1,'opening')$$, :'y', :'a_bank'), 'closed', 'the database refuses ledger writes in a closed year');
select t.throws(format($$update public.donation_payments set status = 'void' where id = %L$$, :'p1'), 'closed', 'and any change to a closed year''s payments');
select t.as_user(:'tre');
select t.throws(format($$select public.reopen_year(%L, 'x')$$, :'y'), 'permission denied', 'the treasurer cannot reopen a year');
select t.as_owner();
select t.as_user(:'adm');
select t.throws(format($$select public.reopen_year(%L, '')$$, :'y'), 'reason', 'reopening needs a reason');
select public.reopen_year(:'y', 'correction found');
select t.as_owner();
select t.is((select status from public.puja_years where id = :'y'), 'open', 'reopened by an admin');
select t.ok(exists (select 1 from public.audit_log where action = 'reopen_year' and reason = 'correction found'), 'and the reopening is audited with its reason');

-- Lookups: deactivate, never delete; history keeps pointing at the old value.
select t.as_user(:'adm');
update public.payment_modes set is_active = false where id = :'m_cash';
select t.throws($$delete from public.payment_modes$$, 'permission denied', 'a lookup value cannot be deleted');
select t.as_owner();
select t.is((select pm.name from public.donation_payments dp join public.payment_modes pm on pm.id = dp.mode_id where dp.id = :'p2'), 'Cash', 'a deactivated mode still names its old payments');
select t.as_user(:'vol1');
select t.throws(format($$select public.record_donation(%L,%L,10,%L,date '2026-03-06')$$, :'y', :'d_asha', :'m_cash'), 'inactive payment mode', 'but cannot be chosen for new ones');
select t.as_owner();
select t.as_user(:'com1');
with u as (update public.payment_modes set is_active = true returning 1) select t.is((select count(*)::int from u), 0, 'committee cannot edit lookups (row-level security hides every row from the update)');
select t.as_owner();
rollback;
