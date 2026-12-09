-- Event closing report, saved summary, carry-forward to the next event, the ten reports, one Bank and one Cash.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set tre  '00000000-0000-0000-0000-000000000031'
\set aud  '00000000-0000-0000-0000-000000000041'

select t.as_user(:'tre');
select public.save_event_v2(null, :'y', null, 'Closing A', null, date '2026-10-01', date '2026-10-04') as e1 \gset
select public.save_event_v2(null, :'y', null, 'Closing B', null, date '2026-11-01', date '2026-11-04') as e2 \gset
select public.activate_event(:'e1');
select public.record_donation(:'y', :'d_asha', 1000, :'m_cash', date '2026-10-02', null, null, null, null, null, null, :'e1') is not null;
select public.create_commitment(:'y', :'d_bimal', 400, null, :'e1', null, 'for lights', true, 'lights only') as plr \gset
select public.record_donation(:'y', :'d_bimal', 400, :'m_cash', date '2026-10-02', null, null, null, null, null, :'plr', :'e1') is not null;
select public.record_d2v_expense(:'y', :'c_banq', :'v1', 'Pandal advance', 300, 300, :'m_bank', date '2026-10-03', null, null, 'UTR-C1', :'e1', null, false, null, null, null, null, 'vendor sent no bill') is not null;

-- The report before closing.
select (public.event_closing_report(:'e1') ->> 'donations_received')::numeric as don \gset
select (public.event_closing_report(:'e1') ->> 'restricted_funds')::numeric as restr \gset
select (public.event_closing_report(:'e1') ->> 'eligible_carry_forward')::numeric as elig \gset
select t.is(:'don'::numeric, 1400.00, 'the report counts donations received for the event');
select t.is(:'restr'::numeric, 400.00, 'money given for a stated purpose stays restricted');
select (public.event_closing_report(:'e1') ->> 'expenditure')::numeric as spent \gset
select t.is(:'spent'::numeric, 300.00, 'expenditure is what was paid for the event');
select t.is((public.event_closing_report(:'e1') ->> 'unutilised_funds')::numeric, 1100.00, 'unutilised funds are income less expenditure');
select t.is(:'elig'::numeric, 700.00, 'only unrestricted unutilised funds are eligible to carry forward');
select t.ok(public.event_closing_report(:'e1') ? 'opening_bank' and public.event_closing_report(:'e1') ? 'closing_cash' and public.event_closing_report(:'e1') ? 'activities', 'it also carries balances and activity budgets');
select t.as_user(:'aud');
select t.ok(public.event_closing_report(:'e1') is not null, 'an auditor can read it');
select t.as_user(:'vol1');
select t.throws(format($$select public.event_closing_report(%L)$$, :'e1'), 'permission denied', 'a volunteer cannot');

-- Closing saves the summary and it can no longer change.
select t.as_user(:'tre');
select public.finalise_event(:'e1', 'done');
select t.as_owner();
select t.is((select general_carry from public.event_closing_summaries where event_id = :'e1'), 700.00, 'the closing summary is saved with the eligible carry-forward');
select t.is((select restricted_amount from public.event_closing_summaries where event_id = :'e1'), 400.00, 'and the restricted amount');
select t.throws(format($$update public.event_closing_summaries set general_carry = 0 where event_id = %L$$, :'e1'), 'cannot be changed', 'a finalised summary is immutable');
select t.throws(format($$delete from public.event_closing_summaries where event_id = %L$$, :'e1'), '', 'and is never deleted');

-- Activating the next event receives the carry-forward; its activity budgets start fresh.
select t.as_user(:'tre');
select public.activate_event(:'e2');
select t.as_owner();
select t.is((select carried_to_event_id from public.event_closing_summaries where event_id = :'e1'), :'e2'::uuid, 'the next event receives the carry-forward');
select t.is((select count(*)::int from public.event_activity_budgets where event_id = :'e2'), 0, 'previous activity budgets do not carry over');
select t.as_user(:'tre');
select t.is((public.event_closing_report(:'e2') ->> 'previous_carry_forward')::numeric, 700.00, 'its report shows the opening general funds');

-- The ten reports.
select t.ok((select count(*) from public.report_data('donations', :'y')) >= 2, 'donation collection report lists the donations');
select t.ok((select count(*) from public.report_data('donors', :'y')) >= 1, 'donor-wise contribution report');
select t.is((select count(*)::int from public.report_data('bank_cash', :'y')), 2, 'bank and cash report shows one Bank and one Cash');
select t.ok((select count(*) from public.report_data('outstanding', :'y')) >= 0, 'outstanding commitments report runs');
select t.ok((select count(*) from public.report_data('expenses', :'y')) >= 1, 'expense report lists the payment');
select t.ok((select count(*) from public.report_data('sponsorships', :'y')) >= 0, 'sponsorship report runs');
select t.ok((select count(*) from public.report_data('activity_budget', :'y')) >= 0, 'activity budget vs actual runs');
select t.ok((select count(*) from public.report_data('reimbursements', :'y')) >= 0, 'reimbursement and pending payment report runs');
select t.throws(format($$select * from public.report_data('nope', %L)$$, :'y'), 'unknown report', 'an unknown report is refused');
select t.as_user(:'vol1');
select t.throws(format($$select * from public.report_data('donations', %L)$$, :'y'), 'permission denied', 'a volunteer cannot run reports');
select t.as_owner();
rollback;
