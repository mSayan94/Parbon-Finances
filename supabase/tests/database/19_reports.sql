-- Reports: cash flow, event-wise, payables, restricted funds, year on year.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set adm  '00000000-0000-0000-0000-000000000051'
\set vol2 '00000000-0000-0000-0000-000000000012'
\set tre  '00000000-0000-0000-0000-000000000031'

select t.as_user(:'tre');
insert into public.events (year_id, name) values (:'y', 'Main festival');
select id as ev from public.events \gset
select public.create_fund('Idol appeal', 'restricted', :'ev') as f1 \gset
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 1000, :'m_cash', date '2026-03-01') as p1 \gset
select public.record_donation(:'y', :'d_bimal', 500, :'m_bank', date '2026-04-02', 'UTR2') as p2 \gset
select public.submit_expense(:'y', :'c_idol', :'v1', 'Idol', 3000, null, date '2026-03-03') as x1 \gset
select public.submit_expense(:'y', :'c_idol', :'v1', 'Lights', 2500, null, date '2026-03-04') as x2 \gset
select t.as_owner(); select t.settle();
select t.as_user(:'tre');
select public.designate_payment_fund('donation_payment', :'p1', :'f1');
select public.classify_expense(:'x1', true, null, :'ev');
select t.as_user(:'adm'); select public.approve_expense(:'x1');
select t.as_user(:'tre');
select public.pay_expense(:'x1', 1000, :'m_cash', :'st_adv', :'f_bank', date '2026-03-10', null, null, 'bill to follow');
select t.as_owner();
select t.settle();

-- cash flow
select t.is((select received from public.cash_flow(:'y') where month = date '2026-03-01'), 1000.00, 'March: what came in');
select t.is((select paid from public.cash_flow(:'y') where month = date '2026-03-01'), 1000.00, 'March: what went out');
select t.is((select closing from public.cash_flow(:'y') where month = date '2026-04-01'), 100500.00, 'April closes with opening + all in - all out');

-- event-wise
select t.is((select spent from public.v_event_summary where event_id = :'ev'), 1000.00, 'event spend is what was paid');
select t.is((select committed from public.v_event_summary where event_id = :'ev'), 2000.00, 'and what is approved but not yet paid');

-- payables
select t.is((select due from public.v_payables where expense_id = :'x1'), 2000.00, 'an approved, part-paid expense is payable for the rest');
select t.is((select count(*)::int from public.v_payables where expense_id = :'x2'), 0, 'an unapproved one is not payable yet');

-- restricted funds
select t.is((select received from public.v_restricted_funds where fund_id = :'f1'), 1000.00, 'a restricted fund shows what it received');

-- year on year
select t.is((select income from public.year_on_year() where year_id = :'y'), 1500.00, 'income for the year');
select t.is((select expenses from public.year_on_year() where year_id = :'y'), 1000.00, 'spending for the year');
select t.is((select surplus from public.year_on_year() where year_id = :'y'), 500.00, 'surplus');

-- a volunteer reads none of it
select t.as_user(:'vol2');
select t.is((select count(*)::int from public.v_payables), 0, 'a volunteer cannot read other people''s payables');
select t.as_owner();
rollback;
