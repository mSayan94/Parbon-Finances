-- =============================================================================
-- Parbon v1 / 013_commands_cash_corrections.sql
-- Controlled commands: money transfers (handovers / deposits) and corrections.
--
-- Corrections never edit a posted row. A correction inserts a linked REVERSAL and
-- REPLACEMENT in one transaction (same operation_id). A donor/sponsor vendor
-- payment is reversed and replaced together with its matched expense; a corrected
-- reimbursement moves the claim's current settlement to the replacement.
-- Only amount_paise, paid_on, payment_reference (and comments on expenses) can change.
-- =============================================================================
begin;

create function parbon.assert_cash_non_negative(p_holder uuid) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if p_holder is not null and parbon.cash_balance(p_holder) < 0 then
    raise exception 'This change would make a cash holder''s custody negative' using errcode = 'check_violation';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- post_transfer (Treasurer/Admin confirms a handover or deposit; recorded under the ACTIVE event)
--   cash_handover : holder -> holder, total Cash unchanged
--   upi_handover / bank_deposit : holder Cash -> committee Bank
-- A volunteer's handover is for their FULL remaining custody (pooled amount).
-- ---------------------------------------------------------------------------
create function parbon.post_transfer(p_transfer_kind text, p_transfer_on date, p_from_holder_user_id uuid,
  p_amount_paise bigint, p_to_holder_user_id uuid default null, p_payment_reference text default null,
  p_files jsonb default null, p_evidence_exception_reason text default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_actor uuid; v_params jsonb; v_res jsonb; v_kind parbon.transfer_kind; v_event uuid; v_from parbon.app_users;
  v_balance bigint; v_exception text; v_id uuid; v_first uuid; v_second uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('k', p_transfer_kind, 'd', p_transfer_on, 'f', p_from_holder_user_id, 'a', p_amount_paise,
    't', p_to_holder_user_id, 'r', p_payment_reference, 'fl', p_files, 'x', p_evidence_exception_reason);
  v_res := parbon.begin_command('post_transfer', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  v_kind := p_transfer_kind::parbon.transfer_kind;
  select id into v_event from parbon.events where status = 'active';
  if v_event is null then raise exception 'There is no active event to record this transfer under'; end if;
  perform parbon.lock_event_for_write(v_event);

  -- lock both holders in a stable order (prevents deadlocks and double use of the same cash)
  v_first := least(p_from_holder_user_id, coalesce(p_to_holder_user_id, p_from_holder_user_id));
  v_second := greatest(p_from_holder_user_id, coalesce(p_to_holder_user_id, p_from_holder_user_id));
  perform 1 from parbon.app_users where id in (v_first, v_second) order by id for update;

  select * into v_from from parbon.app_users where id = p_from_holder_user_id;
  if not found then raise exception 'Source cash holder not found'; end if;
  if v_kind = 'cash_handover' and not exists (select 1 from parbon.app_users where id = p_to_holder_user_id and is_active) then
    raise exception 'A cash handover needs an active destination holder'; end if;

  if exists (select 1 from parbon.paid_expenses where cash_holder_user_id = p_from_holder_user_id and status = 'pending') then
    raise exception 'Resolve this holder''s pending expense verifications before handing over cash'
      using errcode = 'check_violation';
  end if;
  v_balance := parbon.cash_balance(p_from_holder_user_id);
  if v_balance <= 0 then raise exception 'This holder has no cash in custody'; end if;
  if v_from.role = 'volunteer' and p_amount_paise <> v_balance then
    raise exception 'A volunteer hands over their full remaining custody of % paise (pooled amount)', v_balance
      using errcode = 'check_violation';
  end if;
  if p_amount_paise > v_balance then
    raise exception 'The amount exceeds the cash in custody (% paise)', v_balance using errcode = 'check_violation'; end if;

  if v_kind <> 'cash_handover' then
    v_exception := parbon.evidence_exception(p_payment_reference, p_files, p_evidence_exception_reason, true);
  end if;

  insert into parbon.money_transfers(created_by_user_id, event_id, transfer_on, transfer_kind, amount_paise,
      from_cash_holder_user_id, to_cash_holder_user_id, payment_reference, operation_id)
  values (v_actor, v_event, p_transfer_on, v_kind, p_amount_paise, p_from_holder_user_id,
      case when v_kind = 'cash_handover' then p_to_holder_user_id end, p_payment_reference, parbon.current_operation_id())
  returning id into v_id;
  perform parbon.attach_files(p_files, p_transfer => v_id);
  perform parbon.log_detail('transfer_posted', 'money_transfer', v_id, v_exception, null,
                           jsonb_build_object('kind', v_kind, 'amount_paise', p_amount_paise));
  return parbon.finish_command('post_transfer', p_request_key, v_params, 'money_transfer', v_id, v_exception,
    jsonb_build_object('transfer_id', v_id, 'event_id', v_event,
                       'warnings', parbon.find_duplicates(p_payment_reference, p_amount_paise, p_transfer_on, null)));
end $$;

-- ---------------------------------------------------------------------------
-- correct_posted_record
--   p_kind    : donation_payment | sponsorship_payment | paid_expense | money_transfer
--   p_changes : {"amount_paise":..., "paid_on":"YYYY-MM-DD", "payment_reference":"...", "comments":"..."}
-- ---------------------------------------------------------------------------
create function parbon.correct_posted_record(p_kind text, p_id uuid, p_changes jsonb, p_reason text,
  p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_actor uuid; v_params jsonb; v_res jsonb; v_op uuid; v_key text;
  v_event uuid; v_amount bigint; v_date date; v_ref text; v_comments text;
  d parbon.donation_payments; s parbon.sponsorship_payments; x parbon.paid_expenses; t parbon.money_transfers;
  xp parbon.paid_expenses; pr parbon.donation_promises; v_promise_after bigint;
  v_rev uuid; v_new uuid; v_x_rev uuid; v_x_new uuid; v_target_status parbon.record_status;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  if p_reason is null or btrim(p_reason) = '' then raise exception 'A correction reason is required'; end if;
  if p_kind not in ('donation_payment','sponsorship_payment','paid_expense','money_transfer') then
    raise exception 'Unsupported record kind %', p_kind; end if;
  for v_key in select jsonb_object_keys(coalesce(p_changes, '{}'::jsonb)) loop
    if v_key not in ('amount_paise','paid_on','payment_reference','comments') then
      raise exception 'Field % cannot be corrected - reverse the record and enter a new one', v_key; end if;
  end loop;
  v_params := jsonb_build_object('k', p_kind, 'id', p_id, 'ch', p_changes, 'why', p_reason);
  v_res := parbon.begin_command('correct_posted_record', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  v_op := parbon.current_operation_id();

  -- ---- donation payment (and its matched expense when vendor-directed) ----
  if p_kind = 'donation_payment' then
    select * into d from parbon.donation_payments where id = p_id for update;
    if not found then raise exception 'Record not found'; end if;
    select event_id into v_event from parbon.donation_promises where id = d.donation_promise_id;
    perform parbon.lock_event_for_write(v_event);
    if d.status <> 'posted' or d.entry_kind = 'reversal' then raise exception 'Only a posted, effective record can be corrected'; end if;
    if exists (select 1 from parbon.donation_payments where reverses_id = d.id) then raise exception 'This record has already been corrected'; end if;
    v_amount := coalesce((p_changes ->> 'amount_paise')::bigint, d.amount_paise);
    v_date := coalesce((p_changes ->> 'paid_on')::date, d.paid_on);
    v_ref := coalesce(p_changes ->> 'payment_reference', d.payment_reference);

    if d.paid_expense_id is not null then
      select * into xp from parbon.paid_expenses where id = d.paid_expense_id for update;
      insert into parbon.paid_expenses(created_by_user_id, budget_child_category_id, vendor_contact_id, amount_paise, paid_on,
          funding_source, payment_method, status, verified_at, verified_by_user_id, payment_reference, comments,
          evidence_exception_reason, entry_kind, reverses_id, operation_id)
      values (v_actor, xp.budget_child_category_id, xp.vendor_contact_id, xp.amount_paise, xp.paid_on, xp.funding_source,
          xp.payment_method, 'posted', now(), v_actor, xp.payment_reference, xp.comments, xp.evidence_exception_reason,
          'reversal', xp.id, v_op) returning id into v_x_rev;
    end if;
    insert into parbon.donation_payments(created_by_user_id, donation_promise_id, amount_paise, paid_on, destination,
        payment_method, cash_collector_user_id, paid_expense_id, status, verified_at, verified_by_user_id, payment_reference,
        evidence_exception_reason, entry_kind, reverses_id, operation_id)
    values (v_actor, d.donation_promise_id, d.amount_paise, d.paid_on, d.destination, d.payment_method, d.cash_collector_user_id,
        v_x_rev, 'posted', now(), v_actor, d.payment_reference, d.evidence_exception_reason, 'reversal', d.id, v_op)
    returning id into v_rev;
    if d.paid_expense_id is not null then
      insert into parbon.paid_expenses(created_by_user_id, budget_child_category_id, vendor_contact_id, amount_paise, paid_on,
          funding_source, payment_method, status, verified_at, verified_by_user_id, payment_reference, comments,
          evidence_exception_reason, entry_kind, replaces_id, operation_id)
      values (v_actor, xp.budget_child_category_id, xp.vendor_contact_id, v_amount, v_date, xp.funding_source,
          xp.payment_method, 'posted', now(), v_actor, v_ref, xp.comments, xp.evidence_exception_reason,
          'replacement', xp.id, v_op) returning id into v_x_new;
    end if;
    insert into parbon.donation_payments(created_by_user_id, donation_promise_id, amount_paise, paid_on, destination,
        payment_method, cash_collector_user_id, paid_expense_id, status, verified_at, verified_by_user_id, payment_reference,
        evidence_exception_reason, entry_kind, replaces_id, operation_id)
    values (v_actor, d.donation_promise_id, v_amount, v_date, d.destination, d.payment_method, d.cash_collector_user_id,
        v_x_new, 'posted', now(), v_actor, v_ref, d.evidence_exception_reason, 'replacement', d.id, v_op)
    returning id into v_new;
    perform parbon.assert_cash_non_negative(d.cash_collector_user_id);

    -- A promise generated alongside the receipt follows the corrected amount (same transaction).
    -- An explicit promise is left alone: the difference becomes outstanding.
    select * into pr from parbon.donation_promises where id = d.donation_promise_id for update;
    if pr.promise_source = 'with_receipt' and pr.cancelled_at is null and v_amount <> d.amount_paise then
      v_promise_after := pr.promised_amount_paise + (v_amount - d.amount_paise);
      if v_promise_after <= 0 then raise exception 'The corrected promise amount must stay above zero'; end if;
      perform set_config('parbon.promise_adjust', 'on', true);
      update parbon.donation_promises set promised_amount_paise = v_promise_after where id = pr.id;
      perform set_config('parbon.promise_adjust', 'off', true);
      perform parbon.log_detail('promise_auto_adjusted', 'donation_promise', pr.id, p_reason,
        jsonb_build_object('promised_amount_paise', pr.promised_amount_paise),
        jsonb_build_object('promised_amount_paise', v_promise_after));
    end if;

  -- ---- sponsorship payment ----
  elsif p_kind = 'sponsorship_payment' then
    select * into s from parbon.sponsorship_payments where id = p_id for update;
    if not found then raise exception 'Record not found'; end if;
    v_event := s.event_id;
    perform parbon.lock_event_for_write(v_event);
    if s.status <> 'posted' or s.entry_kind = 'reversal' then raise exception 'Only a posted, effective record can be corrected'; end if;
    if exists (select 1 from parbon.sponsorship_payments where reverses_id = s.id) then raise exception 'This record has already been corrected'; end if;
    v_amount := coalesce((p_changes ->> 'amount_paise')::bigint, s.amount_paise);
    v_date := coalesce((p_changes ->> 'paid_on')::date, s.paid_on);
    v_ref := coalesce(p_changes ->> 'payment_reference', s.payment_reference);

    if s.paid_expense_id is not null then
      select * into xp from parbon.paid_expenses where id = s.paid_expense_id for update;
      insert into parbon.paid_expenses(created_by_user_id, budget_child_category_id, vendor_contact_id, amount_paise, paid_on,
          funding_source, payment_method, status, verified_at, verified_by_user_id, payment_reference, comments,
          evidence_exception_reason, entry_kind, reverses_id, operation_id)
      values (v_actor, xp.budget_child_category_id, xp.vendor_contact_id, xp.amount_paise, xp.paid_on, xp.funding_source,
          xp.payment_method, 'posted', now(), v_actor, xp.payment_reference, xp.comments, xp.evidence_exception_reason,
          'reversal', xp.id, v_op) returning id into v_x_rev;
    end if;
    insert into parbon.sponsorship_payments(created_by_user_id, event_id, sponsor_contact_id, sponsorship_promise_id, amount_paise,
        paid_on, destination, payment_method, cash_collector_user_id, paid_expense_id, status, verified_at, verified_by_user_id,
        payment_reference, evidence_exception_reason, entry_kind, reverses_id, operation_id)
    values (v_actor, s.event_id, s.sponsor_contact_id, s.sponsorship_promise_id, s.amount_paise, s.paid_on, s.destination,
        s.payment_method, s.cash_collector_user_id, v_x_rev, 'posted', now(), v_actor, s.payment_reference,
        s.evidence_exception_reason, 'reversal', s.id, v_op) returning id into v_rev;
    if s.paid_expense_id is not null then
      insert into parbon.paid_expenses(created_by_user_id, budget_child_category_id, vendor_contact_id, amount_paise, paid_on,
          funding_source, payment_method, status, verified_at, verified_by_user_id, payment_reference, comments,
          evidence_exception_reason, entry_kind, replaces_id, operation_id)
      values (v_actor, xp.budget_child_category_id, xp.vendor_contact_id, v_amount, v_date, xp.funding_source,
          xp.payment_method, 'posted', now(), v_actor, v_ref, xp.comments, xp.evidence_exception_reason,
          'replacement', xp.id, v_op) returning id into v_x_new;
    end if;
    insert into parbon.sponsorship_payments(created_by_user_id, event_id, sponsor_contact_id, sponsorship_promise_id, amount_paise,
        paid_on, destination, payment_method, cash_collector_user_id, paid_expense_id, status, verified_at, verified_by_user_id,
        payment_reference, evidence_exception_reason, entry_kind, replaces_id, operation_id)
    values (v_actor, s.event_id, s.sponsor_contact_id, s.sponsorship_promise_id, v_amount, v_date, s.destination,
        s.payment_method, s.cash_collector_user_id, v_x_new, 'posted', now(), v_actor, v_ref,
        s.evidence_exception_reason, 'replacement', s.id, v_op) returning id into v_new;
    perform parbon.assert_cash_non_negative(s.cash_collector_user_id);

  -- ---- expense (standalone or reimbursement settlement) ----
  elsif p_kind = 'paid_expense' then
    select * into x from parbon.paid_expenses where id = p_id for update;
    if not found then raise exception 'Record not found'; end if;
    v_event := parbon.category_event(x.budget_child_category_id);
    perform parbon.lock_event_for_write(v_event);
    if x.funding_source in ('donor_direct','sponsor_direct') then
      raise exception 'Correct the donation or sponsorship payment - its matched expense is corrected with it'; end if;
    if x.status <> 'posted' or x.entry_kind = 'reversal' then raise exception 'Only a posted, effective record can be corrected'; end if;
    if exists (select 1 from parbon.paid_expenses where reverses_id = x.id) then raise exception 'This record has already been corrected'; end if;
    v_amount := coalesce((p_changes ->> 'amount_paise')::bigint, x.amount_paise);
    v_date := coalesce((p_changes ->> 'paid_on')::date, x.paid_on);
    v_ref := coalesce(p_changes ->> 'payment_reference', x.payment_reference);
    v_comments := coalesce(p_changes ->> 'comments', x.comments);
    if x.cash_holder_user_id is not null then perform 1 from parbon.app_users where id = x.cash_holder_user_id for update; end if;

    insert into parbon.paid_expenses(created_by_user_id, budget_child_category_id, vendor_contact_id, reimbursement_request_id,
        amount_paise, paid_on, funding_source, payment_method, cash_holder_user_id, status, verified_at, verified_by_user_id,
        payment_reference, comments, evidence_exception_reason, entry_kind, reverses_id, operation_id)
    values (v_actor, x.budget_child_category_id, x.vendor_contact_id, x.reimbursement_request_id, x.amount_paise, x.paid_on,
        x.funding_source, x.payment_method, x.cash_holder_user_id, 'posted', now(), v_actor, x.payment_reference, x.comments,
        x.evidence_exception_reason, 'reversal', x.id, v_op) returning id into v_rev;
    insert into parbon.paid_expenses(created_by_user_id, budget_child_category_id, vendor_contact_id, reimbursement_request_id,
        amount_paise, paid_on, funding_source, payment_method, cash_holder_user_id, status, verified_at, verified_by_user_id,
        payment_reference, comments, evidence_exception_reason, entry_kind, replaces_id, operation_id)
    values (v_actor, x.budget_child_category_id, x.vendor_contact_id, x.reimbursement_request_id, v_amount, v_date,
        x.funding_source, x.payment_method, x.cash_holder_user_id, 'posted', now(), v_actor, v_ref, v_comments,
        x.evidence_exception_reason, 'replacement', x.id, v_op) returning id into v_new;
    if x.reimbursement_request_id is not null then
      update parbon.reimbursement_requests set current_settlement_expense_id = v_new where id = x.reimbursement_request_id;
    end if;
    perform parbon.assert_cash_non_negative(x.cash_holder_user_id);

  -- ---- money transfer ----
  else
    select * into t from parbon.money_transfers where id = p_id for update;
    if not found then raise exception 'Record not found'; end if;
    v_event := t.event_id;
    perform parbon.lock_event_for_write(v_event);
    if t.entry_kind = 'reversal' then raise exception 'Only an effective record can be corrected'; end if;
    if exists (select 1 from parbon.money_transfers where reverses_id = t.id) then raise exception 'This record has already been corrected'; end if;
    v_amount := coalesce((p_changes ->> 'amount_paise')::bigint, t.amount_paise);
    v_date := coalesce((p_changes ->> 'paid_on')::date, t.transfer_on);
    v_ref := coalesce(p_changes ->> 'payment_reference', t.payment_reference);
    perform 1 from parbon.app_users where id in (t.from_cash_holder_user_id, coalesce(t.to_cash_holder_user_id, t.from_cash_holder_user_id))
      order by id for update;

    insert into parbon.money_transfers(created_by_user_id, event_id, transfer_on, transfer_kind, amount_paise,
        from_cash_holder_user_id, to_cash_holder_user_id, payment_reference, entry_kind, reverses_id, operation_id)
    values (v_actor, t.event_id, t.transfer_on, t.transfer_kind, t.amount_paise, t.from_cash_holder_user_id,
        t.to_cash_holder_user_id, t.payment_reference, 'reversal', t.id, v_op) returning id into v_rev;
    insert into parbon.money_transfers(created_by_user_id, event_id, transfer_on, transfer_kind, amount_paise,
        from_cash_holder_user_id, to_cash_holder_user_id, payment_reference, entry_kind, replaces_id, operation_id)
    values (v_actor, t.event_id, v_date, t.transfer_kind, v_amount, t.from_cash_holder_user_id,
        t.to_cash_holder_user_id, v_ref, 'replacement', t.id, v_op) returning id into v_new;
    perform parbon.assert_cash_non_negative(t.from_cash_holder_user_id);
    perform parbon.assert_cash_non_negative(t.to_cash_holder_user_id);
  end if;

  perform parbon.log_detail('correction_reversal', p_kind, v_rev, p_reason, null, jsonb_build_object('reverses_id', p_id));
  perform parbon.log_detail('correction_replacement', p_kind, v_new, p_reason, null,
                           jsonb_build_object('replaces_id', p_id, 'amount_paise', v_amount, 'paid_on', v_date));
  return parbon.finish_command('correct_posted_record', p_request_key, v_params, p_kind, v_new, p_reason,
    jsonb_build_object('original_id', p_id, 'reversal_id', v_rev, 'replacement_id', v_new,
                       'promise_amount_after_paise', v_promise_after,
                       'matched_expense_reversal_id', v_x_rev, 'matched_expense_replacement_id', v_x_new));
end $$;

-- ---------------------------------------------------------------------------
-- correct_donation_promise: separate audited action for an EXPLICIT promise entered wrongly.
-- (Promises generated with a receipt follow the receipt correction instead.)
-- ---------------------------------------------------------------------------
create function parbon.correct_donation_promise(p_promise_id uuid, p_new_amount_paise bigint, p_reason text,
  p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_params jsonb; v_res jsonb; pr parbon.donation_promises;
begin
  perform parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  if p_reason is null or btrim(p_reason) = '' then raise exception 'A correction reason is required'; end if;
  if p_new_amount_paise is null or p_new_amount_paise <= 0 then raise exception 'The promise amount must be above zero'; end if;
  v_params := jsonb_build_object('id', p_promise_id, 'a', p_new_amount_paise, 'why', p_reason);
  v_res := parbon.begin_command('correct_donation_promise', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  select * into pr from parbon.donation_promises where id = p_promise_id for update;
  if not found then raise exception 'Promise not found'; end if;
  perform parbon.lock_event_for_write(pr.event_id);
  if pr.promise_source <> 'standalone' then
    raise exception 'This promise was generated with a receipt - correct the receipt instead'; end if;
  if pr.cancelled_at is not null then raise exception 'A cancelled promise cannot be corrected'; end if;

  perform set_config('parbon.promise_adjust', 'on', true);
  update parbon.donation_promises set promised_amount_paise = p_new_amount_paise where id = p_promise_id;
  perform set_config('parbon.promise_adjust', 'off', true);
  perform parbon.log_detail('promise_corrected', 'donation_promise', p_promise_id, p_reason,
    jsonb_build_object('promised_amount_paise', pr.promised_amount_paise),
    jsonb_build_object('promised_amount_paise', p_new_amount_paise));
  return parbon.finish_command('correct_donation_promise', p_request_key, v_params, 'donation_promise', p_promise_id, p_reason,
                              jsonb_build_object('promise_id', p_promise_id, 'promised_amount_paise', p_new_amount_paise));
end $$;

commit;
