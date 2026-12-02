-- Release 3: double-entry journals.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set com1 '00000000-0000-0000-0000-000000000021'
\set com2 '00000000-0000-0000-0000-000000000022'
\set tre  '00000000-0000-0000-0000-000000000031'

-- The books agree with the cash book from the start (fixtures post opening balances).
select t.ok((select count(*) from public.journal_entries) > 0, 'opening balances were journalised');
select t.is((select count(*)::int from public.v_books_integrity where not ok), 0, 'every integrity check passes');
select t.is((select sum(net_debit) from public.v_trial_balance), 0.00, 'the trial balance nets to zero');

-- A verified donation: debit the bank, credit donation income.
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 500, :'m_upi', date '2026-03-01', 'UTR1', 1000) as p1 \gset
select public.attach_proof(:'k_shot', 'p/' || :'p1' || '/a.webp', 'a.webp', 'image/webp', 90000, repeat('a', 64), :'p1');
select t.as_owner();
select t.as_user(:'com1'); select public.verify_donation(:'p1'); select t.as_owner();
select t.is((select count(*)::int from public.journal_entries where source_type = 'donation_payment' and source_id = :'p1'), 1, 'verifying posts one journal entry');
select t.is((select l.debit from public.journal_lines l join public.journal_entries j on j.id = l.entry_id join public.ledger_accounts a on a.id = l.ledger_account_id
              where j.source_id = :'p1' and a.account_id = :'a_bank'), 500.00, 'the bank is debited');
select t.is((select l.credit from public.journal_lines l join public.journal_entries j on j.id = l.entry_id join public.ledger_accounts a on a.id = l.ledger_account_id
              where j.source_id = :'p1' and a.system_key = 'donation_income'), 500.00, 'donation income is credited');
select t.as_user(:'tre'); select public.void_donation(:'p1', 'duplicate'); select t.as_owner();
select t.is((select count(*)::int from public.journal_entries where source_id = :'p1'), 2, 'voiding posts a reversing journal, not an edit');
select t.is((select coalesce(sum(l.debit - l.credit), 0) from public.journal_lines l join public.journal_entries j on j.id = l.entry_id join public.ledger_accounts a on a.id = l.ledger_account_id
              where j.source_id = :'p1' and a.system_key = 'donation_income'), 0.00, 'income nets to zero after the void');

-- An expense: debit the category, credit the account.
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'Idol', 1500, 'INV-1', date '2026-03-05') as e1 \gset
select t.as_owner();
select t.as_user(:'tre');
select public.attach_proof(:'k_bill', 'p/' || :'e1' || '/b.webp', 'b.webp', 'image/webp', 90000, repeat('b', 64), null, :'e1');
select public.pay_expense(:'e1', 1500, :'m_cash', :'st_full', :'f_bank', date '2026-03-06') as ep1 \gset
select t.as_owner();
select t.is((select l.debit from public.journal_lines l join public.journal_entries j on j.id = l.entry_id join public.ledger_accounts a on a.id = l.ledger_account_id
              where j.source_id = :'ep1' and a.category_id = :'c_idol'), 1500.00, 'the expense category is debited');
select t.is((select sum(amount) from public.income_expenditure(:'y') where type = 'expense'), 1500.00, 'the income and expenditure statement shows the expense');

-- Manual journals
select t.as_user(:'tre');
select a.code as cash_code from public.ledger_accounts a where a.account_id = :'a_cash' \gset
select a.code as bank_code from public.ledger_accounts a where a.account_id = :'a_bank' \gset
select t.throws(format($$select public.post_journal(date '2026-03-07', 'bad', %L::jsonb)$$, json_build_array(json_build_object('account_code', :'cash_code', 'debit', 100), json_build_object('account_code', :'bank_code', 'credit', 90))), 'does not balance', 'an unbalanced journal is refused');
select t.throws(format($$select public.post_journal(date '2026-03-07', 'one line', %L::jsonb)$$, json_build_array(json_build_object('account_code', :'cash_code', 'debit', 100))), 'at least two lines', 'a journal needs two lines');
select public.post_journal(date '2026-03-07', 'move cash to bank', json_build_array(json_build_object('account_code', :'bank_code', 'debit', 100), json_build_object('account_code', :'cash_code', 'credit', 100))::jsonb, 'idem-1') as j1 \gset
select public.post_journal(date '2026-03-07', 'move cash to bank', json_build_array(json_build_object('account_code', :'bank_code', 'debit', 100), json_build_object('account_code', :'cash_code', 'credit', 100))::jsonb, 'idem-1') as j1b \gset
select t.is(:'j1b'::uuid, :'j1'::uuid, 'a repeated idempotency key does not post twice');
select t.is((select count(*)::int from public.journal_entries where idempotency_key = 'idem-1'), 1, 'only one entry exists for the key');
select public.reverse_journal(:'j1', 'wrong day') as r1 \gset
select t.throws(format($$select public.reverse_journal(%L, 'again')$$, :'j1'), 'already reversed', 'an entry can only be reversed once');
select t.throws(format($$select public.reverse_journal(%L, 'again')$$, :'r1'), 'cannot itself be reversed', 'a reversal cannot be reversed');
select t.throws(format($$select public.reverse_journal((select id from public.journal_entries where source_id = %L limit 1), 'x')$$, :'ep1'), 'mirrors the cash book', 'cash-book journals are corrected by voiding their source');
select t.as_owner();
select t.throws($$update public.journal_entries set memo = 'x'$$, 'append-only', 'posted journals cannot be edited');
select t.throws($$delete from public.journal_lines$$, 'append-only', 'posted journal lines cannot be deleted');
select t.is((select count(*)::int from public.v_books_integrity where not ok), 0, 'the books still agree after all of that');

-- Permissions and closed periods
select t.as_user(:'vol1');
select t.throws(format($$select public.post_journal(date '2026-03-07', 'x', %L::jsonb)$$, json_build_array(json_build_object('account_code', :'cash_code', 'debit', 1), json_build_object('account_code', :'bank_code', 'credit', 1))), 'permission denied', 'a volunteer cannot post journals');
select t.as_owner();
select t.as_user(:'com1');
select t.as_owner();
select t.as_user(:'tre');
select t.ok((select count(*) from public.journal_entries) > 0, 'a treasurer reads the journals');
select t.ok((select count(*) from public.balance_sheet(date '2026-12-31')) > 0, 'the balance sheet has rows');
select t.as_owner();
rollback;
