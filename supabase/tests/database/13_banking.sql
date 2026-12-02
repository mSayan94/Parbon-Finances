-- Release 3: transfers, advances, bank reconciliation.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set com1 '00000000-0000-0000-0000-000000000021'
\set tre  '00000000-0000-0000-0000-000000000031'
\set adm  '00000000-0000-0000-0000-000000000051'

-- Transfer 20,000 bank -> cash: balances move, income and expenditure do not.
select t.as_owner();
select coalesce(sum(case when type = 'income' then amount else 0 end), 0) as inc0, coalesce(sum(case when type = 'expense' then amount else 0 end), 0) as exp0 from public.income_expenditure(:'y') \gset
select t.as_user(:'tre');
select public.transfer_funds(:'a_bank', :'a_cash', 20000, date '2026-03-02', 'cash for expenses') as tr1 \gset
select t.throws(format($$select public.transfer_funds(%L, %L, 1, date '2026-03-02')$$, :'a_bank', :'a_bank'), 'two different accounts', 'a transfer needs two accounts');
select t.as_owner();
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 80000.00, 'bank went down');
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 20000.00, 'cash went up');
select t.is((select coalesce(sum(case when type = 'income' then amount else 0 end), 0) from public.income_expenditure(:'y')), :inc0::numeric, 'a transfer is not income');
select t.is((select coalesce(sum(case when type = 'expense' then amount else 0 end), 0) from public.income_expenditure(:'y')), :exp0::numeric, 'a transfer is not an expense');
select t.is((select count(*)::int from public.v_books_integrity where not ok), 0, 'the books agree after a transfer');
select t.as_user(:'tre'); select public.reverse_transfer(:'tr1', 'wrong accounts'); select t.as_owner();
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 100000.00, 'reversing restores the bank');
select t.throws($$update public.account_transfers set amount = 1$$, 'cannot be edited', 'a transfer cannot be edited');
select t.as_user(:'vol1');
select t.throws(format($$select public.transfer_funds(%L, %L, 1, date '2026-03-02')$$, :'a_bank', :'a_cash'), 'permission denied', 'a volunteer cannot transfer');
select t.as_owner();

-- Advance 10,000 to a volunteer; spent 8,500, returned 1,500.
select t.as_user(:'tre');
select public.transfer_funds(:'a_bank', :'a_cash', 20000, date '2026-03-02') is not null;
select public.issue_advance(:'vol1', 10000, :'a_cash', date '2026-03-03', null, 'buy flowers') as adv \gset
select t.as_owner();
select t.is((select remaining from public.v_advance_status where advance_id = :'adv'), 10000.00, 'the full advance is outstanding');
select t.as_user(:'tre');
select t.throws(format($$select public.settle_advance(%L, date '2026-03-08', 20000, %L)$$, :'adv', :'c_idol'), 'exceeds', 'cannot settle more than is outstanding');
select public.settle_advance(:'adv', date '2026-03-08', 8500, :'c_idol', 1500, :'a_cash', 'bills handed over') is not null;
select t.as_owner();
select t.is((select spent from public.v_advance_status where advance_id = :'adv'), 8500.00, 'spent 8,500');
select t.is((select returned from public.v_advance_status where advance_id = :'adv'), 1500.00, 'returned 1,500');
select t.is((select status from public.v_advance_status where advance_id = :'adv'), 'settled', 'the advance is settled');
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 11500.00, 'cash = 20,000 - 10,000 + 1,500');
select t.is((select sum(amount) from public.income_expenditure(:'y') where type = 'expense'), 8500.00, 'only the amount spent is an expense');
select t.is((select count(*)::int from public.v_books_integrity where not ok), 0, 'the books agree after an advance');
select t.as_user(:'tre');
select t.throws(format($$select public.settle_advance(%L, date '2026-03-09', 1, %L)$$, :'adv', :'c_idol'), 'already settled', 'a settled advance cannot be settled again');
select t.as_owner();
select t.throws($$update public.volunteer_advances set amount = 1$$, 'cannot be edited', 'an advance cannot be edited');

-- Bank reconciliation.
select t.as_user(:'tre');
select public.record_donation(:'y', :'d_asha', 700, :'m_bank', date '2026-03-12', 'UTR-7', 700) as bp \gset
select public.attach_proof(:'k_shot', 'p/' || :'bp' || '/a.webp', 'a.webp', 'image/webp', 90000, repeat('c', 64), :'bp');
select t.as_owner();
select t.as_user(:'com1'); select public.verify_donation(:'bp'); select t.as_owner();
select t.as_user(:'tre');
select public.import_bank_statement(:'a_bank', date '2026-03-01', date '2026-03-31', 100000, 100700,
  json_build_array(json_build_object('date', '2026-03-13', 'description', 'NEFT in', 'reference', 'UTR-7', 'amount', 700))::jsonb, 'march.csv') as st \gset
select t.is((select unmatched from public.v_reconciliation_status where statement_id = :'st'), 1, 'a fresh statement line is unmatched');
select t.throws(format($$select public.finish_reconciliation(%L)$$, :'st'), 'unmatched', 'cannot finish while a line is unmatched');
select t.is((select count(*)::int from public.suggest_matches(:'st')), 1, 'the donation is suggested');
select t.is(public.auto_match(:'st'), 1, 'auto-match pairs the unique candidate');
select public.finish_reconciliation(:'st');
select t.is((select status from public.bank_statements where id = :'st'), 'reconciled', 'the statement is reconciled');
select t.throws(format($$select public.unmatch_line((select id from public.bank_statement_lines where statement_id = %L), 'oops')$$, :'st'), 'already reconciled', 'a reconciled statement is locked');
select t.as_owner();
select t.is((select count(*)::int from public.reconciliation_matches), 1, 'the match is on record');
select t.throws($$update public.bank_statements set closing_balance = 1$$, 'cannot be edited', 'a statement cannot be edited');
select t.throws($$delete from public.reconciliation_matches$$, 'append-only', 'matches are never deleted');

-- A second import of the same line is flagged, and a statement that does not add up cannot be closed.
select t.as_user(:'tre');
select public.import_bank_statement(:'a_bank', date '2026-03-01', date '2026-03-31', 100000, 100700,
  json_build_array(json_build_object('date', '2026-03-13', 'description', 'NEFT in', 'reference', 'UTR-7', 'amount', 700))::jsonb) as st2 \gset
select t.is((select duplicates from public.v_reconciliation_status where statement_id = :'st2'), 1, 'a re-imported line is flagged as a duplicate');
select public.import_bank_statement(:'a_bank', date '2026-04-01', date '2026-04-30', 100700, 999999,
  json_build_array(json_build_object('date', '2026-04-02', 'description', 'odd', 'amount', 5))::jsonb) as st3 \gset
select public.ignore_line((select id from public.bank_statement_lines where statement_id = :'st3'), 'bank test credit');
select t.throws(format($$select public.finish_reconciliation(%L)$$, :'st3'), 'does not add up', 'a statement that does not add up cannot be closed');
select t.throws(format($$select public.import_bank_statement(%L, date '2026-04-01', date '2026-04-30', 0, 0, '[]'::jsonb)$$, :'a_cash'), 'bank account', 'statements are for bank accounts only');
select t.as_owner();
select t.as_user(:'vol1');
select t.is((select count(*)::int from public.bank_statements), 0, 'a volunteer cannot see statements');
select t.as_owner();
rollback;
