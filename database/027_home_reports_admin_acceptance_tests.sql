-- =============================================================================
-- Parbon v1 / 027_home_reports_admin_acceptance_tests.sql
-- Acceptance checks for Home transfers, Reports and Administration (migration 026).
-- SAFE TO RUN: everything happens inside one transaction that is ROLLED BACK at the end.
-- Run on an empty, freshly migrated database (001-020, 022, 024, 026). It bootstraps its own Treasurer, so on a
-- database that already has one it stops with "Parbon has already been bootstrapped": use a scratch database.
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

-- As the real application role (grants apply), not the table owner.
create function pg_temp.as_app(p_subject text) returns void
language plpgsql as $$ begin perform set_config('parbon.auth_subject', p_subject, true); execute 'set local role parbon_app'; end $$;
create function pg_temp.as_owner() returns void
language plpgsql as $$ begin execute 'reset role'; end $$;

create function pg_temp.file(p_key text, p_kind text) returns jsonb
language sql as $$
  select jsonb_build_object('storage_key', p_key, 'original_filename', p_key || '.jpg', 'mime_type', 'image/jpeg',
                            'size_bytes', 10, 'file_kind', p_kind) $$;

-- Expect a command to fail (any error) and say so.
create function pg_temp.assert_fails(p_sql text, p_label text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    raise notice 'PASS % (%)', p_label, left(sqlerrm, 90);
    return;
  end;
  raise exception 'FAIL % : expected an error', p_label;
end $$;

do $$
declare
  r jsonb; v_t1 uuid; v_t2 uuid; v_t3 uuid; v_vol uuid; v_vol2 uuid; v_aud uuid;
  c_t2 uuid; c_t3 uuid; c_vol uuid; c_vol2 uuid; c_aud uuid; c_donor uuid; c_vendor uuid; c_new uuid;
  e1 uuid; p1 uuid; cat1 uuid; promise uuid; pay uuid; tr uuid; tr2 uuid; tr3 uuid; x uuid;
  v_total bigint; v_contrib bigint; v_bank bigint;
begin
  -- ---------------------------------------------------------------- setup
  v_t1 := parbon.bootstrap_first_treasurer('sub-t1', 'Tia Treasurer', null);
  perform pg_temp.as_user('sub-t1');
  c_t2 := (parbon.create_contact('Tom Treasurer') ->> 'contact_id')::uuid;
  c_t3 := (parbon.create_contact('Tara Treasurer') ->> 'contact_id')::uuid;
  c_vol := (parbon.create_contact('Vinod Volunteer') ->> 'contact_id')::uuid;
  c_vol2 := (parbon.create_contact('Vani Volunteer') ->> 'contact_id')::uuid;
  c_aud := (parbon.create_contact('Asha Auditor') ->> 'contact_id')::uuid;
  c_donor := (parbon.create_contact('Dev Donor') ->> 'contact_id')::uuid;
  c_vendor := (parbon.create_contact('Decor Vendor', 'organisation') ->> 'contact_id')::uuid;
  v_t2 := (parbon.create_user('sub-t2', c_t2, 'treasurer_admin') ->> 'user_id')::uuid;
  v_t3 := (parbon.create_user('sub-t3', c_t3, 'treasurer_admin') ->> 'user_id')::uuid;
  v_vol := (parbon.create_user('sub-vol', c_vol, 'volunteer') ->> 'user_id')::uuid;
  v_vol2 := (parbon.create_user('sub-vol2', c_vol2, 'volunteer') ->> 'user_id')::uuid;
  v_aud := (parbon.create_user('sub-aud', c_aud, 'member_auditor') ->> 'user_id')::uuid;
  e1 := (parbon.create_event(2026, 'Durga Puja 2026', date '2026-10-01') ->> 'event_id')::uuid;
  p1 := (parbon.add_parent_category(e1, 'Decor') ->> 'parent_category_id')::uuid;
  cat1 := (parbon.add_child_category(p1, 'Lights', 5000000) ->> 'child_category_id')::uuid;
  perform parbon.activate_event(e1);
  perform parbon.enter_starting_balances(5000000, 0, date '2026-01-01', v_t1);
  promise := (parbon.create_donation_promise(e1, c_donor, 900000, date '2026-10-09') ->> 'promise_id')::uuid;

  -- the volunteer collects Rs 1,000 cash; the Treasurer verifies it
  perform pg_temp.as_user('sub-vol');
  pay := (parbon.record_donation(c_donor, 100000, date '2026-10-09', 'committee', 'cash', e1, promise) ->> 'payment_id')::uuid;
  perform pg_temp.as_user('sub-t1');
  select total_committee_funds_paise into v_total from parbon.v_committee_balances;
  select contributions_paise into v_contrib from parbon.v_event_financial_summary where event_id = e1;

  -- ---------------------------------------------------------------- custody read model
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_eq((select has_cash::int from parbon.v_my_cash_custody), 1, 'a volunteer learns only that they hold cash');
  perform pg_temp.assert_eq((select (custody_paise is null)::int from parbon.v_my_cash_custody), 1, 'the volunteer''s amount is not exposed');
  perform pg_temp.assert_eq((select count(*) from parbon.v_my_cash_custody), 1, 'only one custody row is returned to a volunteer');
  perform pg_temp.assert_eq((select count(*) from parbon.v_cash_by_holder), 0, 'a volunteer still cannot read per-holder custody');
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.assert_eq((select count(*) from parbon.v_my_cash_custody), 0, 'an auditor has no custody row');

  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_eq((select count(*) from parbon.v_transfer_recipients), 3, 'a volunteer can list the three active Treasurers');
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.assert_eq((select count(*) from parbon.v_transfer_recipients), 0, 'an auditor cannot list recipients');

  -- ---------------------------------------------------------------- submit (volunteer) - cash handover
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.assert_fails(format('select parbon.submit_transfer(%L, date %L, %L, 100000)', 'cash_handover', '2026-10-10', v_t2), 'an auditor cannot submit a transfer');
  perform pg_temp.as_user('sub-t1');
  perform pg_temp.assert_fails(format('select parbon.submit_transfer(%L, date %L, %L, 100000)', 'cash_handover', '2026-10-10', v_t2), 'a treasurer uses the deposit flow, not volunteer submission');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_fails(format('select parbon.submit_transfer(%L, date %L, %L, 100000)', 'bank_deposit', '2026-10-10', null), 'a volunteer cannot submit a bank deposit');
  perform pg_temp.assert_fails(format('select parbon.submit_transfer(%L, date %L, %L, 100000)', 'cash_handover', '2026-10-10', v_vol2), 'a handover must name a Treasurer');
  perform pg_temp.assert_fails(format('select parbon.submit_transfer(%L, date %L, %L, 90000)', 'cash_handover', '2026-10-10', v_t2), 'an amount below the full custody is refused');
  perform pg_temp.assert_fails(format('select parbon.submit_transfer(%L, date %L, %L, 110000)', 'cash_handover', '2026-10-10', v_t2), 'an amount above the custody is refused');
  r := parbon.submit_transfer('cash_handover', date '2026-10-10', v_t2, 100000);
  tr := (r ->> 'transfer_id')::uuid;
  perform pg_temp.assert_eq((r ->> 'amount_paise')::numeric, 100000, 'the full remaining custody is submitted');
  perform pg_temp.assert_eq((select count(*) from parbon.money_transfers where id = tr and status = 'pending'), 1, 'the submission is pending');
  perform pg_temp.assert_eq((select cash_paise from parbon.v_committee_balances), 100000, 'pending does not move the volunteer''s cash');
  perform pg_temp.assert_eq((select has_cash::int from parbon.v_my_cash_custody), 0, 'cash awaiting confirmation is reserved (not available)');
  perform pg_temp.assert_fails(format('select parbon.submit_transfer(%L, date %L, %L, 100000)', 'cash_handover', '2026-10-10', v_t2), 'a second open request is refused');
  perform pg_temp.assert_eq((select count(*) from parbon.v_money_transfers), 1, 'the volunteer sees their own transfer');
  perform pg_temp.as_user('sub-vol2');
  perform pg_temp.assert_eq((select count(*) from parbon.v_money_transfers), 0, 'another volunteer cannot see it');
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.assert_eq((select count(*) from parbon.v_money_transfers), 0, 'an auditor cannot see transfer history');
  perform pg_temp.as_user('sub-t1');
  perform pg_temp.assert_eq((select count(*) from parbon.v_money_transfers where status = 'pending'), 1, 'the Treasurer sees the pending transfer');
  perform pg_temp.assert_eq((select total_committee_funds_paise from parbon.v_committee_balances), v_total, 'pending leaves total committee funds unchanged');
  perform pg_temp.assert_eq((select cash_paise from parbon.v_committee_balances), 100000, 'pending leaves committee cash unchanged');

  -- close is blocked while a transfer is pending
  perform pg_temp.assert_fails(format('select parbon.close_event(%L)', e1), 'the event cannot close with a transfer pending');
  -- a pending row cannot be edited directly
  perform pg_temp.assert_fails(format('update parbon.money_transfers set amount_paise = 1 where id = %L', tr), 'a pending transfer cannot be edited');

  -- ---------------------------------------------------------------- confirm
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_fails(format('select parbon.confirm_transfer(%L)', tr), 'a volunteer cannot confirm');
  perform pg_temp.assert_fails(format('select parbon.reject_transfer(%L, %L)', tr, 'no'), 'a volunteer cannot reject');
  perform pg_temp.as_user('sub-t3');
  perform pg_temp.assert_fails(format('select parbon.confirm_transfer(%L)', tr), 'a Treasurer who is not the recipient (or Main) cannot confirm a cash handover');
  perform pg_temp.as_user('sub-t2');
  perform parbon.confirm_transfer(tr);
  perform pg_temp.assert_eq((select count(*) from parbon.money_transfers where id = tr and status = 'posted' and verified_by_user_id = v_t2), 1, 'the receiving Treasurer confirms');
  perform pg_temp.as_user('sub-t1');
  perform pg_temp.assert_eq((select custody_paise from parbon.v_cash_by_holder where holder_user_id = v_vol), 0, 'the volunteer''s cash falls to zero');
  perform pg_temp.assert_eq((select custody_paise from parbon.v_cash_by_holder where holder_user_id = v_t2), 100000, 'the receiving Treasurer''s cash rises');
  perform pg_temp.assert_eq((select total_committee_funds_paise from parbon.v_committee_balances), v_total, 'a cash handover leaves total committee funds unchanged');
  perform pg_temp.assert_eq((select contributions_paise from parbon.v_event_financial_summary where event_id = e1), v_contrib, 'a transfer is not a contribution');
  perform pg_temp.assert_fails(format('select parbon.confirm_transfer(%L)', tr), 'a decided transfer cannot be confirmed again');
  perform pg_temp.assert_fails(format('update parbon.money_transfers set status = %L where id = %L', 'rejected', tr), 'a posted transfer is immutable');
  perform pg_temp.assert_eq((select count(*) from parbon.change_history where entity_id = tr and action in ('transfer_submitted','transfer_confirmed')), 2, 'submission and confirmation are audited');

  -- ---------------------------------------------------------------- electronic transfer, rejection, resubmission
  perform pg_temp.as_user('sub-vol');
  pay := (parbon.record_donation(c_donor, 250000, date '2026-10-11', 'committee', 'cash', e1, promise) ->> 'payment_id')::uuid;
  perform pg_temp.as_user('sub-t1');
  select total_committee_funds_paise, bank_paise into v_total, v_bank from parbon.v_committee_balances;
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_fails(format('select parbon.submit_transfer(%L, date %L, null, 250000, %L)', 'upi_handover', '2026-10-12', 'REF-1'), 'an electronic transfer needs payment proof');
  r := parbon.submit_transfer('upi_handover', date '2026-10-12', null, 250000, 'REF-1', jsonb_build_array(pg_temp.file('hand-proof-1', 'payment_proof')));
  tr2 := (r ->> 'transfer_id')::uuid;
  perform pg_temp.assert_eq((select count(*) from parbon.v_supporting_files where money_transfer_id = tr2), 1, 'the proof is attached to the transfer');
  perform pg_temp.as_user('sub-t1');
  perform pg_temp.assert_fails(format('select parbon.reject_transfer(%L, %L)', tr2, '  '), 'rejection needs a reason');
  perform parbon.reject_transfer(tr2, 'Amount not received in the bank');
  perform pg_temp.assert_eq((select count(*) from parbon.money_transfers where id = tr2 and status = 'rejected' and decision_reason = 'Amount not received in the bank'), 1, 'rejection stores the reason');
  perform pg_temp.assert_eq((select cash_paise from parbon.v_committee_balances), 350000 - 0, 'a rejected transfer moves nothing');
  perform pg_temp.assert_eq((select bank_paise from parbon.v_committee_balances), v_bank, 'a rejected transfer leaves Bank unchanged');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_eq((select count(*) from parbon.v_money_transfers where status = 'rejected' and decision_reason is not null), 1, 'the volunteer sees why it was rejected');
  r := parbon.submit_transfer('upi_handover', date '2026-10-12', null, 250000, 'REF-2', jsonb_build_array(pg_temp.file('hand-proof-2', 'payment_proof')));
  tr3 := (r ->> 'transfer_id')::uuid;
  perform pg_temp.assert_eq((select count(*) from parbon.money_transfers where id = tr3 and status = 'pending'), 1, 'after a rejection the volunteer can resubmit');

  -- cash collected AFTER submission: the genuine transfer is confirmed, the new cash stays with the volunteer
  perform pg_temp.as_user('sub-vol');
  x := (parbon.record_donation(c_donor, 50000, date '2026-10-12', 'committee', 'cash', e1, promise) ->> 'payment_id')::uuid;
  perform pg_temp.assert_fails(format('select parbon.submit_transfer(%L, date %L, null, 50000, %L, %L::jsonb)', 'upi_handover', '2026-10-12', 'REF-X',
    jsonb_build_array(pg_temp.file('hand-proof-x', 'payment_proof'))), 'a second request while one is pending is refused');
  perform pg_temp.assert_fails(format('select parbon.post_transfer(%L, date %L, %L, 250000)', 'bank_deposit', '2026-10-12', v_vol), 'immediate posting cannot duplicate a pending volunteer transfer');
  -- reserved cash cannot be spent: Rs 600 of expense against Rs 500 available (Rs 2,500 is reserved)
  r := parbon.record_expense(cat1, c_vendor, 60000, date '2026-10-12', 'volunteer_cash', 'cash', null, null, null, jsonb_build_array(pg_temp.file('exp-proof-r', 'payment_proof')));
  perform pg_temp.as_user('sub-t1');
  perform pg_temp.assert_fails(format('select parbon.verify_volunteer_expense(%L)', r ->> 'expense_id'), 'verifying an expense cannot use cash reserved by a pending transfer');
  perform parbon.reject_pending_record('expense', (r ->> 'expense_id')::uuid, 'Not enough free cash');
  perform pg_temp.as_user('sub-t1');
  select total_committee_funds_paise, bank_paise into v_total, v_bank from parbon.v_committee_balances;
  perform parbon.confirm_transfer(tr3);
  perform pg_temp.assert_eq((select bank_paise from parbon.v_committee_balances), v_bank + 250000, 'the submitted amount is confirmed although more cash was collected');
  perform pg_temp.assert_eq((select custody_paise from parbon.v_cash_by_holder where holder_user_id = v_vol), 50000, 'the newly collected cash stays in the volunteer''s custody');
  perform pg_temp.assert_eq((select total_committee_funds_paise from parbon.v_committee_balances), v_total, 'total funds unchanged');

  -- pending expense verification blocks submission
  perform pg_temp.as_user('sub-vol');
  perform parbon.record_expense(cat1, c_vendor, 10000, date '2026-10-12', 'volunteer_cash', 'cash', null, null, null, jsonb_build_array(pg_temp.file('exp-proof', 'payment_proof')));
  perform pg_temp.assert_fails(format('select parbon.submit_transfer(%L, date %L, null, 40000, %L, %L::jsonb)', 'upi_handover', '2026-10-13', 'REF-3',
    jsonb_build_array(pg_temp.file('hand-proof-3', 'payment_proof'))), 'pending expense verification blocks the handover');
  perform pg_temp.as_user('sub-t1');
  perform parbon.verify_volunteer_expense((select id from parbon.paid_expenses where status = 'pending' limit 1));

  -- fresh submission with full custody, electronic, confirmed
  perform pg_temp.as_user('sub-vol');
  r := parbon.submit_transfer('upi_handover', date '2026-10-13', null, 40000, 'REF-4', jsonb_build_array(pg_temp.file('hand-proof-4', 'payment_proof')));
  tr3 := (r ->> 'transfer_id')::uuid;
  perform pg_temp.assert_eq((r ->> 'amount_paise')::numeric, 40000, 'the new request carries the full remaining custody');
  select total_committee_funds_paise, bank_paise into v_total, v_bank from parbon.v_committee_balances;
  perform pg_temp.as_user('sub-t3');
  perform parbon.confirm_transfer(tr3);
  perform pg_temp.assert_eq((select bank_paise from parbon.v_committee_balances), v_bank + 40000, 'an electronic handover increases Bank');
  perform pg_temp.assert_eq((select total_committee_funds_paise from parbon.v_committee_balances), v_total, 'an electronic handover leaves total funds unchanged');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_eq((select has_cash::int from parbon.v_my_cash_custody), 0, 'the volunteer holds nothing afterwards');
  perform pg_temp.assert_fails(format('select parbon.submit_transfer(%L, date %L, %L, 1000)', 'cash_handover', '2026-10-14', v_t1), 'a volunteer with no cash cannot submit');

  -- ---------------------------------------------------------------- Treasurer deposit (existing command, partial)
  perform pg_temp.as_user('sub-t2');
  select total_committee_funds_paise, bank_paise into v_total, v_bank from parbon.v_committee_balances;
  perform parbon.post_transfer('bank_deposit', date '2026-10-14', v_t2, 40000, null, 'DEP-1', jsonb_build_array(pg_temp.file('dep-proof', 'payment_proof')));
  perform pg_temp.assert_eq((select bank_paise from parbon.v_committee_balances), v_bank + 40000, 'a partial deposit increases Bank');
  perform pg_temp.assert_eq((select custody_paise from parbon.v_my_cash_custody), 60000, 'the Treasurer keeps the remainder in custody');
  perform pg_temp.assert_eq((select total_committee_funds_paise from parbon.v_committee_balances), v_total, 'a deposit leaves total committee funds unchanged');
  perform pg_temp.assert_fails(format('select parbon.post_transfer(%L, date %L, %L, 999999999)', 'bank_deposit', '2026-10-14', v_t2), 'a deposit cannot exceed custody');

  -- immediate posting is only a Treasurer's deposit of their own cash
  perform pg_temp.as_user('sub-t1');
  perform pg_temp.assert_fails(format('select parbon.post_transfer(%L, date %L, %L, 1000, %L)', 'cash_handover', '2026-10-14', v_t2, v_t1), 'immediate posting no longer moves cash between users');
  perform pg_temp.assert_fails(format('select parbon.post_transfer(%L, date %L, %L, 1000)', 'bank_deposit', '2026-10-14', v_t2), 'a Treasurer cannot deposit another person''s cash');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_fails(format('select parbon.post_transfer(%L, date %L, %L, 1000)', 'bank_deposit', '2026-10-14', v_vol), 'a volunteer cannot post a transfer');

  -- ---------------------------------------------------------------- as the real application role
  perform pg_temp.as_app('sub-vol');
  perform pg_temp.assert_eq((select count(*) from parbon.v_my_cash_custody), 1, 'app role: a volunteer reads one custody row');
  perform pg_temp.assert_eq((select (custody_paise is null)::int from parbon.v_my_cash_custody), 1, 'app role: the volunteer''s amount is hidden');
  perform pg_temp.assert_eq((select count(*) from parbon.v_cash_by_holder), 0, 'app role: no per-holder custody for a volunteer');
  perform pg_temp.assert_fails('select count(*) from parbon.money_transfers', 'app role: no direct table access');
  perform pg_temp.assert_fails('select parbon.cash_available(gen_random_uuid())', 'app role: internal custody helpers are not callable');
  perform pg_temp.assert_fails('select parbon.confirm_transfer(gen_random_uuid())', 'app role: a volunteer cannot confirm');
  perform pg_temp.assert_eq((select count(*) from parbon.v_app_settings), 0, 'app role: a volunteer reads no settings');
  perform pg_temp.as_app('sub-t2');
  perform pg_temp.assert_eq((select custody_paise from parbon.v_my_cash_custody), 60000, 'app role: the Treasurer reads their own custody');
  perform pg_temp.as_app('sub-aud');
  perform pg_temp.assert_eq((select count(*) from parbon.v_my_cash_custody), 0, 'app role: an auditor has no custody row');
  perform pg_temp.assert_eq((select count(*) from parbon.v_money_transfers), 0, 'app role: an auditor reads no transfers');
  perform pg_temp.assert_fails(format('select parbon.submit_transfer(%L, date %L, %L, 1000)', 'cash_handover', '2026-10-14', v_t1), 'app role: an auditor cannot submit');
  perform pg_temp.as_owner();

  -- ---------------------------------------------------------------- reads
  perform pg_temp.as_user('sub-t1');
  perform pg_temp.assert_eq((select bank_paise from parbon.v_starting_balances), 5000000, 'the Treasurer reads the starting balances');
  perform pg_temp.assert_eq((select count(*) from parbon.v_app_settings), 1, 'the Treasurer reads the settings');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_eq((select count(*) from parbon.v_starting_balances), 0, 'a volunteer cannot read starting balances');
  perform pg_temp.assert_eq((select count(*) from parbon.v_app_settings), 0, 'a volunteer cannot read settings');
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.assert_eq((select count(*) from parbon.v_starting_balances), 0, 'an auditor cannot read starting balances');

  -- audit history: names for Treasurer and auditor, values for the Treasurer only, own rows only for a volunteer
  perform pg_temp.as_user('sub-t1');
  perform pg_temp.assert_eq((select count(*) from parbon.v_audit_history where action = 'transfer_confirmed' and actor_name is not null and before_data is not null), 3, 'the Treasurer sees actor names and before/after values');
  perform pg_temp.as_user('sub-aud');
  perform pg_temp.assert_eq((select count(*) from parbon.v_audit_history where action = 'transfer_confirmed' and actor_name is not null and before_data is null), 3, 'an auditor sees actor names but no raw values');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_eq((select count(*) from parbon.v_audit_history where actor_user_id <> v_vol), 0, 'a volunteer sees only their own audit rows');
  perform pg_temp.assert_eq((select count(*) from parbon.v_audit_history where actor_name is not null), 0, 'a volunteer sees no actor names');

  -- ---------------------------------------------------------------- close: pending resolved, promises cancelled
  perform pg_temp.as_user('sub-t1');
  perform parbon.close_event(e1, 'Done');
  perform pg_temp.assert_eq((select count(*) from parbon.events where id = e1 and status = 'closed'), 1, 'the event closes once nothing is pending');
  perform pg_temp.assert_eq((select count(*) from parbon.donation_promises where event_id = e1 and cancelled_at is not null), 1, 'closing cancels the open promise');

  -- ---------------------------------------------------------------- create_user_by_email
  if to_regclass('auth.users') is null then
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  end if;
  insert into auth.users(id, email) values ('11111111-1111-1111-1111-111111111111', 'newperson@example.org');
  perform pg_temp.as_user('sub-t1');
  c_new := (parbon.create_contact('Nina New', 'person', 'newperson@example.org') ->> 'contact_id')::uuid;
  perform pg_temp.assert_eq(((parbon.create_user_by_email('NewPerson@example.org', c_new, 'volunteer') ->> 'user_id') is not null)::int, 1, 'a user is created from the identity provider e-mail');
  perform pg_temp.assert_eq((select count(*) from parbon.app_users where auth_subject = '11111111-1111-1111-1111-111111111111' and role = 'volunteer'), 1, 'the user is linked to the provider id');
  perform pg_temp.assert_fails(format('select parbon.create_user_by_email(%L, %L, %L)', 'nobody@example.org', c_new, 'volunteer'), 'an unknown e-mail is refused with a clear message');
  perform pg_temp.as_user('sub-vol');
  perform pg_temp.assert_fails(format('select parbon.create_user_by_email(%L, %L, %L)', 'newperson@example.org', c_new, 'volunteer'), 'a volunteer cannot create users');
end $$;

rollback;
