-- Duplicate detection and missing receipts.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set tre  '00000000-0000-0000-0000-000000000031'
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'lights', 2500, 'INV-77', date '2026-03-02') as e1 \gset
select t.is((select count(*)::int from public.find_duplicate_expenses(:'v1', 2500, date '2026-03-09', 'INV-77')), 1, 'the same invoice number is flagged before submitting');
select t.is((select count(*)::int from public.find_duplicate_expenses(:'v1', 2500, date '2026-03-02', null)), 1, 'the same vendor, amount and date is flagged');
select t.is((select count(*)::int from public.find_duplicate_expenses(:'v1', 2600, date '2026-03-09', 'INV-78')), 0, 'a different bill is not flagged');
select public.submit_expense(:'y', :'c_idol', :'v1', 'lights again', 2500, 'INV-77', date '2026-03-03') as e2 \gset
select t.as_owner();
select t.is((select reason from public.v_duplicate_expenses where expense_id = :'e2'), 'same invoice number', 'the second bill is reported as a duplicate');
select t.as_user(:'tre');
select t.is((select count(*)::int from public.v_missing_receipts), 0, 'unpaid expenses are not "missing a receipt"');
select public.cancel_expense(:'e2', 'duplicate');
select t.as_owner();
select t.is((select count(*)::int from public.v_duplicate_expenses where expense_id = :'e2'), 0, 'a cancelled duplicate stops being reported');
rollback;
