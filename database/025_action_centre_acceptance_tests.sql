-- =============================================================================
-- Parbon v1 / 025_action_centre_acceptance_tests.sql
-- Acceptance checks for the Action Centre module (migration 024).
-- SAFE TO RUN: everything happens inside one transaction that is ROLLED BACK at the end.
-- Run on an empty, freshly migrated database (001-020, 022, 024). It bootstraps its own Treasurer, so on a database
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

create function pg_temp.as_user(p_subject text) returns void
language sql as $$ select set_config('parbon.auth_subject', p_subject, true) $$;

create function pg_temp.file(p_key text, p_kind text) returns jsonb
language sql as $$
  select jsonb_build_object('storage_key', p_key, 'original_filename', p_key || '.jpg', 'mime_type', 'image/jpeg',
                            'size_bytes', 10, 'file_kind', p_kind) $$;

do $$
declare
  r jsonb; v_tre uuid; v_vol uuid; v_aud uuid;
  c_vol uuid; c_aud uuid; c_donor uuid; c_vendor uuid; c_spon uuid;
  e1 uuid; p1 uuid; cat1 uuid; promise uuid; spromise uuid;
  claim_a uuid; claim_b uuid; pay_direct uuid; x_direct uuid; x_vendor uuid; pay_spon uuid; pay_committee uuid;
begin
  -- ---------------------------------------------------------------- setup
  v_tre := parbon.bootstrap_first_treasurer('sub-tre', 'Tia Treasurer', null);
  perform pg_temp.as_user('sub-tre');
  c_vol    := (parbon.create_contact('Vinod Volunteer') ->> 'contact_id')::uuid;
  c_aud    := (parbon.create_contact('Asha Auditor') ->> 'contact_id')::uuid;
  c_donor  := (parbon.create_contact('Dev Donor') ->> 'contact_id')::uuid;
  c_spon   := (parbon.create_contact('Sona Sponsor') ->> 'contact_id')::uuid;
  c_vendor := (parbon.create_contact('Decor Vendor', 'organisation') ->> 'contact_id')::uuid;
  v_vol := (parbon.create_user('sub-vol', c_vol, 'volunteer') ->> 'user_id')::uuid;
  v_aud := (parbon.create_user('sub-aud', c_aud, 'member_auditor') ->> 'user_id')::uuid;
  e1 := (parbon.create_event(2026, 'Durga Puja 2026', date '2026-10-01') ->> 'event_id')::uuid;
  p1 := (parbon.add_parent_category(e1, 'Decor') ->> 'parent_category_id')::uuid;
  cat1 := (parbon.add_child_category(p1, 'Lights', 5000000) ->> 'child_category_id')::uuid;
  perform parbon.activate_event(e1);
  perform parbon.enter_starting_balances(50000000, 0, date '2026-01-01', v_tre);
  promise  := (parbon.create_donation_promise(e1, c_donor, 400000, date '2026-10-09') ->> 'promise_id')::uuid;
  spromise := (parbon.create_sponsorship_promise(e1, c_spon, 900000, date '2026-10-09') ->> 'promise_id')::uuid;
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where event_id = e1 and item_kind not like 'budget_exception%'), 0, 'a new event has an empty queue');

  -- ------------------------------------------------ one piece of work is one queue row
  perform pg_temp.as_user('sub-vol');
  r := parbon.record_donation(c_donor, 300000, date '2026-10-09', 'vendor', null, null, promise, 'GP-9', c_vendor, cat1, null,
         jsonb_build_array(pg_temp.file('direct-proof', 'payment_proof')));
  pay_direct := (r ->> 'payment_id')::uuid;
  x_direct := (select paid_expense_id from parbon.donation_payments where id = pay_direct);
  perform pg_temp.assert_eq((select count(*) from parbon.paid_expenses where id = x_direct and status = 'pending'), 1, 'a volunteer''s donor-direct payment also stores a pending expense');
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where entity_id = pay_direct and item_kind = 'unverified_donation'), 1, 'the donor-direct payment is in the queue once');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where entity_id = x_direct), 0, 'its linked expense is not queued a second time');

  perform pg_temp.as_user('sub-vol');
  r := parbon.record_sponsorship_payment(c_spon, 500000, date '2026-10-10', 'vendor', null, e1, spromise, 'SP-1', c_vendor, cat1, null,
         jsonb_build_array(pg_temp.file('spon-proof', 'payment_proof')));
  pay_spon := (r ->> 'payment_id')::uuid;
  perform pg_temp.assert_eq((select count(*) from parbon.paid_expenses where id = (select paid_expense_id from parbon.sponsorship_payments where id = pay_spon) and status = 'pending'), 1, 'a sponsor-direct payment also stores a pending expense');
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where entity_id = pay_spon and item_kind = 'unverified_sponsorship'), 1, 'the sponsor-direct payment is in the queue once');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where entity_id = (select paid_expense_id from parbon.sponsorship_payments where id = pay_spon)), 0, 'its linked expense is not queued a second time');

  -- a plain vendor payment is still queued as an expense
  perform pg_temp.as_user('sub-vol');
  r := parbon.record_expense(cat1, c_vendor, 120000, date '2026-10-05', 'volunteer_cash', null, null, null, null,
         jsonb_build_array(pg_temp.file('vol-proof', 'payment_proof')));
  x_vendor := (r ->> 'expense_id')::uuid;
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where entity_id = x_vendor and item_kind = 'unverified_expense'), 1, 'a plain vendor payment is queued as an expense');

  -- reimbursement claims: one row each, and a returned claim leaves the queue
  perform pg_temp.as_user('sub-vol');
  claim_a := (parbon.submit_claim(c_vendor, cat1, date '2026-10-02', 100000, pg_temp.file('bill-a', 'bill')) ->> 'claim_id')::uuid;
  claim_b := (parbon.submit_claim(c_vendor, cat1, date '2026-10-02', 250000, pg_temp.file('bill-b', 'bill')) ->> 'claim_id')::uuid;
  perform pg_temp.as_user('sub-tre');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where item_kind = 'claim_awaiting_settlement' and event_id = e1), 2, 'both claims are queued');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where event_id = e1 and item_kind like 'unverified_%' or item_kind = 'claim_awaiting_settlement' and event_id = e1), 5, 'five pieces of work give five queue rows');
  perform parbon.return_claim(claim_a, 'Bill is blurred');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where entity_id = claim_a), 0, 'a returned claim leaves the Treasurer queue');

  -- ------------------------------------------------ the volunteer sees their own outcomes with reasons
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_eq((select count(*) from parbon.v_reimbursement_requests where claim_id = claim_a and status = 'returned' and last_decision_reason = 'Bill is blurred'), 1, 'a volunteer sees the return reason on their claim');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue), 0, 'a volunteer cannot read the Treasurer queue');
  perform pg_temp.as_user('sub-tre');
  perform parbon.reject_pending_record('expense', x_vendor, 'Amount does not match the proof');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where expense_id = x_vendor and status = 'rejected' and rejection_reason = 'Amount does not match the proof' and recorded_by_name is not null), 1, 'a volunteer sees the rejection reason on their own vendor payment');
  perform pg_temp.assert_eq((select count(*) from parbon.v_donation_payments where payment_id = pay_direct and status = 'pending' and recorded_by_name is not null), 1, 'a volunteer sees their own pending donation');

  -- ------------------------------------------------ verification posts both rows together and clears the queue
  perform pg_temp.as_user('sub-tre');
  perform parbon.verify_receipt('donation', pay_direct, null, null, null);
  perform pg_temp.assert_eq((select count(*) from parbon.paid_expenses where id = x_direct and status = 'posted'), 1, 'verifying the payment posts its expense');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where entity_id in (pay_direct, x_direct)), 0, 'a verified direct payment leaves the queue');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where event_id = e1 and item_kind like 'unverified_%'), 1, 'only the sponsorship payment still waits for verification');

  -- ------------------------------------------------ evidence exceptions are listed once, with a reason
  pay_committee := (parbon.record_donation(c_donor, 100000, date '2026-10-11', 'committee', 'upi', e1, promise, 'GP-10', null, null, 'Bank statement checked', null) ->> 'payment_id')::uuid;
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where item_kind = 'evidence_exception' and entity_id = pay_committee), 1, 'a payment posted without evidence is listed once');


  -- ------------------------------------------------ a corrected payment is one exception, not two
  perform parbon.correct_posted_record('donation_payment', pay_committee, jsonb_build_object('amount_paise', 80000), 'Entered too much');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where item_kind = 'evidence_exception' and entity_id in (select id from parbon.donation_payments where donation_promise_id = promise and evidence_exception_reason is not null)), 1, 'a corrected donation with an evidence exception is listed once');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where item_kind = 'evidence_exception' and entity_id = pay_committee), 0, 'the reversed original is not listed');
  perform pg_temp.assert_eq((select amount_paise from parbon.v_treasurer_action_queue where item_kind = 'evidence_exception' and entity_id in (select id from parbon.donation_payments where replaces_id = pay_committee)), 80000, 'the listed exception is the corrected amount');
  r := parbon.record_sponsorship_payment(c_spon, 200000, date '2026-10-12', 'committee', 'upi', e1, spromise, 'SP-2', null, null, 'Statement checked', null);
  perform parbon.correct_posted_record('sponsorship_payment', (r ->> 'payment_id')::uuid, jsonb_build_object('amount_paise', 150000), 'Entered too much');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue where item_kind = 'evidence_exception' and entity_id in (select id from parbon.sponsorship_payments where event_id = e1 and evidence_exception_reason is not null and payment_reference = 'SP-2')), 1, 'a corrected sponsorship with an evidence exception is listed once');

  -- ------------------------------------------------ auditors see no queue and no pending records of others
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.assert_eq((select count(*) from parbon.v_treasurer_action_queue), 0, 'an auditor cannot read the Treasurer queue');
  perform pg_temp.assert_eq((select count(*) from parbon.v_expense_records where status = 'pending'), 0, 'an auditor sees no pending vendor payments');
  perform pg_temp.assert_eq((select count(*) from parbon.v_donation_payments where status = 'pending'), 0, 'an auditor sees no pending donations');
  perform pg_temp.as_user('sub-tre');
end $$;

rollback;
