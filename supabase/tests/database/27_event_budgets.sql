-- An event's budget: parent groups, child categories with a planned amount, one miscellaneous line. Numbers come from the expenses filed on each line.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set tre  '00000000-0000-0000-0000-000000000031'

create function t.proof(p_kind uuid, p_n text) returns jsonb language sql as $$
  select jsonb_build_object('kind_id', p_kind, 'storage_path', 'x/' || p_n || '.webp', 'file_name', p_n || '.webp', 'mime', 'image/webp', 'size_bytes', 1000, 'sha256', repeat('a', 64)) $$;

select t.as_owner();
insert into public.events (year_id, name) values (:'y', 'Budget Event A'), (:'y', 'Budget Event B');
select id as ea from public.events where name = 'Budget Event A' \gset
select id as eb from public.events where name = 'Budget Event B' \gset

select t.as_user(:'vol1');
select t.throws(format($$select public.budget_save_group(%L, 'Decor')$$, :'ea'), 'permission denied', 'only someone who manages budgets can plan one');

select t.as_user(:'tre');
select public.budget_save_group(:'ea', 'Decor') as g \gset
select public.budget_save_line(:'g', 'Flowers', 10000) as l \gset
select public.budget_save_misc(:'ea', 500) as ms \gset
select public.budget_save_misc(:'ea', 700) as ms2 \gset
select t.as_owner();
select t.is(:'ms'::uuid, :'ms2'::uuid, 'an event has exactly one miscellaneous line');
select t.is((select planned from public.v_event_budget where category_id = :'l'), 10000.00, 'the child category carries its planned amount');
select t.is((select planned from public.v_event_budget where category_id = :'ms'), 700.00, 'the miscellaneous line carries its own amount');
select t.is((select group_name from public.v_event_budget where category_id = :'l'), 'Decor', 'a child shows its parent group');
select t.throws(format($$insert into public.expense_categories (name, event_id, parent_id) values ('Under misc', %L, %L)$$, :'ea', :'ms'), 'no child categories', 'the miscellaneous line has no children');

-- Draft: groups and categories can be deleted; the plan goes, nothing else.
select public.budget_save_group(:'ea', 'Scratch') as gs \gset
select public.budget_save_line(:'gs', 'Scratch line', 100) as ls \gset
select public.budget_delete_line(:'ls');
select t.is((select count(*) from public.expense_categories where id = :'ls'), 0::bigint, 'a draft category can be deleted');
select public.budget_save_line(:'gs', 'Scratch line 2', 100) as ls2 \gset
select public.budget_delete_group(:'gs');
select t.is((select count(*) from public.expense_categories where id in (:'gs', :'ls2')), 0::bigint, 'deleting a draft group deletes its categories');
select t.throws(format($$select public.budget_delete_line(%L)$$, :'ms'), 'category not found', 'the miscellaneous line cannot be deleted');
select t.as_user(:'vol1');
select t.throws(format($$select public.budget_delete_group(%L)$$, :'g'), 'permission denied', 'only the Admin deletes budget items');
select t.as_user(:'tre');

-- A volunteer files a bill on the child category.
select t.as_user(:'vol1');
select t.throws(format($$select public.submit_reimbursement(%L,%L,%L,'x',100,100,null,date '2026-03-12',date '2026-03-12',%L,false,null,null,%L)$$, :'y', :'g', :'v1', :'ea', t.proof(:'k_bill'::uuid, 'bg0')::text), 'child category', 'a bill cannot be filed on a parent group');
select t.throws(format($$select public.submit_reimbursement(%L,%L,%L,'x',100,100,null,date '2026-03-12',date '2026-03-12',%L,false,null,null,%L)$$, :'y', :'l', :'v1', :'eb', t.proof(:'k_bill'::uuid, 'bg1')::text), 'different event', 'nor on another event''s category');
select public.submit_reimbursement(:'y', :'l', :'v1', 'Marigolds', 1500, 1500, null, date '2026-03-12', date '2026-03-12', :'ea', false, null, null, t.proof(:'k_bill', 'bg2')) as r \gset
select t.is((public.category_budget_summary(:'y', :'l') ->> 'pending')::numeric, 1500.00, 'a waiting claim is pending approval');
select t.as_user(:'tre');
select t.throws(format($$select public.budget_delete_line(%L)$$, :'l'), 'already has expenses', 'a category with an expense cannot be deleted');
select t.is((select pending from public.v_event_budget where category_id = :'l'), null::numeric, 'actual figures are hidden until the budget is finalised');
select t.is((public.category_budget_summary(:'y', :'l') ->> 'budget')::numeric, 10000.00, 'the card shows the line''s planned amount');
select t.as_user(:'tre');
select public.approve_reimbursement_and_pay((:'r'::jsonb ->> 'reimbursement_id')::uuid, :'m_bank');
select t.as_user(:'vol1');
select t.throws(format($$select public.budget_finalise(%L)$$, :'ea'), 'permission denied', 'only the Admin finalises a budget');
select t.as_user(:'tre');
select public.budget_finalise(:'ea');
select t.throws(format($$select public.budget_finalise(%L)$$, :'ea'), 'finalised', 'finalising is one-way');
select t.throws(format($$select public.budget_save_group(%L, 'Late group')$$, :'ea'), 'finalised', 'a finalised budget takes no new group');
select t.throws(format($$select public.budget_save_line(%L, 'Late line', 5)$$, :'g'), 'finalised', 'nor a new category');
select t.throws(format($$select public.budget_delete_line(%L)$$, :'l'), 'finalised', 'nor a deletion');
select t.throws(format($$select public.budget_save_line(%L, 'Flowers', 10000, %L, false)$$, :'g', :'l'), 'finalised', 'nor hiding a category');
select public.budget_save_line(:'g', 'Fresh flowers', 12000, :'l') ;
select public.budget_save_group(:'ea', 'Decoration', :'g');
select t.as_owner();
select t.is((select planned from public.v_event_budget where category_id = :'l'), 12000.00, 'a finalised budget still takes new amounts');
select t.is((select category from public.v_event_budget where category_id = :'l'), 'Fresh flowers', 'and renames');
select t.is((select group_name from public.v_event_budget where category_id = :'l'), 'Decoration', 'of categories and groups');
select t.is((select paid from public.v_event_budget where category_id = :'l'), 1500.00, 'once finalised the actual figures show, and settled money is paid');
select t.is((select pending from public.v_event_budget where category_id = :'l'), 0.00, 'and no longer pending');
select t.is((select available from public.v_event_budget where category_id = :'l'), 10500.00, 'available is planned minus paid minus committed');
select t.is((select event_id from public.expenses where id = (:'r'::jsonb ->> 'expense_id')::uuid), :'ea'::uuid, 'the expense carries its event');

-- Moving an old expense (filed on an old year-wide category) onto the event's categories.
select t.as_user(:'tre');
select public.budget_save_group(:'eb', 'Rituals') as gb \gset
select public.budget_save_line(:'gb', 'Idol', 5000) as nidol \gset
select public.budget_save_line(:'gb', 'Lighting', 3000) as nlight \gset
select t.as_user(:'vol1');
select public.submit_reimbursement(:'y', :'c_idol', :'v1', 'Clay for the idol', 2000, 2000, null, date '2026-03-13', date '2026-03-13', :'eb', false, null, null, t.proof(:'k_bill', 'bg3')) as ro \gset
select t.as_user(:'tre');
select public.approve_reimbursement_and_pay((:'ro'::jsonb ->> 'reimbursement_id')::uuid, :'m_bank');
select t.is((select suggested_category from public.budget_reclassify_preview(:'y', :'eb') where expense_id = (:'ro'::jsonb ->> 'expense_id')::uuid), 'Idol', 'the preview suggests the category with the same name');
select t.is((select confidence from public.budget_reclassify_preview(:'y', :'eb') where expense_id = (:'ro'::jsonb ->> 'expense_id')::uuid), 'high', 'and is sure about it');
select t.as_user(:'vol1');
select t.throws(format($$select * from public.budget_reclassify_preview(%L, %L)$$, :'y', :'eb'), 'permission denied', 'only the Admin previews a move');
select t.as_user(:'tre');
select t.throws(format($$select public.budget_reclassify_expenses(%L, %L::jsonb, '')$$, :'eb', jsonb_build_array(jsonb_build_object('expense_id', (:'ro'::jsonb ->> 'expense_id'), 'category_id', :'nidol'))), 'reason', 'a move needs a reason');
select t.throws(format($$select public.budget_reclassify_expenses(%L, %L::jsonb, 'tidy')$$, :'eb', jsonb_build_array(jsonb_build_object('expense_id', (:'ro'::jsonb ->> 'expense_id'), 'category_id', :'l'))), 'category of this event', 'an expense only moves to a category of the chosen event');
select t.is(public.budget_reclassify_expenses(:'eb', jsonb_build_array(jsonb_build_object('expense_id', (:'ro'::jsonb ->> 'expense_id'), 'category_id', :'nidol')), 'Moved to the new budget'), 1, 'the approved move is applied');
select t.as_owner();
select t.is((select category_id from public.expenses where id = (:'ro'::jsonb ->> 'expense_id')::uuid), :'nidol'::uuid, 'the expense now sits on the new category');
select t.is((select bill_amount from public.expenses where id = (:'ro'::jsonb ->> 'expense_id')::uuid), 2000.00, 'and its amount is untouched');
select t.is((select count(*) from public.journal_entries where source_type = 'reclassify' and source_id = (:'ro'::jsonb ->> 'expense_id')::uuid), 1::bigint, 'what was paid moved in the ledger with a balancing journal');
select t.as_user(:'tre');
select t.throws(format($$select public.budget_reclassify_expenses(%L, %L::jsonb, 'again')$$, :'eb', jsonb_build_array(jsonb_build_object('expense_id', (:'ro'::jsonb ->> 'expense_id'), 'category_id', :'nlight'))), 'already on an event category', 'an expense that has moved cannot be moved again');

-- An old expense with no event is given the event as it moves.
select t.as_user(:'vol1');
select public.submit_reimbursement(:'y', :'c_idol', :'v1', 'Old lamp', 700, 700, null, date '2026-03-14', date '2026-03-14', :'eb', false, null, null, t.proof(:'k_bill', 'bg4')) as rn \gset
select t.as_owner();
select set_config('app.post_pay_correct', 'on', false);
update public.expenses set event_id = null where id = (:'rn'::jsonb ->> 'expense_id')::uuid;
select set_config('app.post_pay_correct', '', false);
select t.as_user(:'tre');
select t.is((select has_event from public.budget_reclassify_preview(:'y', :'eb') where expense_id = (:'rn'::jsonb ->> 'expense_id')::uuid), false, 'the preview lists an expense that has no event');
select public.budget_reclassify_expenses(:'eb', jsonb_build_array(jsonb_build_object('expense_id', (:'rn'::jsonb ->> 'expense_id'), 'category_id', :'nlight')), 'Assigned to the event');
select t.as_owner();
select t.is((select event_id from public.expenses where id = (:'rn'::jsonb ->> 'expense_id')::uuid), :'eb'::uuid, 'it now carries the event');
select t.is((select category_id from public.expenses where id = (:'rn'::jsonb ->> 'expense_id')::uuid), :'nlight'::uuid, 'and the category chosen for it');

-- The Events screen and the closing report read the event's own expenses and budget categories.
select t.as_user(:'tre');
select t.is((select spent from public.v_event_summary where event_id = :'eb'), 2000.00, 'the event shows what was paid on its expenses');
select t.is((select (a ->> 'actual')::numeric from jsonb_array_elements(public.event_closing_report(:'eb') -> 'activities') a where a ->> 'activity' = 'Rituals > Idol'), 2000.00, 'the closing report lists the budget category with what was spent');
select t.is((select (a ->> 'budget')::numeric from jsonb_array_elements(public.event_closing_report(:'eb') -> 'activities') a where a ->> 'activity' = 'Rituals > Idol'), 5000.00, 'and its planned amount');
select t.as_owner();

-- A closed event's budget cannot change.
update public.events set status = 'completed' where id = :'eb';
select t.as_user(:'tre');
select t.throws(format($$select public.budget_save_group(%L, 'Late')$$, :'eb'), 'cannot change', 'the budget of a closed event is read-only');
select t.as_owner();
rollback;
