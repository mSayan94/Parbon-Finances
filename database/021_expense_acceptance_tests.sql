-- =============================================================================
-- Parbon v1 / 021_expense_acceptance_tests.sql
-- Acceptance checks for the Expense & Claims module and v_expense_records (migration 020).
-- SAFE TO RUN: everything happens inside one transaction that is ROLLED BACK at the end.
-- Run on an empty, freshly migrated database (001-020), like 017: it bootstraps its own Treasurer.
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

create function pg_temp.assert_true(p_actual boolean, p_label text) returns void
language plpgsql as $$
begin
  if p_actual is not true then raise exception 'FAIL % : expected true, got %', p_label, p_actual; end if;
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
  r jsonb; v_tre uuid; v_vol uuid; v_vol2 uuid; v_aud uuid;
  c_vol uuid; c_vol2 uuid; c_aud uuid; c_donor uuid; c_vendor uuid;
  e1 uuid; p1 uuid; cat1 uuid; cat_blank uuid; cat_zero uuid;
  claim_lo uuid; claim_hi uuid; claim_ret uuid; claim_rej uuid; claim_own uuid;
  x_lo uuid; x_hi uuid; x_vol uuid; x_direct uuid; x_own uuid; pay uuid; promise uuid;
  n bigint; eff bigint; bank0 bigint; bank1 bigint; correction jsonb;
begin
  -- ---------------------------------------------------------------- setup
  v_tre := parbon.bootstrap_first_treasurer('sub-tre', 'Tia Treasurer', null);
  perform pg_temp.as_user('sub-tre');
  c_vol    := (parbon.create_contact('Vinod Volunteer') ->> 'contact_id')::uuid;
  c_vol2   := (parbon.create_contact('Wasim Volunteer') ->> 'contact_id')::uuid;
  c_aud    := (parbon.create_contact('Asha Auditor') ->> 'contact_id')::uuid;
  c_donor  := (parbon.create_contact('Dev Donor') ->> 'contact_id')::uuid;
  c_vendor := (parbon.create_contact('Decor Vendor', 'organisation') ->> 'contact_id')::uuid;
  v_vol  := (parbon.create_user('sub-vol', c_vol, 'volunteer') ->> 'user_id')::uuid;
  v_vol2 := (parbon.create_user('sub-vol2', c_vol2, 'volunteer') ->> 'user_id')::uuid;
  v_aud  := (parbon.create_user('sub-aud', c_aud, 'member_auditor') ->> 'user_id')::uuid;
  e1 := (parbon.create_event(2026, 'Durga Puja 2026', date '2026-10-01') ->> 'event_id')::uuid;
  p1 := (parbon.add_parent_category(e1, 'Decor') ->> 'parent_category_id')::uuid;
  cat1       := (parbon.add_child_category(p1, 'Lights', 1000000) ->> 'child_category_id')::uuid;
  cat_blank  := (parbon.add_child_category(p1, 'Flowers', null) ->> 'child_category_id')::uuid;
  cat_zero   := (parbon.add_child_category(p1, 'Gifts', 0) ->> 'child_category_id')::uuid;
  perform parbon.activate_event(e1);
  perform parbon.enter_starting_balances(5000000, 0, date '2026-01-01', v_tre);

  -- ------------------------------------------- budget allocations: blank and zero stay distinct
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_categories where child_category_id = cat_blank and allocation_state = 'unallocated'), 1, 'blank allocation stays unallocated');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_categories where child_category_id = cat_zero and allocation_state = 'zero'), 1, 'explicit zero allocation stays zero');

  -- ------------------------------------------------ claims: threshold and exclusion from expenses
  perform pg_temp.as_user('sub-vol');
  claim_lo := (parbon.submit_claim(c_vendor, cat1, date '2026-10-02', 199999, pg_temp.file('bill-lo', 'bill')) ->> 'claim_id')::uuid;
  claim_hi := (parbon.submit_claim(c_vendor, cat_blank, date '2026-10-02', 200000, pg_temp.file('bill-hi', 'bill')) ->> 'claim_id')::uuid;
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records), 0, 'submitted claims create no expense record');
  perform pg_temp.assert_eq((select coalesce(sum(signed_amount_paise), 0) from parbon.v_posted_event_activity where activity_kind = 'expense'), 0, 'submitted claims are not actual expenditure');
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.assert_eq((select count(*) from parbon.v_queue_reimbursements where approval_type_required = 'automatic'), 1, 'Rs 1,999.99 is automatic');
  perform pg_temp.assert_eq((select count(*) from parbon.v_queue_reimbursements where approval_type_required = 'explicit_treasurer_approval'), 1, 'Rs 2,000 needs explicit approval');
  select bank_paise into bank0 from parbon.v_committee_balances;
  perform pg_temp.expect_fail(format($f$select parbon.settle_claim(%L, 'committee_bank', 'upi', date '2026-10-03', false, 'U-HI')$f$, claim_hi),
    'Rs 2,000 claim cannot settle without approval', 'explicit');
  x_lo := (parbon.settle_claim(claim_lo, 'committee_bank', 'upi', date '2026-10-03', false, 'U-LO', jsonb_build_array(pg_temp.file('pay-lo', 'payment_proof'))) ->> 'expense_id')::uuid;
  x_hi := (parbon.settle_claim(claim_hi, 'committee_bank', 'upi', date '2026-10-03', true, 'U-HI', jsonb_build_array(pg_temp.file('pay-hi', 'payment_proof'))) ->> 'expense_id')::uuid;
  perform pg_temp.expect_fail(format($f$select parbon.settle_claim(%L, 'committee_bank', 'upi', date '2026-10-04', true, 'U-AGAIN')$f$, claim_hi),
    'a second settlement is refused', 'already settled');
  perform pg_temp.assert_eq((select count(*) from parbon.paid_expenses where reimbursement_request_id in (claim_lo, claim_hi)), 2, 'one expense per claim');
  select bank_paise into bank1 from parbon.v_committee_balances;
  perform pg_temp.assert_eq(bank1, bank0 - 399999, 'settlement debits Bank once');
  perform pg_temp.assert_eq((select count(*) from parbon.v_queue_reimbursements), 0, 'settled claims leave the queue');

  -- ------------------------------------------------ return, resubmit and reject
  perform pg_temp.as_user('sub-vol');
  claim_ret := (parbon.submit_claim(c_vendor, cat1, date '2026-10-04', 120000, pg_temp.file('bill-ret', 'bill')) ->> 'claim_id')::uuid;
  claim_rej := (parbon.submit_claim(c_vendor, cat1, date '2026-10-04', 90000, pg_temp.file('bill-rej', 'bill')) ->> 'claim_id')::uuid;
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.expect_fail(format($f$select parbon.return_claim(%L, '  ')$f$, claim_ret), 'return needs a reason', 'reason');
  perform parbon.return_claim(claim_ret, 'Bill is unreadable');
  perform parbon.reject_claim(claim_rej, 'Duplicate bill');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_eq((select count(*) from parbon.v_reimbursement_requests where claim_id = claim_ret and status = 'returned' and last_decision_reason = 'Bill is unreadable'), 1, 'volunteer sees the return reason');
  perform parbon.resubmit_claim(claim_ret, p_bill => pg_temp.file('bill-ret-2', 'bill'));
  perform pg_temp.assert_eq((select count(*) from parbon.v_reimbursement_requests where claim_id = claim_ret and status = 'submitted'), 1, 'resubmission keeps the claim identity');
  perform pg_temp.as_user('sub-vol2');
  perform pg_temp.assert_eq((select count(*) from parbon.v_reimbursement_requests), 0, 'another volunteer sees none of these claims');
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.assert_eq((select count(*) from parbon.paid_expenses where reimbursement_request_id in (claim_ret, claim_rej)), 0, 'returned and rejected claims move no money');

  -- ------------------------------------------------ Treasurer self-reimbursement and direct expense
  perform pg_temp.expect_fail(format($f$select parbon.record_own_reimbursement(%L, %L, date '2026-10-05', 50000, %L, null, 'committee_bank', 'upi', date '2026-10-06')$f$,
    c_vendor, cat1, pg_temp.file('bill-own', 'bill')), 'own reimbursement without repayment proof fails', 'proof');
  r := parbon.record_own_reimbursement(c_vendor, cat1, date '2026-10-05', 50000, pg_temp.file('bill-own', 'bill'),
         pg_temp.file('own-proof', 'payment_proof'), 'committee_bank', 'upi', date '2026-10-06');
  claim_own := (r ->> 'claim_id')::uuid; x_own := (r ->> 'expense_id')::uuid;
  perform pg_temp.assert_eq((select count(*) from parbon.v_reimbursement_requests where claim_id = claim_own and status = 'settled'), 1, 'own reimbursement is settled immediately');
  perform pg_temp.assert_eq((select count(*) from parbon.v_queue_reimbursements where claim_id = claim_own), 0, 'own reimbursement never enters the queue');
  perform pg_temp.expect_fail(format($f$select parbon.record_expense(%L, %L, 10000, date '2026-10-06', 'committee_bank', 'upi', 'U-NOPROOF')$f$, cat1, c_vendor),
    'a direct expense needs payment proof', 'proof');

  -- ------------------------------------------------ Volunteer vendor payment: pending, visible to owner only
  perform pg_temp.as_user('sub-vol');
  perform parbon.record_donation(c_donor, 300000, date '2026-10-06', 'committee', 'cash', e1);
  r := parbon.record_expense(cat1, c_vendor, 100000, date '2026-10-07', 'volunteer_cash', null, null, 'tape', null,
         jsonb_build_array(pg_temp.file('vol-proof', 'payment_proof')));
  x_vol := (r ->> 'expense_id')::uuid;
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where expense_id = x_vol and status = 'pending'), 1, 'volunteer sees their own pending payment');
  perform pg_temp.assert_eq((select jsonb_array_length(attachments) from parbon.v_expense_records where expense_id = x_vol), 1, 'owner can open their own evidence');
  perform pg_temp.as_user('sub-vol2');
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where status <> 'posted'), 0, 'another volunteer sees no pending or rejected expense');
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where status <> 'posted'), 0, 'auditor sees confirmed expenses only');
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where payment_reference is not null or recorded_by_name is not null or cash_holder_name is not null or evidence_exception_reason is not null), 0, 'auditor sees no personal or cash-custody columns');
  perform pg_temp.assert_eq((select coalesce(sum(jsonb_array_length(attachments)), 0) from parbon.v_expense_records), 0, 'auditor cannot open evidence');
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.assert_eq((select coalesce(sum(signed_amount_paise), 0) from parbon.v_expense_records where is_effective), 399999 + 50000, 'pending expense is excluded from effective totals');
  perform parbon.verify_volunteer_expense(x_vol);
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where expense_id = x_vol and status = 'posted' and verified_by_name is not null), 1, 'verified payment is confirmed with its verifier');
  perform pg_temp.assert_eq((select custody_paise from parbon.v_cash_by_holder where holder_user_id = v_vol), 200000, 'verification deducts Rs 1,000 from the volunteer custody');
  perform pg_temp.assert_eq((select coalesce(sum(signed_amount_paise), 0) from parbon.v_expense_records where is_effective), 399999 + 50000 + 100000, 'verified payment now counts in effective totals');
  perform pg_temp.as_user('sub-vol');
  r := parbon.record_expense(cat1, c_vendor, 25000, date '2026-10-08', 'volunteer_cash', null, null, null, null,
         jsonb_build_array(pg_temp.file('vol-proof-2', 'payment_proof')));
  x_direct := (r ->> 'expense_id')::uuid;
  perform pg_temp.as_user('sub-tre');
  perform parbon.reject_pending_record('expense', x_direct, 'Proof does not match the amount');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where expense_id = x_direct and status = 'rejected'
                             and rejection_reason = 'Proof does not match the amount' and rejected_by_name = 'Tia Treasurer'), 1, 'owner sees the rejection reason and who rejected it');
  perform pg_temp.as_user('sub-vol2');
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where expense_id = x_direct), 0, 'a rejected payment stays private to its owner and the Treasurer');
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.assert_eq((select coalesce(sum(signed_amount_paise), 0) from parbon.v_expense_records where is_effective), 399999 + 50000 + 100000, 'rejected payments never count');

  -- ------------------------------------------------ donor-direct expense: linked, no committee money moves
  promise := (parbon.create_donation_promise(e1, c_donor, 400000, date '2026-10-09') ->> 'promise_id')::uuid;
  select bank_paise into bank0 from parbon.v_committee_balances;
  r := parbon.record_donation(c_donor, 300000, date '2026-10-09', 'vendor', null, null, promise, 'GP-9', c_vendor, cat1, null,
         jsonb_build_array(pg_temp.file('direct-proof', 'payment_proof')));
  pay := (r ->> 'payment_id')::uuid; x_direct := (r ->> 'expense_id')::uuid;
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where expense_id = x_direct and status = 'posted' and funding_class = 'donor_direct' and linked_kind = 'donation' and linked_payment_id = pay and linked_party_name = 'Dev Donor'), 1, 'donor-direct expense links to its donation');
  select bank_paise into bank1 from parbon.v_committee_balances;
  perform pg_temp.assert_eq(bank1, bank0, 'donor-direct expense leaves committee Bank unchanged');
  perform pg_temp.expect_fail(format($f$select parbon.correct_posted_record('paid_expense', %L, '{"amount_paise": 1}', 'try')$f$, x_direct),
    'a direct expense is corrected through its contribution', 'donation');
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where expense_id = x_direct and linked_kind = 'donation'), 1, 'auditor sees the confirmed linked contribution');

  -- ------------------------------------------------ correct a settlement: effective once, history preserved
  perform pg_temp.as_user('sub-tre');
  select coalesce(sum(signed_amount_paise), 0) into eff from parbon.v_expense_records where is_effective;
  correction := parbon.correct_posted_record('paid_expense', x_lo, jsonb_build_object('amount_paise', 150000), 'Paid less than claimed');
  perform pg_temp.assert_eq((select coalesce(sum(signed_amount_paise), 0) from parbon.v_expense_records where is_effective), eff - 199999 + 150000, 'a correction replaces the amount exactly once');
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where expense_id = x_lo and reversed_by_id is not null and not is_effective), 1, 'the original is marked reversed');
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where expense_id = (correction ->> 'replacement_id')::uuid and entry_kind = 'replacement' and is_effective and correction_reason = 'Paid less than claimed'), 1, 'the replacement is effective and carries the reason');
  perform pg_temp.assert_eq((select jsonb_array_length(attachments) from parbon.v_expense_records where expense_id = (correction ->> 'replacement_id')::uuid), 1, 'the replacement keeps the original evidence');
  perform pg_temp.assert_eq((select settled_amount_paise from parbon.v_reimbursement_requests where claim_id = claim_lo), 150000, 'the claim shows the current effective settlement');
  perform pg_temp.assert_eq((select claimed_amount_paise from parbon.v_reimbursement_requests where claim_id = claim_lo), 199999, 'the claim keeps its original claimed amount');
  perform pg_temp.expect_fail(format($f$select parbon.correct_posted_record('paid_expense', %L, '{"amount_paise": 1}', 'again')$f$, x_lo),
    'an already corrected expense cannot be corrected again', 'already');

  -- ------------------------------------------------ closed events are read-only for every command
  perform pg_temp.assert_eq((select count(*) from parbon.v_queue_reimbursements), 1, 'one resubmitted claim is still open');
  perform pg_temp.expect_fail(format($f$select parbon.close_event(%L)$f$, e1), 'an event with an open claim cannot close', 'unresolved');
  perform parbon.reject_claim(claim_ret, 'Cleaning up for the close test');
  perform parbon.close_event(e1, 'season over');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.expect_fail(format($f$select parbon.submit_claim(%L, %L, date '2026-10-10', 1000, %L)$f$, c_vendor, cat1, pg_temp.file('late', 'bill')),
    'a closed event refuses new claims', 'closed');
  perform pg_temp.expect_fail(format($f$select parbon.record_expense(%L, %L, 1000, date '2026-10-10', 'volunteer_cash', null, null, null, null, %L)$f$,
    cat1, c_vendor, jsonb_build_array(pg_temp.file('late-2', 'payment_proof'))), 'a closed event refuses new vendor payments', 'closed');
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.expect_fail(format($f$select parbon.correct_posted_record('paid_expense', %L, '{"amount_paise": 1}', 'late')$f$, x_own),
    'a closed event refuses corrections', 'closed');
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where event_id = e1), (select count(*) from parbon.paid_expenses), 'closed-event records stay readable');
end $$;

rollback;
