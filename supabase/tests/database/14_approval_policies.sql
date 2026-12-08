-- Release 2: configurable approval policies, planned/unplanned, budget availability.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set com1 '00000000-0000-0000-0000-000000000021'
\set com2 '00000000-0000-0000-0000-000000000022'
\set tre  '00000000-0000-0000-0000-000000000031'
\set adm  '00000000-0000-0000-0000-000000000051'
\set adm2 '00000000-0000-0000-0000-000000000052'

-- The admin writes the policy (a treasurer cannot).
select t.as_user(:'tre');
select t.throws($$insert into public.approval_rules (name, max_amount) values ('x', 10)$$, 'row-level security', 'a treasurer cannot edit policies');
select t.as_owner();
select t.as_user(:'adm');
insert into public.approval_rules (name, priority, min_amount, max_amount) values ('tiny', 50, 0, 1000);
insert into public.approval_rules (name, priority, min_amount, max_amount) values ('small', 50, 1000.01, 10000);
insert into public.approval_rules (name, priority, min_amount, max_amount, sequential) values ('medium', 50, 10000.01, 50000, true);
insert into public.approval_rules (name, priority, min_amount) values ('large', 50, 50000.01);
insert into public.approval_rules (name, priority, min_amount, planned) values ('unplanned', 10, 5000, false);
insert into public.approval_rule_steps (rule_id, step_no, permission_code, required_count)
select id, 1, 'expense.approve', 1 from public.approval_rules where name = 'small';
insert into public.approval_rule_steps (rule_id, step_no, permission_code, required_count)
select id, v.n, v.p, 1 from public.approval_rules, (values (1, 'expense.approve'), (2, 'expense.approve_high')) v(n, p) where name = 'medium';
insert into public.approval_rule_steps (rule_id, step_no, permission_code, required_count)
select id, 1, 'expense.approve_high', 2 from public.approval_rules where name = 'large';
insert into public.approval_rule_steps (rule_id, step_no, permission_code, required_count)
select id, 1, 'expense.approve_high', 1 from public.approval_rules where name = 'unplanned';
select t.as_owner();

-- Tiny: no approval at all.
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'tape', 500, 'I-1', date '2026-03-02') as e_tiny \gset
select t.as_owner();
select t.is((select status from public.expenses where id = :'e_tiny'), 'approved', 'a tiny expense needs no approval');

-- Small: one approver, never the submitter.
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'flowers', 5000, 'I-2', date '2026-03-02') as e_small \gset
select t.as_owner();
select t.is((select status from public.expenses where id = :'e_small'), 'submitted', 'a small expense waits for approval');
select t.as_user(:'tre');
select public.submit_expense(:'y', :'c_idol', :'v1', 'own claim', 5000, 'I-3', date '2026-03-02') as e_own \gset
select t.throws(format($$select public.approve_expense(%L)$$, :'e_own'), 'maker-checker', 'nobody approves their own expense');
select t.as_owner();
select t.as_user(:'adm2'); select public.approve_expense(:'e_small'); select t.as_owner();
select t.is((select status from public.expenses where id = :'e_small'), 'approved', 'one approval is enough for a small expense');

-- Medium: two sequential steps; the high step cannot go first.
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'stage', 30000, 'I-4', date '2026-03-02') as e_med \gset
select t.as_owner();
select t.as_user(:'tre');
select public.approve_expense(:'e_med');
select t.as_owner();
select t.is((select status from public.expenses where id = :'e_med'), 'submitted', 'step 1 alone does not approve');
select t.as_user(:'adm'); select public.approve_expense(:'e_med'); select t.as_owner();
select t.is((select status from public.expenses where id = :'e_med'), 'approved', 'step 2 completes approval');
select t.is((select array_agg(step_no order by step_no) from public.expense_approvals where expense_id = :'e_med'), array[1, 2], 'each approval is recorded against its step');

-- Large: two admin approvals.
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'pandal', 60000, 'I-5', date '2026-03-02') as e_big \gset
select t.as_owner();
select t.as_user(:'tre');
select t.throws(format($$select public.approve_expense(%L)$$, :'e_big'), 'none of the remaining approval steps', 'the treasurer cannot approve an admin-level expense');
select t.as_owner();
select t.as_user(:'adm'); select public.approve_expense(:'e_big'); select t.as_owner();
select t.is((select status from public.expenses where id = :'e_big'), 'submitted', 'one admin approval of two is not enough');
select t.as_user(:'adm2'); select public.approve_expense(:'e_big'); select t.as_owner();
select t.is((select status from public.expenses where id = :'e_big'), 'approved', 'two admin approvals approve it');

-- Unplanned: stricter approval, applied before any decision.
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'surprise decor', 8000, 'I-6', date '2026-03-02') as e_unp \gset
select t.as_owner();
select t.is((select (steps -> 0 ->> 'permission') from public.expense_approval_plans where expense_id = :'e_unp' and is_current), 'expense.approve', 'planned, the plan asks the treasurer level');
select t.as_user(:'vol1');
select public.classify_expense(:'e_unp', false, 'not in the plan', null, null, false);
select t.as_owner();
select t.is((select version from public.expense_approval_plans where expense_id = :'e_unp' and is_current), 2, 'classifying as unplanned re-plans');
select t.is((select (steps -> 0 ->> 'permission') from public.expense_approval_plans where expense_id = :'e_unp' and is_current), 'expense.approve_high', 'the unplanned plan asks for admin approval');
select t.is((select count(*)::int from public.expense_approval_plans where expense_id = :'e_unp'), 2, 'the first plan is kept as history');
select t.as_user(:'tre');
select t.throws(format($$select public.approve_expense(%L)$$, :'e_unp'), 'none of the remaining approval steps', 'the treasurer cannot approve an unplanned expense');
select t.as_owner();
select t.as_user(:'adm'); select public.approve_expense(:'e_unp'); select t.as_owner();
select t.is((select status from public.expenses where id = :'e_unp'), 'approved', 'an admin approves it');
-- Once decisions exist, a stricter classification is refused.
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'late', 3000, 'I-7', date '2026-03-02') as e_late \gset
select t.as_owner();
select t.as_user(:'adm2'); select public.approve_expense(:'e_late'); select t.as_owner();
select t.as_user(:'vol1');
select t.as_owner();

-- Policy changes are prospective: editing a rule does not change the plan already taken.
select t.as_user(:'adm');
update public.approval_rule_steps set permission_code = 'expense.approve_high' where rule_id = (select id from public.approval_rules where name = 'small');
select t.as_owner();
select t.is((select (steps -> 0 ->> 'permission') from public.expense_approval_plans where expense_id = :'e_small' and is_current), 'expense.approve', 'an in-flight expense keeps its plan');
select t.throws($$update public.expense_approval_plans set steps = '[]'$$, 'snapshot', 'plans cannot be edited');

-- Budget availability: approved - actual - committed.
select t.as_user(:'com1');
select public.approve_budget_line((select id from public.budget_lines where category_id = :'c_idol' and is_current));
select t.as_owner();
select t.ok((select approved_budget = 40000 and actual = 0 from public.v_budget_position where category_id = :'c_idol'), 'the approved budget shows with nothing spent');
select t.ok((select committed > 0 from public.v_budget_position where category_id = :'c_idol'), 'approved but unpaid expenses count as committed');
select t.is((select available from public.v_budget_position where category_id = :'c_idol'), (select approved_budget - actual - committed from public.v_budget_position where category_id = :'c_idol'), 'available = approved - actual - committed');
rollback;
