\ir ../support/fixtures.sql

-- RLS on every table.
select t.is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0, 'every public table has RLS enabled');

-- Nobody but the owner can write money tables directly.
select t.is((select count(*)::int from information_schema.table_privileges
              where table_schema = 'public' and grantee in ('anon', 'authenticated') and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
                and table_name in ('pledges', 'donation_payments', 'expenses', 'expense_approvals', 'expense_payments', 'attachments',
                                   'ledger_entries', 'audit_log', 'budget_lines', 'puja_years', 'document_sequences', 'user_roles')),
            0, 'no write privilege on money / access-history tables for anon or authenticated');
select t.is((select count(*)::int from information_schema.table_privileges
              where table_schema = 'public' and grantee in ('anon', 'authenticated') and privilege_type in ('DELETE', 'TRUNCATE')
                and table_name <> 'role_permissions'), 0, 'no DELETE or TRUNCATE privilege anywhere (except role_permissions assignments)');
select t.is((select count(*)::int from information_schema.table_privileges
              where table_schema = 'public' and grantee = 'anon' and privilege_type <> 'SELECT'), 0, 'anon can only ever read');
select t.is((select count(*)::int from information_schema.table_privileges
              where table_schema = 'public' and grantee = 'anon' and table_name not in ('settings', 'organisations')), 0, 'anon can read nothing but settings and public organisation pages');

-- Functions: nothing callable by anon; every definer function pins search_path.
select t.is((select count(*)::int from information_schema.routine_privileges
              where specific_schema = 'public' and grantee in ('anon', 'PUBLIC')), 0, 'no public function is executable by anon / PUBLIC');
select t.is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname in ('public', 'app') and p.prosecdef and not coalesce(p.proconfig @> array['search_path=""'], false)),
            0, 'every SECURITY DEFINER function sets search_path = empty');

-- anon behaviour.
select t.as_anon();
select t.throws($$select * from public.donation_payments$$, 'permission denied', 'anon cannot read donation payments');
select t.throws($$select * from public.ledger_entries$$, 'permission denied', 'anon cannot read the ledger');
select t.is((select count(*)::int from public.settings), (select count(*)::int from public.settings where is_public) , 'anon sees only public settings');
select t.ok((select count(*) from public.settings where key = 'approval.threshold') = 0, 'anon cannot see the approval threshold');
select t.throws($$select public.record_donation(null,null,1,null,null)$$, 'permission denied', 'anon cannot call workflow functions');
select t.as_owner();

-- A signed-in user with no role can do nothing.
select t.as_user('00000000-0000-0000-0000-000000000099');
select t.throws(format($$select public.record_donation(%L,%L,100,%L,date '2026-03-01','x')$$, :'y', :'d_asha', :'m_upi'), 'permission denied', 'a user with no role cannot record a donation');
select t.is((select count(*)::int from public.donors), 0, 'a user with no role sees no donors');
select t.is((select count(*)::int from public.donation_payments), 0, 'a user with no role sees no payments');
select t.as_owner();

-- Direct writes are refused to signed-in users.
select t.as_user('00000000-0000-0000-0000-000000000031');
select t.throws(format($$insert into public.ledger_entries (year_id, account_id, entry_date, direction, amount, source_type) values (%L,%L,date '2026-03-01','in',5,'opening')$$, :'y', :'a_bank'), 'permission denied', 'treasurer cannot insert into the ledger directly');
select t.throws(format($$insert into public.donation_payments (doc_no, year_id, pledge_id, amount, mode_id, received_on) values ('X', %L, gen_random_uuid(), 5, %L, date '2026-03-01')$$, :'y', :'m_cash'), 'permission denied', 'treasurer cannot insert a donation payment directly');
select t.throws($$update public.puja_years set status = 'closed'$$, 'permission denied', 'treasurer cannot close a year by direct update');
select t.as_owner();

select t.as_user('00000000-0000-0000-0000-000000000051');
select t.throws($$delete from public.donors$$, 'permission denied', 'even an admin cannot delete donors');
select t.throws($$delete from public.audit_log$$, 'permission denied', 'even an admin cannot delete audit rows');
select t.as_owner();
rollback;
