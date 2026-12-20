-- =============================================================================
-- Parbon v1 / 017_acceptance_tests.sql
-- Developer acceptance checks (handoff section 5). SAFE TO RUN: everything happens
-- inside one transaction that is ROLLED BACK at the end, so no data is kept.
-- Run on an empty, freshly migrated database (it bootstraps a test Treasurer).
-- Output: one NOTICE "PASS ..." per check; any failure raises an exception.
-- Run as the database owner (psql or the Supabase SQL editor).
-- =============================================================================
begin;

create function pg_temp.assert_eq(p_actual bigint, p_expected bigint, p_label text) returns void
language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'FAIL % : expected %, got %', p_label, p_expected, p_actual;
  end if;
  raise notice 'PASS %', p_label;
end $$;

-- Runs p_sql inside a sub-transaction and requires it to fail (optionally with a message fragment).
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

do $$
declare
  r jsonb; v_tre uuid; v_vol uuid; v_aud uuid;
  c_vol uuid; c_aud uuid; c_donor uuid; c_vendor uuid; c_vendor2 uuid; c_sponsor uuid;
  e1 uuid; e2 uuid; p1 uuid; cat1 uuid; cat2 uuid; cat_other uuid;
  claim_a uuid; claim_b uuid; promise uuid; pay uuid; exp uuid; xfer uuid;
  bank0 bigint; bank1 bigint; n bigint;
  bill jsonb := jsonb_build_object('storage_key','bill-a','original_filename','a.pdf','mime_type','application/pdf','size_bytes',100);
  proof jsonb;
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
  cat1 := (parbon.add_child_category(p1, 'Lights', 1000000) ->> 'child_category_id')::uuid;
  cat2 := (parbon.add_child_category(p1, 'Flowers', null) ->> 'child_category_id')::uuid;   -- unallocated
  perform parbon.activate_event(e1);
  perform parbon.enter_starting_balances(5000000, 0, date '2026-01-01', v_tre);
  select bank_paise into bank0 from parbon.v_committee_balances;
  perform pg_temp.assert_eq(bank0, 5000000, 'opening bank is Rs 50,000');

  -- ------------------------------------------------ 1. Rs 1,999 vs Rs 2,000 claims
  perform pg_temp.as_user('sub-vol');
  r := parbon.submit_claim(c_vendor, cat1, date '2026-10-02', 199900, bill);
  claim_a := (r ->> 'claim_id')::uuid;
  perform pg_temp.assert_eq((r ->> 'approval_type_required' = 'automatic')::int, 1, 'Rs 1,999 qualifies automatically');
  r := parbon.submit_claim(c_vendor, cat2, date '2026-10-02', 200000, jsonb_set(bill, '{storage_key}', '"bill-b"'));
  claim_b := (r ->> 'claim_id')::uuid;
  perform pg_temp.assert_eq((r ->> 'approval_type_required' = 'explicit_treasurer_approval')::int, 1, 'Rs 2,000 needs explicit approval');
  perform pg_temp.as_user('sub-tre');
  select bank_paise into bank1 from parbon.v_committee_balances;
  perform pg_temp.assert_eq(bank1, bank0, 'submitting claims changes no balance');

  perform pg_temp.expect_fail(format($f$select parbon.settle_claim(%L, 'committee_bank', 'upi', date '2026-10-03', false, 'UPI-B')$f$, claim_b),
    'Rs 2,000 claim cannot settle without approval', 'explicit');
  perform parbon.settle_claim(claim_a, 'committee_bank', 'upi', date '2026-10-03', false, 'UPI-A', null, 'screenshot unavailable', 'settle-a');
  perform parbon.settle_claim(claim_a, 'committee_bank', 'upi', date '2026-10-03', false, 'UPI-A', null, 'screenshot unavailable', 'settle-a');   -- retry, same key
  perform pg_temp.expect_fail(format($f$select parbon.settle_claim(%L, 'committee_bank', 'upi', date '2026-10-04', false, 'UPI-A2')$f$, claim_a),
    'second settlement of the same claim is rejected', 'already settled');
  perform parbon.settle_claim(claim_b, 'committee_bank', 'upi', date '2026-10-03', true, 'UPI-B', null, 'screenshot unavailable');
  select count(*) into n from parbon.paid_expenses where reimbursement_request_id in (claim_a, claim_b);
  perform pg_temp.assert_eq(n, 2, 'retry produced one effective payment per claim');
  select bank_paise into bank1 from parbon.v_committee_balances;
  perform pg_temp.assert_eq(bank1, bank0 - 399900, 'settlement reduces Bank by both claims');

  -- ------------------------------------------ 2. Rs 5,000 promise, Rs 3,000 paid to the decor vendor
  perform pg_temp.as_user('sub-vol');
  promise := (parbon.create_donation_promise(e1, c_donor, 500000, date '2026-10-02') ->> 'promise_id')::uuid;
  proof := jsonb_build_array(jsonb_build_object('storage_key','proof-1','original_filename','p.jpg','mime_type','image/jpeg',
                                                 'size_bytes',10,'file_kind','payment_proof'));
  select bank_paise into bank0 from parbon.v_committee_balances;
  r := parbon.record_donation(c_donor, 300000, date '2026-10-05', 'vendor', null, null, promise, 'GP-123', c_vendor, cat1, null, proof);
  pay := (r ->> 'payment_id')::uuid; exp := (r ->> 'expense_id')::uuid;
  perform pg_temp.assert_eq((r ->> 'status' = 'pending')::int, 1, 'volunteer vendor-direct donation awaits verification');
  perform pg_temp.assert_eq((select net_fulfilled_paise from parbon.v_donation_promise_balances where promise_id = promise), 0,
    'pending receipt excluded from fulfilment');
  perform pg_temp.as_user('sub-tre');
  perform parbon.verify_receipt('donation', pay);
  perform pg_temp.assert_eq((select net_fulfilled_paise from parbon.v_donation_promise_balances where promise_id = promise), 300000, 'fulfilment Rs 3,000');
  perform pg_temp.assert_eq((select open_paise from parbon.v_donation_promise_balances where promise_id = promise), 200000, 'outstanding Rs 2,000');
  perform pg_temp.assert_eq((select actual_paise from parbon.v_budget_vs_actual where child_category_id = cat1), 199900 + 300000, 'expense Rs 3,000 recorded in category');
  select bank_paise into bank1 from parbon.v_committee_balances;
  perform pg_temp.assert_eq(bank1, bank0, 'vendor-direct donation leaves Bank unchanged');

  -- ------------------------------ 3. Volunteer collects Rs 5,000 cash, spends verified Rs 1,000, hands over
  perform pg_temp.as_user('sub-vol');
  perform parbon.record_donation(c_donor, 500000, date '2026-10-06', 'committee', 'cash', e1);
  r := parbon.record_expense(cat1, c_vendor, 100000, date '2026-10-07', 'volunteer_cash', null, null, 'tape', null,
          jsonb_build_array(jsonb_build_object('storage_key','proof-2','original_filename','p2.jpg','mime_type','image/jpeg','size_bytes',10,'file_kind','payment_proof')));
  exp := (r ->> 'expense_id')::uuid;
  perform pg_temp.assert_eq((r ->> 'status' = 'pending')::int, 1, 'volunteer cash expense is pending');
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.assert_eq((select custody_paise from parbon.v_cash_by_holder where holder_user_id = v_vol), 500000, 'custody counts cash receipts only (pending expense not yet deducted)');
  -- Since 026 a Treasurer cannot post a volunteer's handover; the volunteer submits and a Treasurer confirms.
  perform pg_temp.expect_fail(format($f$select parbon.post_transfer('upi_handover', date '2026-10-08', %L, 500000, null, 'U-0')$f$, v_vol),
    'a Treasurer cannot post a transfer from a volunteer''s cash', 'own custody');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.expect_fail($f$select parbon.submit_transfer('upi_handover', date '2026-10-08', null, 500000, 'U-0')$f$,
    'handover blocked while a vendor-expense verification is pending', 'pending');
  perform pg_temp.as_user('sub-tre');
  perform parbon.verify_volunteer_expense(exp);
  perform pg_temp.assert_eq((select custody_paise from parbon.v_cash_by_holder where holder_user_id = v_vol), 400000, 'Rs 4,000 remains in custody');
  select bank_paise into bank0 from parbon.v_committee_balances;
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.expect_fail($f$select parbon.submit_transfer('upi_handover', date '2026-10-08', null, 100000, 'U-1',
    jsonb_build_array(jsonb_build_object('storage_key','proof-u1','original_filename','u1.jpg','mime_type','image/jpeg','size_bytes',10,'file_kind','payment_proof')))$f$,
    'partial volunteer handover rejected', 'all the cash');
  xfer := (parbon.submit_transfer('upi_handover', date '2026-10-08', null, 400000, 'U-2',
    jsonb_build_array(jsonb_build_object('storage_key','proof-u2','original_filename','u2.jpg','mime_type','image/jpeg','size_bytes',10,'file_kind','payment_proof'))) ->> 'transfer_id')::uuid;
  perform pg_temp.as_user('sub-tre');
  perform parbon.confirm_transfer(xfer);
  select bank_paise into bank1 from parbon.v_committee_balances;
  perform pg_temp.assert_eq(bank1, bank0 + 400000, 'UPI handover credits Bank');
  perform pg_temp.assert_eq((select collections_paise from parbon.v_event_financial_summary where event_id = e1), 500000, 'income stays Rs 5,000');

  -- ---------------------------------- 5. correct a recorded Rs 500 payment to Rs 5,000
  perform pg_temp.as_user('sub-vol');
  r := parbon.record_donation(c_donor, 50000, date '2026-10-09', 'committee', 'cash', e1);
  pay := (r ->> 'payment_id')::uuid; promise := (r ->> 'promise_id')::uuid;
  perform pg_temp.as_user('sub-tre');
  perform parbon.correct_posted_record('donation_payment', pay, '{"amount_paise":500000}', 'typo in amount');
  perform pg_temp.assert_eq((select net_fulfilled_paise from parbon.v_donation_promise_balances where promise_id = promise), 500000, 'net payment is Rs 5,000 after correction');
  perform pg_temp.assert_eq((select promised_amount_paise from parbon.v_donation_promise_balances where promise_id = promise), 500000, 'automatic promise followed the correction');
  perform pg_temp.assert_eq((select open_paise from parbon.v_donation_promise_balances where promise_id = promise), 0, 'automatic promise leaves Rs 0 outstanding');
  select count(*) into n from parbon.donation_payments where donation_promise_id = promise;
  perform pg_temp.assert_eq(n, 3, 'original, reversal and replacement all retained');
  perform pg_temp.expect_fail(format($f$update parbon.donation_payments set amount_paise = 1 where id = %L$f$, pay),
    'posted amounts cannot be edited in place', 'immutable');
  perform pg_temp.expect_fail(format($f$delete from parbon.donation_payments where id = %L$f$, pay),
    'posted records cannot be deleted', 'never deleted');

  -- ---------------------------------- donation correction: automatic vs explicit promise (Rs 500 -> Rs 400)
  perform pg_temp.as_user('sub-vol');
  r := parbon.record_donation(c_donor, 50000, date '2026-10-09', 'committee', 'cash', e1);
  pay := (r ->> 'payment_id')::uuid; promise := (r ->> 'promise_id')::uuid;
  perform pg_temp.as_user('sub-tre');
  perform parbon.correct_posted_record('donation_payment', pay, '{"amount_paise":40000}', 'entered Rs 500, was Rs 400');
  perform pg_temp.assert_eq((select open_paise from parbon.v_donation_promise_balances where promise_id = promise), 0, 'automatic promise: Rs 400 paid, Rs 0 outstanding');
  perform pg_temp.assert_eq((select promised_amount_paise from parbon.v_donation_promise_balances where promise_id = promise), 40000, 'automatic promise adjusted to Rs 400');
  perform pg_temp.expect_fail(format($f$select parbon.correct_donation_promise(%L, 1000, 'no')$f$, promise), 'automatic promise cannot be corrected directly', 'correct the receipt');
  perform pg_temp.as_user('sub-vol');
  promise := (parbon.create_donation_promise(e1, c_donor, 50000, date '2026-10-09') ->> 'promise_id')::uuid;
  pay := (parbon.record_donation(c_donor, 50000, date '2026-10-09', 'committee', 'cash', null, promise) ->> 'payment_id')::uuid;
  perform pg_temp.as_user('sub-tre');
  perform parbon.correct_posted_record('donation_payment', pay, '{"amount_paise":40000}', 'entered Rs 500, was Rs 400');
  perform pg_temp.assert_eq((select open_paise from parbon.v_donation_promise_balances where promise_id = promise), 10000, 'explicit promise: Rs 100 outstanding');
  perform parbon.correct_donation_promise(promise, 40000, 'promise was entered wrongly');
  perform pg_temp.assert_eq((select open_paise from parbon.v_donation_promise_balances where promise_id = promise), 0, 'explicit promise corrected by its own audited action');
  perform pg_temp.assert_eq((select count(*) from parbon.change_history where entity_id = promise and action = 'promise_corrected'), 1, 'promise correction is audited');

  -- ---------------------------------- 8. opening setup twice
  perform pg_temp.expect_fail($f$select parbon.enter_starting_balances(1, 1, date '2026-01-01', (select id from parbon.app_users limit 1))$f$,
    'second opening setup rejected', 'already');
  select count(*) into n from parbon.starting_balances;
  perform pg_temp.assert_eq(n, 2, 'exactly one Bank and one Cash opening record');

  -- ---------------------------------- request-key retry semantics
  r := parbon.create_contact('Retry Rita', 'person', null, null, 'key-1');
  perform pg_temp.assert_eq((parbon.create_contact('Retry Rita', 'person', null, null, 'key-1') ->> 'contact_id' = r ->> 'contact_id')::int, 1, 'retry returns the prior result');
  perform pg_temp.expect_fail($f$select parbon.create_contact('Someone Else', 'person', null, null, 'key-1')$f$, 'key reuse with different inputs rejected', 'different inputs');

  -- ---------------------------------- 6. copy categories (fresh ids, NULL allocations) and failure rollback
  e2 := (parbon.copy_event(e1, 2027, 'Durga Puja 2027') ->> 'event_id')::uuid;
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_categories where event_id = e2), 2, 'copied both categories');
  perform pg_temp.assert_eq((select count(*) from parbon.v_budget_categories where event_id = e2 and planned_amount_paise is null), 2, 'copied allocations are NULL');
  perform pg_temp.assert_eq((select count(*) from parbon.budget_child_categories c join parbon.budget_parent_categories p on p.id = c.parent_category_id
                              where p.event_id = e2 and c.id in (cat1, cat2)), 0, 'copied categories have fresh ids');
  perform pg_temp.expect_fail($f$select parbon.copy_event((select id from parbon.events where name = 'Durga Puja 2026'), 1999, 'Broken Copy')$f$, 'invalid copy fails');
  perform pg_temp.assert_eq((select count(*) from parbon.events where name = 'Broken Copy'), 0, 'failed copy leaves no event behind');
  cat_other := (select child_category_id from parbon.v_budget_categories where event_id = e2 limit 1);

  -- ---------------------------------- 9. cheque / cross-event category
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.expect_fail(format($f$select parbon.record_donation(%L, 1000, date '2026-10-10', 'committee', 'cheque', %L)$f$, c_donor, e1),
    'cheque rejected', 'cheque');
  perform pg_temp.expect_fail(format($f$select parbon.submit_claim(%L, %L, date '2026-10-10', 1000, '{"storage_key":"bx","original_filename":"x.pdf","mime_type":"application/pdf","size_bytes":1}')$f$, c_vendor, cat_other),
    'claim in another event''s category rejected');

  -- ---------------------------------- 7. member / auditor view
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.assert_eq((select count(*) from parbon.v_committee_balances), 1, 'auditor sees aggregate balances');
  perform pg_temp.assert_eq((select count(*) from parbon.v_cash_by_holder), 0, 'auditor cannot see individual custody');
  perform pg_temp.expect_fail($f$select parbon.settle_claim(gen_random_uuid(), 'committee_bank', 'upi', date '2026-10-10')$f$, 'auditor cannot run commands', 'role');

  -- ---------------------------------- Treasurer own reimbursement: record-as-settled, proof upfront, no queue
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.expect_fail(format($f$select parbon.submit_claim(%L, %L, date '2026-10-10', 50000, '{"storage_key":"bt0","original_filename":"t.pdf","mime_type":"application/pdf","size_bytes":1}')$f$, c_vendor, cat1),
    'Treasurer cannot enter the approval queue', 'role');
  perform pg_temp.expect_fail(format($f$select parbon.record_own_reimbursement(%L, %L, date '2026-10-10', 250000,
      '{"storage_key":"bt1","original_filename":"t.pdf","mime_type":"application/pdf","size_bytes":1}', null, 'committee_bank', 'upi', date '2026-10-11', 'JUST-A-REF')$f$, c_vendor, cat1),
    'own reimbursement without payment proof rejected', 'proof');
  perform pg_temp.expect_fail(format($f$select parbon.record_own_reimbursement(%L, %L, date '2026-10-10', 250000,
      '{"storage_key":"bt2","original_filename":"t.pdf","mime_type":"application/pdf","size_bytes":1}',
      '{"storage_key":"bt3","original_filename":"bill.pdf","mime_type":"application/pdf","size_bytes":1,"file_kind":"bill"}',
      'committee_bank', 'upi', date '2026-10-11')$f$, c_vendor, cat1),
    'a bill cannot be relabelled as payment proof', 'bill');
  select bank_paise into bank0 from parbon.v_committee_balances;
  r := parbon.record_own_reimbursement(c_vendor, cat1, date '2026-10-10', 250000,
        jsonb_set(bill, '{storage_key}', '"bill-t"'),
        jsonb_build_object('storage_key','proof-4','original_filename','t.jpg','mime_type','image/jpeg','size_bytes',10),
        'committee_bank', 'upi', date '2026-10-11');
  perform pg_temp.assert_eq((select (status = 'settled')::int from parbon.reimbursement_requests where id = (r ->> 'claim_id')::uuid), 1,
    'Rs 2,500 own reimbursement recorded as settled with no approval step');
  select bank_paise into bank1 from parbon.v_committee_balances;
  perform pg_temp.assert_eq(bank1, bank0 - 250000, 'own reimbursement paid from Bank in the same operation');
  perform pg_temp.assert_eq((select count(*) from parbon.v_queue_reimbursements), 0, 'reimbursement queue holds only volunteer claims awaiting settlement');
  perform parbon.correct_posted_record('paid_expense', (r ->> 'expense_id')::uuid, '{"amount_paise":240000}', 'amount was Rs 2,400');
  perform pg_temp.assert_eq((select jsonb_array_length(settlement_attachments) from parbon.v_reimbursement_requests where claim_id = (r ->> 'claim_id')::uuid), 1,
    'payment proof still shown on the settled claim after a correction');
  perform pg_temp.assert_eq((select settled_amount_paise from parbon.v_reimbursement_requests where claim_id = (r ->> 'claim_id')::uuid), 240000, 'settled claim shows the corrected amount');

  -- ---------------------------------- payment proof is mandatory in the vendor-payment flows
  perform pg_temp.expect_fail(format($f$select parbon.record_expense(%L, %L, 1000, date '2026-10-12', 'committee_bank', 'upi', 'REF-ONLY')$f$, cat1, c_vendor),
    'Treasurer direct expense without proof rejected', 'proof');
  perform pg_temp.expect_fail(format($f$select parbon.record_expense(%L, %L, 1000, date '2026-10-12', 'committee_bank', 'upi', null, null, 'trust me',
      '[{"storage_key":"bill-x","original_filename":"b.pdf","mime_type":"application/pdf","size_bytes":1,"file_kind":"bill"}]')$f$, cat1, c_vendor),
    'justification cannot replace payment proof', 'exception');
  perform pg_temp.expect_fail(format($f$select parbon.record_expense(%L, %L, 1000, date '2026-10-12', 'committee_bank', 'upi', null, null, null,
      '[{"storage_key":"bill-x","original_filename":"b.pdf","mime_type":"application/pdf","size_bytes":1,"file_kind":"bill"}]')$f$, cat1, c_vendor),
    'a vendor bill alone is not payment proof', 'proof');
  perform parbon.record_expense(cat1, c_vendor, 1000, date '2026-10-12', 'committee_bank', 'upi', null, null, null,
    jsonb_build_array(jsonb_build_object('storage_key','proof-5','original_filename','e.jpg','mime_type','image/jpeg','size_bytes',10,'file_kind','payment_proof')));
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.expect_fail(format($f$select parbon.record_expense(%L, %L, 1000, date '2026-10-12', 'volunteer_cash')$f$, cat1, c_vendor),
    'volunteer vendor expense cannot be submitted without a file', 'proof');
  perform pg_temp.expect_fail(format($f$select parbon.record_donation(%L, 1000, date '2026-10-12', 'vendor', null, %L, null, null, %L, %L, null,
      '[{"storage_key":"bill-y","original_filename":"b.pdf","mime_type":"application/pdf","size_bytes":1,"file_kind":"bill"}]')$f$, c_donor, e1, c_vendor, cat1),
    'volunteer vendor donation with only a bill rejected', 'proof');

  -- sponsor pays Rs 20,000 straight to the decor vendor (Rs 30,000 pledge)
  perform pg_temp.as_user('sub-tre');
  c_sponsor := (parbon.create_contact('Big Sponsor', 'organisation') ->> 'contact_id')::uuid;
  promise := (parbon.create_sponsorship_promise(e1, c_sponsor, 3000000, date '2026-10-12') ->> 'promise_id')::uuid;
  select bank_paise into bank0 from parbon.v_committee_balances;
  perform pg_temp.expect_fail(format($f$select parbon.record_sponsorship_payment(%L, 2000000, date '2026-10-12', 'vendor', null, null, %L, null, %L, %L, 'justified')$f$, c_sponsor, promise, c_vendor, cat1),
    'sponsor-paid vendor expense cannot be posted on a justification alone', 'exception');
  perform parbon.record_sponsorship_payment(c_sponsor, 2000000, date '2026-10-12', 'vendor', null, null, promise, null, c_vendor, cat1, null,
    jsonb_build_array(jsonb_build_object('storage_key','proof-6','original_filename','s.jpg','mime_type','image/jpeg','size_bytes',10,'file_kind','sponsor_proof')));
  perform pg_temp.assert_eq((select open_paise from parbon.v_sponsorship_promise_balances where promise_id = promise), 1000000, 'Rs 30,000 pledge drops to Rs 10,000 outstanding');
  select bank_paise into bank1 from parbon.v_committee_balances;
  perform pg_temp.assert_eq(bank1, bank0, 'sponsor-direct payment leaves Bank unchanged');

  -- ---------------------------------- declaration / confirmation trail and evidence access
  perform pg_temp.assert_eq((select (count(*) > 0)::int from parbon.change_history where action = 'vendor_payment_declared'), 1, 'volunteer declaration recorded');
  perform pg_temp.assert_eq((select (count(*) > 0)::int from parbon.change_history where action = 'vendor_payment_confirmed'), 1, 'Treasurer confirmation recorded');
  perform pg_temp.expect_fail($f$select parbon.update_setting('approval_threshold_paise', '1')$f$, 'the Rs 2,000 threshold is not an editable setting', 'unsupported');
  perform parbon.get_file_access((select id from parbon.supporting_files limit 1), 'sub-tre');
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.expect_fail($f$select parbon.get_file_access((select id from parbon.supporting_files limit 1), 'sub-aud')$f$, 'auditor cannot open evidence', 'not allowed');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_eq((select count(*) from parbon.v_supporting_files where created_by_user_id <> v_vol), 0, 'volunteer sees only their own evidence');

  -- ---------------------------------- 4. close with a pending payment
  perform pg_temp.as_user('sub-vol');
  r := parbon.record_donation(c_donor, 25000, date '2026-10-11', 'committee', 'upi', e1, null, 'UPI-PENDING', null, null, null,
         jsonb_build_array(jsonb_build_object('storage_key','proof-3','original_filename','u.jpg','mime_type','image/jpeg','size_bytes',10,'file_kind','payment_proof')));
  pay := (r ->> 'payment_id')::uuid;
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.expect_fail(format($f$select parbon.close_event(%L)$f$, e1), 'close fails with a pending payment', 'unresolved');
  perform parbon.verify_receipt('donation', pay);
  select collections_paise into n from parbon.v_event_financial_summary where event_id = e1;
  perform parbon.close_event(e1, 'season over');
  perform pg_temp.assert_eq((select collections_paise from parbon.v_event_financial_summary where event_id = e1), n, 'closing does not repost income');
  perform pg_temp.assert_eq((select sum(cancelled_paise)::bigint from parbon.v_donation_promise_balances where event_id = e1), 200000, 'open pledge cancelled on close');
  perform pg_temp.assert_eq((select custody_paise from parbon.v_cash_by_holder where holder_user_id = v_vol), 580000, 'volunteer cash carries forward');

  -- ---------------------------------- closed-event correction
  perform pg_temp.expect_fail(format($f$select parbon.correct_posted_record('donation_payment', %L, '{"amount_paise":1}', 'late fix')$f$, pay),
    'closed-event correction rejected', 'active');

  raise notice 'ALL ACCEPTANCE CHECKS PASSED';
end $$;

rollback;   -- nothing from this script is kept
