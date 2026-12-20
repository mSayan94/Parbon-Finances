-- =============================================================================
-- Parbon v1 / 023_budget_acceptance_tests.sql
-- Acceptance checks for the Budget Management module (migration 022).
-- SAFE TO RUN: everything happens inside one transaction that is ROLLED BACK at the end.
-- Run on an empty, freshly migrated database (001-022). It bootstraps its own Treasurer, so on a database
-- that already has one it stops with "Parbon has already been bootstrapped": use a scratch database.
-- Output: one NOTICE "PASS ..." per check; any failure raises an exception.
-- =============================================================================
begin;

create function pg_temp.assert_eq(p_actual numeric, p_expected numeric, p_label text) returns void
language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'FAIL % : expected %, got %', p_label, p_expected, p_actual;
  end if;
  raise notice 'PASS %', p_label;
end $$;

create function pg_temp.expect_fail(p_sql text, p_label text, p_fragment text default null) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if p_fragment is not null and position(lower(p_fragment) in lower(sqlerrm)) = 0 then
      raise exception 'FAIL % : wrong error: %', p_label, sqlerrm;
    end if;
    raise notice 'PASS % (%)', p_label, left(sqlerrm, 80);
    return;
  end;
  raise exception 'FAIL % : the statement succeeded but should have been rejected', p_label;
end $$;

create function pg_temp.as_user(p_subject text) returns void
language sql as $$ select set_config('parbon.auth_subject', p_subject, true) $$;

create function pg_temp.file(p_key text, p_kind text) returns jsonb
language sql as $$
  select jsonb_build_object('storage_key', p_key, 'original_filename', p_key || '.jpg', 'mime_type', 'image/jpeg',
                            'size_bytes', 10, 'file_kind', p_kind) $$;

do $$
declare
  r jsonb; v_tre uuid; v_vol uuid; v_aud uuid;
  c_vol uuid; c_aud uuid; c_donor uuid; c_vendor uuid;
  e1 uuid; p1 uuid; p_empty uuid; cat1 uuid; cat_blank uuid; cat_zero uuid;
  claim_a uuid; claim_b uuid; claim_c uuid; x_a uuid; x_direct uuid; pay uuid; promise uuid; correction jsonb;
  e2 uuid; e_copy uuid; e_copy2 uuid; n bigint; key1 text := 'budget-copy-key';
begin
  -- ---------------------------------------------------------------- setup
  v_tre := parbon.bootstrap_first_treasurer('sub-tre', 'Tia Treasurer', null);
  perform pg_temp.as_user('sub-tre');
  c_vol    := (parbon.create_contact('Vinod Volunteer') ->> 'contact_id')::uuid;
  c_aud    := (parbon.create_contact('Asha Auditor') ->> 'contact_id')::uuid;
  c_donor  := (parbon.create_contact('Dev Donor') ->> 'contact_id')::uuid;
  c_vendor := (parbon.create_contact('Decor Vendor', 'organisation') ->> 'contact_id')::uuid;
  v_vol := (parbon.create_user('sub-vol', c_vol, 'volunteer') ->> 'user_id')::uuid;
  v_aud := (parbon.create_user('sub-aud', c_aud, 'member_auditor') ->> 'user_id')::uuid;
  e1 := (parbon.create_event(2026, 'Durga Puja 2026', date '2026-10-01') ->> 'event_id')::uuid;
  p1 := (parbon.add_parent_category(e1, 'Decor') ->> 'parent_category_id')::uuid;
  cat1      := (parbon.add_child_category(p1, 'Lights', 5000000) ->> 'child_category_id')::uuid;
  cat_blank := (parbon.add_child_category(p1, 'Flowers', null) ->> 'child_category_id')::uuid;
  cat_zero  := (parbon.add_child_category(p1, 'Gifts', 0) ->> 'child_category_id')::uuid;

  -- ------------------------------------------------ structure: blank and zero stay distinct, empty parents visible
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_categories where child_category_id = cat_blank and allocation_state = 'unallocated'), 1, 'blank allocation stays unallocated');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_categories where child_category_id = cat_zero and allocation_state = 'zero'), 1, 'explicit zero allocation stays zero');
  p_empty := (parbon.add_parent_category(e1, 'Cultural') ->> 'parent_category_id')::uuid;
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_categories where parent_category_id = p_empty), 0, 'an empty parent has no row in v_budget_categories');
  perform pg_temp.assert_eq((select child_count from parbon.v_budget_parents where parent_category_id = p_empty), 0, 'an empty parent is visible in v_budget_parents');
  perform pg_temp.assert_eq((select child_count from parbon.v_budget_parents where parent_category_id = p1), 3, 'v_budget_parents counts children');
  perform pg_temp.expect_fail(format($f$select parbon.add_parent_category(%L, 'decor')$f$, e1), 'duplicate parent name is refused', 'unique');
  perform pg_temp.expect_fail(format($f$select parbon.add_child_category(%L, ' LIGHTS ')$f$, p1), 'duplicate child name is refused', 'unique');
  perform pg_temp.expect_fail(format($f$select parbon.set_category_allocation(%L, -1)$f$, cat1), 'a negative allocation is refused', 'negative');

  -- ------------------------------------------------ rename: audited, duplicates refused, unchanged skipped
  perform parbon.rename_budget_child(cat_blank, 'Fresh flowers');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_categories where child_category_id = cat_blank and child_name = 'Fresh flowers'), 1, 'a child can be renamed');
  perform pg_temp.assert_eq((select count(*) from parbon.change_history where action = 'category_renamed' and entity_id = cat_blank
    and before_data ->> 'name' = 'Flowers' and after_data ->> 'name' = 'Fresh flowers'), 1, 'rename is audited with old and new name');
  perform parbon.rename_budget_child(cat_blank, 'Fresh flowers');
  perform pg_temp.assert_eq((select count(*) from parbon.change_history where action = 'category_renamed' and entity_id = cat_blank), 1, 'an unchanged rename writes no audit row');
  perform pg_temp.expect_fail(format($f$select parbon.rename_budget_child(%L, 'lights')$f$, cat_blank), 'rename onto an existing sibling name is refused', 'unique');
  perform parbon.rename_budget_parent(p_empty, 'Cultural Programme');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_parents where parent_category_id = p_empty and parent_name = 'Cultural Programme'), 1, 'a parent can be renamed');
  perform pg_temp.expect_fail(format($f$select parbon.rename_budget_parent(%L, '   ')$f$, p_empty), 'a blank name is refused', 'name');

  -- ------------------------------------------------ allocation: one audit row, old and new, unchanged skipped
  perform parbon.activate_event(e1);
  perform parbon.enter_starting_balances(50000000, 0, date '2026-01-01', v_tre);
  perform parbon.set_category_allocation(cat1, 5500000);
  perform pg_temp.assert_eq((select count(*) from parbon.change_history where action = 'allocation_changed' and entity_id = cat1
    and (before_data ->> 'planned_amount_paise')::bigint = 5000000 and (after_data ->> 'planned_amount_paise')::bigint = 5500000), 1, 'one audit row with old and new allocation');
  perform parbon.set_category_allocation(cat1, 5500000);
  perform pg_temp.assert_eq((select count(*) from parbon.change_history where action = 'allocation_changed' and entity_id = cat1), 1, 'an unchanged allocation writes no audit row');
  perform parbon.set_category_allocation(cat_blank, 0);
  perform parbon.set_category_allocation(cat_blank, null);
  perform pg_temp.assert_eq((select count(*) from parbon.change_history where action = 'allocation_changed' and entity_id = cat_blank), 2, 'blank to zero and zero to blank are both audited');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_categories where child_category_id = cat_blank and planned_amount_paise is null), 1, 'blank is stored as NULL, not zero');

  -- ------------------------------------------------ roles: nobody but the Treasurer can change the budget
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.expect_fail(format($f$select parbon.set_category_allocation(%L, 1)$f$, cat1), 'a volunteer cannot change an allocation', 'not allowed');
  perform pg_temp.expect_fail(format($f$select parbon.finalise_budget(%L)$f$, e1), 'a volunteer cannot finalise', 'not allowed');
  perform pg_temp.expect_fail(format($f$select parbon.rename_budget_child(%L, 'x')$f$, cat1), 'a volunteer cannot rename', 'not allowed');
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.expect_fail(format($f$select parbon.set_category_allocation(%L, 1)$f$, cat1), 'an auditor cannot change an allocation', 'not allowed');
  perform pg_temp.expect_fail(format($f$select parbon.unlock_budget(%L, 'x')$f$, e1), 'an auditor cannot unlock', 'not allowed');
  perform pg_temp.assert_eq((select planned_amount_paise from parbon.v_budget_categories where child_category_id = cat1), 5500000, 'allocation is unchanged after refused attempts');

  -- ------------------------------------------------ actual spending, commitments and the exceptions
  perform pg_temp.as_user('sub-vol');
  claim_a := (parbon.submit_claim(c_vendor, cat1, date '2026-10-02', 100000, pg_temp.file('bill-a', 'bill')) ->> 'claim_id')::uuid;
  claim_b := (parbon.submit_claim(c_vendor, cat1, date '2026-10-02', 70000, pg_temp.file('bill-b', 'bill')) ->> 'claim_id')::uuid;
  claim_c := (parbon.submit_claim(c_vendor, cat_blank, date '2026-10-02', 30000, pg_temp.file('bill-c', 'bill')) ->> 'claim_id')::uuid;
  perform pg_temp.assert_eq((select actual_paise from parbon.v_budget_vs_actual where child_category_id = cat1), 0, 'submitted claims are not actual expenditure');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_vs_actual where child_category_id = cat1 and open_commitments_paise is not null), 0, 'a volunteer cannot see commitments');
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_vs_actual where open_commitments_paise is not null or remaining_paise is not null), 0, 'an auditor cannot see commitments or remaining');
  perform pg_temp.assert_eq((select allocation_paise from parbon.v_budget_vs_actual where child_category_id = cat1), 5500000, 'an auditor sees committee-wide planned amounts');
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.assert_eq((select open_commitments_paise from parbon.v_budget_vs_actual where child_category_id = cat1), 170000, 'the Treasurer sees submitted claims as commitments');
  perform pg_temp.assert_eq((select remaining_paise from parbon.v_budget_vs_actual where child_category_id = cat1), 5500000 - 170000, 'remaining is planned minus actual minus commitments');
  x_a := (parbon.settle_claim(claim_a, 'committee_bank', 'upi', date '2026-10-03', false, 'U-A', jsonb_build_array(pg_temp.file('pay-a', 'payment_proof'))) ->> 'expense_id')::uuid;
  perform pg_temp.assert_eq((select actual_paise from parbon.v_budget_vs_actual where child_category_id = cat1), 100000, 'settlement moves the claim into actual expenditure once');
  perform pg_temp.assert_eq((select open_commitments_paise from parbon.v_budget_vs_actual where child_category_id = cat1), 70000, 'a settled claim leaves the commitments');
  perform parbon.return_claim(claim_b, 'Unclear bill');
  perform pg_temp.assert_eq((select open_commitments_paise from parbon.v_budget_vs_actual where child_category_id = cat1), 0, 'a returned claim is no longer a commitment');
  perform pg_temp.assert_eq((select actual_paise from parbon.v_budget_vs_actual where child_category_id = cat1), 100000, 'a returned claim never counts as actual');
  perform parbon.reject_claim(claim_c, 'Duplicate');
  perform pg_temp.assert_eq((select open_commitments_paise from parbon.v_budget_vs_actual where child_category_id = cat_blank), 0, 'a rejected claim is no longer a commitment');
  -- pending vendor payment: excluded until verified
  perform pg_temp.as_user('sub-vol');
  perform parbon.record_donation(c_donor, 500000, date '2026-10-04', 'committee', 'cash', e1);
  r := parbon.record_expense(cat1, c_vendor, 120000, date '2026-10-05', 'volunteer_cash', null, null, null, null,
         jsonb_build_array(pg_temp.file('vol-proof', 'payment_proof')));
  perform pg_temp.assert_eq((select actual_paise from parbon.v_budget_vs_actual where child_category_id = cat1), 100000, 'a pending vendor verification is not actual expenditure');
  perform pg_temp.as_user('sub-tre');
  perform parbon.verify_volunteer_expense((r ->> 'expense_id')::uuid);
  perform pg_temp.assert_eq((select actual_paise from parbon.v_budget_vs_actual where child_category_id = cat1), 220000, 'a verified vendor payment counts once');
  -- unbudgeted and zero allocation
  perform pg_temp.as_user('sub-vol');
  perform parbon.record_expense(cat_blank, c_vendor, 25000, date '2026-10-06', 'volunteer_cash', null, null, null, null,
         jsonb_build_array(pg_temp.file('vol-proof-2', 'payment_proof')));
  perform pg_temp.as_user('sub-tre');
  perform parbon.verify_volunteer_expense((select id from parbon.paid_expenses where budget_child_category_id = cat_blank and status = 'pending'));
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_vs_actual where child_category_id = cat_blank and is_unbudgeted and remaining_paise is null), 1, 'spending on a blank allocation is unbudgeted with undefined remaining');
  perform parbon.set_category_allocation(cat_blank, 0);
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_vs_actual where child_category_id = cat_blank and is_over_budget and not is_unbudgeted), 1, 'spending on an explicit zero allocation is over budget');
  -- donor-direct expense counts without moving the Bank
  promise := (parbon.create_donation_promise(e1, c_donor, 400000, date '2026-10-09') ->> 'promise_id')::uuid;
  r := parbon.record_donation(c_donor, 300000, date '2026-10-09', 'vendor', null, null, promise, 'GP-9', c_vendor, cat1, null,
         jsonb_build_array(pg_temp.file('direct-proof', 'payment_proof')));
  perform pg_temp.assert_eq((select actual_paise from parbon.v_budget_vs_actual where child_category_id = cat1), 520000, 'a donor-direct expense counts against the category');
  -- correction nets
  correction := parbon.correct_posted_record('paid_expense', x_a, jsonb_build_object('amount_paise', 80000), 'Paid less');
  perform pg_temp.assert_eq((select actual_paise from parbon.v_budget_vs_actual where child_category_id = cat1), 500000, 'a correction nets exactly once');

  -- ------------------------------------------------ finalise: every entry point is blocked, also by direct commands
  perform pg_temp.expect_fail(format($f$select parbon.unlock_budget(%L, 'x')$f$, e1), 'an unlocked budget cannot be unlocked', 'not finalised');
  r := parbon.finalise_budget(e1);
  perform pg_temp.assert_eq((r ->> 'child_categories')::numeric, 3, 'finalise reports the child count');
  perform pg_temp.assert_eq((r ->> 'blank_allocations')::numeric, 0, 'finalise reports the blank-allocation count');
  perform pg_temp.assert_eq((select count(*) from parbon.v_events_by_year where event_id = e1 and budget_locked_at is not null), 1, 'the lock is visible in v_events_by_year');
  perform pg_temp.expect_fail(format($f$select parbon.finalise_budget(%L)$f$, e1), 'finalising twice is refused', 'already');
  perform pg_temp.expect_fail(format($f$select parbon.set_category_allocation(%L, 1)$f$, cat1), 'a finalised budget refuses allocation changes', 'finalised');
  perform pg_temp.expect_fail(format($f$select parbon.add_parent_category(%L, 'Late parent')$f$, e1), 'a finalised budget refuses new parents', 'finalised');
  perform pg_temp.expect_fail(format($f$select parbon.add_child_category(%L, 'Late child')$f$, p1), 'a finalised budget refuses new children', 'finalised');
  perform pg_temp.expect_fail(format($f$select parbon.rename_budget_child(%L, 'Renamed late')$f$, cat1), 'a finalised budget refuses renames', 'finalised');
  perform pg_temp.expect_fail(format($f$select parbon.rename_budget_parent(%L, 'Renamed late')$f$, p1), 'a finalised budget refuses parent renames', 'finalised');
  perform pg_temp.expect_fail(format($f$update parbon.budget_child_categories set planned_amount_paise = 1 where id = %L$f$, cat1), 'a direct table update is blocked by the guard trigger', 'finalised');
  -- normal event work continues
  perform pg_temp.as_user('sub-vol');
  perform parbon.submit_claim(c_vendor, cat1, date '2026-10-10', 1000, pg_temp.file('bill-after', 'bill'));
  perform pg_temp.assert_eq((select count(*) from parbon.reimbursement_requests where claimed_amount_paise = 1000), 1, 'claims still work on a finalised budget');
  perform pg_temp.as_user('sub-tre');
  -- unlock needs a reason and is audited
  perform pg_temp.expect_fail(format($f$select parbon.unlock_budget(%L, '  ')$f$, e1), 'unlock needs a reason', 'reason');
  perform parbon.unlock_budget(e1, 'Add a missing line');
  perform pg_temp.assert_eq((select count(*) from parbon.change_history where action = 'budget_unlocked' and entity_id = e1 and reason = 'Add a missing line'), 1, 'unlock is audited with its reason');
  perform pg_temp.assert_eq((select count(*) from parbon.change_history where action = 'budget_finalised' and entity_id = e1), 1, 'finalise is audited');
  perform parbon.set_category_allocation(cat1, 5600000);
  perform pg_temp.assert_eq((select planned_amount_paise from parbon.v_budget_categories where child_category_id = cat1), 5600000, 'editing works again after unlock');

  -- ------------------------------------------------ copy: fresh ids, blank allocations, nothing else, atomic, idempotent
  r := parbon.copy_event(e1, 2027, 'Durga Puja 2027', date '2027-10-01', key1);
  e_copy := (r ->> 'event_id')::uuid;
  perform pg_temp.assert_eq((select count(*) from parbon.v_events_by_year where event_id = e_copy and status = 'draft' and copied_from_event_id = e1 and budget_locked_at is null), 1, 'the copy is an unlocked draft that records its source');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_categories where event_id = e_copy), 3, 'child categories are copied');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_categories where event_id = e_copy and planned_amount_paise is not null), 0, 'every copied allocation is blank, including positive and zero ones');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_parents where event_id = e_copy), 2, 'parents are copied, empty ones included');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_categories c where c.event_id = e_copy and c.child_category_id in (select child_category_id from parbon.v_budget_categories where event_id = e1)), 0, 'copied categories have fresh identifiers');
  perform pg_temp.assert_eq((select count(*) from parbon.paid_expenses x join parbon.v_budget_categories c on c.child_category_id = x.budget_child_category_id where c.event_id = e_copy)
    + (select count(*) from parbon.donation_promises where event_id = e_copy), 0, 'no transactions are copied');
  select count(*) into n from parbon.events;
  r := parbon.copy_event(e1, 2027, 'Durga Puja 2027', date '2027-10-01', key1);
  perform pg_temp.assert_eq((select count(*) from parbon.events), n, 'a retry with the same key creates no duplicate event');
  perform pg_temp.expect_fail(format($f$select parbon.copy_event(%L, 2027, 'durga puja 2027', null, 'budget-copy-key-2')$f$, e1), 'a duplicate event name within the year is refused', 'unique');
  perform pg_temp.assert_eq((select count(*) from parbon.events where name_normalized = parbon.norm('durga puja 2027')), 1, 'the failed copy rolled back completely');
  perform pg_temp.assert_eq((select count(*) from parbon.budget_parent_categories where event_id not in (select id from parbon.events)), 0, 'no orphan categories after the failed copy');
  -- a draft budget is editable and can be finalised
  perform parbon.set_category_allocation((select child_category_id from parbon.v_budget_categories where event_id = e_copy and child_name = 'Lights'), 3000000);
  perform pg_temp.assert_eq((select sum(planned_amount_paise) from parbon.v_budget_categories where event_id = e_copy), 3000000, 'a copied draft budget can be planned');
  perform parbon.finalise_budget(e_copy);
  perform pg_temp.assert_eq((select count(*) from parbon.v_events_by_year where event_id = e_copy and budget_locked_at is not null), 1, 'a draft budget can be finalised');
  perform parbon.unlock_budget(e_copy, 'Reopen draft');
  -- drafts stay hidden from volunteers and auditors
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_parents where event_id = e_copy), 0, 'a volunteer cannot see a draft budget');
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_parents where event_id = e_copy), 0, 'an auditor cannot see a draft budget');
  perform pg_temp.assert_eq((select count(*) from parbon.v_change_history where action in ('allocation_changed', 'category_renamed') and before_data is not null), 0, 'an auditor sees no old/new budget values');
  -- budget history for auditors: values and actors via the narrow view, never the raw audit JSON
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_history where action = 'allocation_changed' and before_data is not null and after_data is not null and actor_name is not null), (select count(*) from parbon.v_budget_history where action = 'allocation_changed'), 'an auditor sees old/new amounts and who changed them');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_history where action = 'allocation_changed'), (select count(*) from parbon.change_history where action = 'allocation_changed' and entity_id in (select child_category_id from parbon.v_budget_categories)), 'an auditor sees every allocation change of the events they can see');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_history where event_id = e_copy), 0, 'an auditor cannot see draft budget history');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_history where (before_data ? 'fingerprint') or (after_data ? 'fingerprint') or (after_data ? 'result')), 0, 'raw audit JSON never leaves the budget history view');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_history where action = 'category_renamed' and before_data ->> 'name' is not null and after_data ->> 'name' is not null), (select count(*) from parbon.v_budget_history where action = 'category_renamed'), 'an auditor sees old/new category names');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_history where before_data is not null or after_data is not null or actor_name is not null), 0, 'a volunteer sees no values or actor names in budget history');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_history where actor_user_id <> parbon.current_user_id()), 0, 'a volunteer sees only their own budget actions');
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_history where action = 'budget_unlocked' and reason is not null), (select count(*) from parbon.v_budget_history where action = 'budget_unlocked'), 'the Treasurer sees the reason of every unlock');

  -- ------------------------------------------------ closed events are fully read-only
  perform parbon.reject_claim((select id from parbon.reimbursement_requests where claimed_amount_paise = 1000), 'Close test');
  perform parbon.reject_claim(claim_b, 'Close test');
  perform parbon.set_category_allocation(cat1, 5500000);
  perform parbon.close_event(e1, 'season over');
  perform pg_temp.expect_fail(format($f$select parbon.set_category_allocation(%L, 1)$f$, cat1), 'a closed event refuses allocation changes', 'closed');
  perform pg_temp.expect_fail(format($f$select parbon.add_child_category(%L, 'After close')$f$, p1), 'a closed event refuses new categories', 'closed');
  perform pg_temp.expect_fail(format($f$select parbon.rename_budget_child(%L, 'After close')$f$, cat1), 'a closed event refuses renames', 'closed');
  perform pg_temp.expect_fail(format($f$select parbon.finalise_budget(%L)$f$, e1), 'a closed event cannot be finalised', 'closed');
  perform pg_temp.expect_fail(format($f$select parbon.unlock_budget(%L, 'reopen')$f$, e1), 'a closed event cannot be unlocked', 'closed');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_categories where event_id = e1), 3, 'closed-event categories stay readable');
end $$;

rollback;
