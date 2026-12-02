-- Release 2: funds, restricted money, allocations, planned/unplanned, sponsorships.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set com1 '00000000-0000-0000-0000-000000000021'
\set tre  '00000000-0000-0000-0000-000000000031'
\set aud  '00000000-0000-0000-0000-000000000041'

-- Events and funds
select t.as_user(:'tre');
insert into public.events (year_id, name) values (:'y', 'Main festival'), (:'y', 'Cultural night');
select id as ev1 from public.events where name = 'Main festival' \gset
select id as ev2 from public.events where name = 'Cultural night' \gset
select public.create_fund('Central fund', 'unrestricted') as f_central \gset
select public.create_fund('Idol appeal', 'restricted', :'ev1') as f_idol \gset
select t.throws($$select public.create_fund('Bad restricted', 'restricted')$$, 'check', 'a restricted fund must name its purpose');
select t.as_owner();

-- Allocation: not money, never touches the ledger.
select count(*)::int as ledger_before from public.ledger_entries \gset
select t.as_user(:'tre');
select public.allocate_fund(:'f_central', :'ev1', 600000) as al1 \gset
select public.allocate_fund(:'f_central', :'ev2', 150000);
select t.throws(format($$select public.allocate_fund(%L, %L, 1)$$, :'f_central', :'ev1'), 'reason is required', 'revising an allocation needs a reason');
select public.allocate_fund(:'f_central', :'ev1', 500000, 'trimmed after the quote');
select t.throws(format($$select public.allocate_fund(%L, %L, 10)$$, :'f_idol', :'ev2'), 'restricted', 'a restricted fund cannot be allocated to an unrelated event');
select public.allocate_fund(:'f_idol', :'ev1', 40000);
select t.as_owner();
select t.is((select count(*)::int from public.ledger_entries), :ledger_before, 'allocations create no ledger entries');
select t.is((select count(*)::int from public.fund_allocations where fund_id = :'f_central' and event_id = :'ev1'), 2, 'the revision kept the earlier allocation as history');
select t.is((select amount from public.fund_allocations where fund_id = :'f_central' and event_id = :'ev1' and is_current), 500000.00, 'the current allocation is the revised amount');
select t.throws($$update public.fund_allocations set amount = 1$$, 'only be retired', 'allocation amounts cannot be edited');
select t.throws($$delete from public.fund_allocations$$, 'never deleted', 'allocations are never deleted');
select t.is((select allocated from public.v_fund_utilisation where fund_id = :'f_central'), 650000.00, 'fund utilisation shows what is allocated');

-- Planned / unplanned and restricted money
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'Extra decoration', 8000, 'INV-9', date '2026-03-05') as ex1 \gset
select t.throws(format($$select public.classify_expense(%L, false)$$, :'ex1'), 'reason is required', 'an unplanned expense needs a reason');
select public.classify_expense(:'ex1', false, 'sudden decoration need', :'ev2', null, true);
select t.is((select is_planned from public.expense_classification where expense_id = :'ex1'), false, 'the expense is classified unplanned');
select t.throws(format($$select public.classify_expense(%L, true, null, %L, %L)$$, :'ex1', :'ev2', :'f_idol'), 'cannot be used for this purpose', 'restricted money cannot be used for an unrelated event');
select public.classify_expense(:'ex1', false, 'sudden decoration need', :'ev1', :'f_idol');
select t.is((select fund_id from public.expense_classification where expense_id = :'ex1'), :'f_idol'::uuid, 'restricted money may fund its own event');
select t.as_owner();

-- Sponsorship: Rs 50,000 committed, Rs 25,000 received.
select t.as_user(:'vol1');
insert into public.sponsors (name, contact_name) values ('Acme Sweets', 'A. Owner');
select t.as_owner();
select id as sp1 from public.sponsors \gset
select t.as_user(:'tre');
insert into public.sponsorship_packages (name, default_amount, benefits) values ('Gold', 50000, 'banner, stall');
select t.as_owner();
select id as pk1 from public.sponsorship_packages \gset
select t.as_user(:'vol1');
select public.create_sponsorship(:'y', :'sp1', 50000, :'pk1', :'ev1', 'banner') as s1 \gset
select public.record_sponsorship_payment(:'s1', 25000, :'m_bank', date '2026-03-10', 'UTR-S1') as sp_pay \gset
select t.as_owner();
select t.is((select status from public.sponsorship_payments where id = :'sp_pay'), 'pending_verification', 'a sponsorship payment waits for verification');
select t.is((select received from public.v_sponsorship_status where sponsorship_id = :'s1'), 0.00, 'unverified money is not received');
select t.as_user(:'vol1');
select t.throws(format($$select public.verify_sponsorship_payment(%L)$$, :'sp_pay'), 'permission denied', 'a volunteer cannot verify');
select t.as_owner();
select t.as_user(:'com1');
select public.verify_sponsorship_payment(:'sp_pay');
select t.as_owner();
select t.is((select received from public.v_sponsorship_status where sponsorship_id = :'s1'), 25000.00, 'verified money is received');
select t.is((select outstanding from public.v_sponsorship_status where sponsorship_id = :'s1'), 25000.00, 'the rest is outstanding');
select t.is((select status from public.v_sponsorship_status where sponsorship_id = :'s1'), 'partial', 'the sponsorship is partial');
select t.is((select amount from public.ledger_entries where source_id = :'sp_pay' and direction = 'in'), 25000.00, 'verification posts to the ledger');
select t.throws($$update public.sponsorship_payments set amount = 1$$, 'cannot be edited', 'a recorded payment cannot be edited');
-- maker-checker
select t.as_user(:'tre');
select public.record_sponsorship_payment(:'s1', 100, :'m_cash', date '2026-03-11') as sp_pay2 \gset
select t.throws(format($$select public.verify_sponsorship_payment(%L)$$, :'sp_pay2'), 'maker-checker', 'you cannot verify your own sponsorship payment');
select t.as_owner();
-- designation only before verification
select t.as_user(:'tre');
select t.throws(format($$select public.designate_payment_fund('sponsorship_payment', %L, %L)$$, :'sp_pay', :'f_central'), 'before verification', 'a verified receipt can no longer change fund');
select public.designate_payment_fund('sponsorship_payment', :'sp_pay2', :'f_central');
select t.as_owner();
-- void reverses the ledger
select t.as_user(:'tre');
select public.void_sponsorship_payment(:'sp_pay', 'bounced');
select t.as_owner();
select t.is((select coalesce(sum(case direction when 'in' then amount else -amount end), 0) from public.ledger_entries where source_id = :'sp_pay'), 0.00, 'voiding nets the ledger to zero');
select t.is((select received from public.v_sponsorship_status where sponsorship_id = :'s1'), 0.00, 'a void payment is no longer received');
-- auditor sees but cannot write
select t.as_user(:'aud');
select t.ok((select count(*) from public.sponsorships) = 1, 'an auditor can read sponsorships');
select t.throws(format($$select public.create_sponsorship(%L, %L, 1)$$, :'y', :'sp1'), 'permission denied', 'an auditor cannot create sponsorships');
select t.as_owner();
rollback;
