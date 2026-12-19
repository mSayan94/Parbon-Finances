-- =============================================================================
-- Parbon v1 / 011_commands_receipts.sql
-- Controlled commands: promises, donation and sponsorship receipts,
-- verification and rejection of pending records.
--
-- Posting rules implemented here
--   * Cash receipts post at once, with the caller as the collector.
--   * Payment references are OPTIONAL metadata. Non-cash committee receipts need
--     payment evidence = an attached file (the Treasurer alone may record a justified
--     exception). They count toward Bank
--     only after the Treasurer verifies them; a Treasurer-entered receipt is
--     verified by the entry itself.
--   * Vendor-directed receipts create the matched expense atomically (donor- or
--     sponsor-direct funding): no Bank or Cash effect, counted after verification.
--     They REQUIRE proof of the actual payment (file kind payment_proof / sponsor_proof);
--     a bill or reference alone fails and no exception overrides it.
--   * Cheques are outside v1.
-- Callers record for themselves only (no on-behalf-of entry).
-- =============================================================================
begin;

-- Take a shared lock on the event; closure takes FOR UPDATE, so the two serialise.
create function parbon.lock_event_for_write(p_event_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_status parbon.event_status;
begin
  select status into v_status from parbon.events where id = p_event_id for share;
  if not found then raise exception 'Event not found'; end if;
  if v_status <> 'active' then
    raise exception 'The event is % - only the active event accepts new records', v_status
      using errcode = 'check_violation';
  end if;
end $$;

-- Returns the exception text to store, or NULL when real evidence (an attached file) exists.
-- A payment reference is optional and is NOT evidence (p_reference is accepted but ignored).
-- Raises when evidence is missing and no permitted exception is given.
create function parbon.evidence_exception(p_reference text, p_files jsonb, p_exception text, p_may_except boolean)
returns text
language plpgsql immutable as $$
begin
  if p_files is not null and jsonb_typeof(p_files) = 'array' and jsonb_array_length(p_files) > 0 then
    return null;
  end if;
  if p_may_except and nullif(btrim(coalesce(p_exception, '')), '') is not null then
    return btrim(p_exception);
  end if;
  raise exception 'Payment evidence (an attached file) is required%',
    case when p_may_except then ' - or record a justified exception' else '' end
    using errcode = 'check_violation';
end $$;

-- Route each file of a pair to the expense (bills / attach_to=expense) or to the payment.
create function parbon.attach_pair_files(p_files jsonb, p_kind text, p_payment_id uuid, p_expense_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare f jsonb;
begin
  if p_files is null or jsonb_typeof(p_files) <> 'array' then return; end if;
  for f in select * from jsonb_array_elements(p_files) loop
    if p_expense_id is not null and (f ->> 'attach_to' = 'expense' or f ->> 'file_kind' = 'bill') then
      perform parbon.attach_files(jsonb_build_array(f), p_expense => p_expense_id);
    elsif p_kind = 'donation' then
      perform parbon.attach_files(jsonb_build_array(f), p_donation => p_payment_id);
    else
      perform parbon.attach_files(jsonb_build_array(f), p_sponsorship => p_payment_id);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Promises
-- ---------------------------------------------------------------------------
create function parbon.create_donation_promise(p_event_id uuid, p_donor_contact_id uuid, p_promised_amount_paise bigint,
  p_promised_on date, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_id uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin','volunteer']::parbon.user_role[]);
  v_params := jsonb_build_object('e', p_event_id, 'd', p_donor_contact_id, 'a', p_promised_amount_paise, 'o', p_promised_on);
  v_res := parbon.begin_command('create_donation_promise', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  perform parbon.lock_event_for_write(p_event_id);
  insert into parbon.donation_promises(created_by_user_id, event_id, donor_contact_id, promised_on,
                                      promised_amount_paise, promise_source, solicitor_user_id)
  values (v_actor, p_event_id, p_donor_contact_id, p_promised_on, p_promised_amount_paise, 'standalone', v_actor)
  returning id into v_id;
  perform parbon.log_detail('donation_promise_created', 'donation_promise', v_id, null);
  return parbon.finish_command('create_donation_promise', p_request_key, v_params, 'donation_promise', v_id, null,
                              jsonb_build_object('promise_id', v_id));
end $$;

create function parbon.create_sponsorship_promise(p_event_id uuid, p_sponsor_contact_id uuid, p_promised_amount_paise bigint,
  p_promised_on date, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_id uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin','volunteer']::parbon.user_role[]);
  v_params := jsonb_build_object('e', p_event_id, 's', p_sponsor_contact_id, 'a', p_promised_amount_paise, 'o', p_promised_on);
  v_res := parbon.begin_command('create_sponsorship_promise', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  perform parbon.lock_event_for_write(p_event_id);
  insert into parbon.sponsorship_promises(created_by_user_id, event_id, sponsor_contact_id, promised_on, promised_amount_paise)
  values (v_actor, p_event_id, p_sponsor_contact_id, p_promised_on, p_promised_amount_paise) returning id into v_id;
  perform parbon.log_detail('sponsorship_promise_created', 'sponsorship_promise', v_id, null);
  return parbon.finish_command('create_sponsorship_promise', p_request_key, v_params, 'sponsorship_promise', v_id, null,
                              jsonb_build_object('promise_id', v_id));
end $$;

-- Cancel the open remainder; the original promise and its fulfilments stay in history.
create function parbon.cancel_promise(p_kind text, p_promise_id uuid, p_reason text, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_event uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  if p_kind not in ('donation','sponsorship') then raise exception 'Kind must be donation or sponsorship'; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'A cancellation reason is required'; end if;
  v_params := jsonb_build_object('k', p_kind, 'p', p_promise_id, 'why', p_reason);
  v_res := parbon.begin_command('cancel_promise', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  if p_kind = 'donation' then
    select event_id into v_event from parbon.donation_promises where id = p_promise_id;
  else
    select event_id into v_event from parbon.sponsorship_promises where id = p_promise_id;
  end if;
  if v_event is null then raise exception 'Promise not found'; end if;
  perform parbon.lock_event_for_write(v_event);

  if p_kind = 'donation' then
    update parbon.donation_promises set cancelled_at = now(), cancelled_by_user_id = v_actor, cancellation_reason = p_reason
    where id = p_promise_id and cancelled_at is null;
  else
    update parbon.sponsorship_promises set cancelled_at = now(), cancelled_by_user_id = v_actor, cancellation_reason = p_reason
    where id = p_promise_id and cancelled_at is null;
  end if;
  if not found then raise exception 'The promise is already cancelled'; end if;
  perform parbon.log_detail(p_kind || '_promise_cancelled', p_kind || '_promise', p_promise_id, p_reason);
  return parbon.finish_command('cancel_promise', p_request_key, v_params, p_kind || '_promise', p_promise_id, p_reason,
                              jsonb_build_object('promise_id', p_promise_id));
end $$;

-- ---------------------------------------------------------------------------
-- Shared receipt writer (internal)
-- ---------------------------------------------------------------------------
create function parbon.insert_receipt(p_kind text, p_event_id uuid, p_promise_id uuid, p_sponsor uuid,
  p_amount bigint, p_paid_on date, p_destination text, p_method text, p_ref text,
  p_vendor uuid, p_category uuid, p_exception text, p_files jsonb, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_role parbon.user_role; v_is_treasurer boolean; v_method parbon.payment_method;
  v_status parbon.record_status := 'posted'; v_verified_at timestamptz; v_verified_by uuid;
  v_exception text; v_collector uuid; v_expense uuid; v_pay uuid; v_op uuid := parbon.current_operation_id();
  v_dest parbon.payment_dest;
begin
  select role into v_role from parbon.app_users where id = p_actor;
  v_is_treasurer := (v_role = 'treasurer_admin');
  if lower(coalesce(p_method, '')) in ('cheque', 'check') then
    raise exception 'Cheques are outside v1 - use cash, UPI or bank transfer' using errcode = 'check_violation';
  end if;
  v_method := p_method::parbon.payment_method;
  v_dest := p_destination::parbon.payment_dest;

  if v_dest = 'committee' then
    if v_method is null then raise exception 'A payment method is required'; end if;
    if v_method = 'cash' then
      v_collector := p_actor;                      -- posts at once, held by the collector
      v_verified_at := now();
    else
      v_exception := parbon.evidence_exception(p_ref, p_files, p_exception, v_is_treasurer);
      if v_is_treasurer then v_verified_at := now(); v_verified_by := p_actor;
      else v_status := 'pending'; end if;
    end if;
  else
    if p_vendor is null or p_category is null then
      raise exception 'A vendor and a budget category are required for a vendor-directed payment'; end if;
    if parbon.category_event(p_category) is distinct from p_event_id then
      raise exception 'The category belongs to a different event' using errcode = 'check_violation'; end if;
    -- Proof of the ACTUAL payment is mandatory for everyone. A bill or reference alone fails,
    -- and no exception can replace it.
    if nullif(btrim(coalesce(p_exception, '')), '') is not null then
      raise exception 'An exception cannot replace payment proof for a vendor-directed payment'
        using errcode = 'check_violation'; end if;
    if not parbon.files_have_payment_proof(p_files) then
      raise exception 'Proof of the actual vendor payment (payment proof or sponsor proof) is required - a bill or reference alone is not enough'
        using errcode = 'check_violation'; end if;
    if v_is_treasurer then
      v_verified_at := now(); v_verified_by := p_actor;
    else
      v_status := 'pending';
    end if;
    insert into parbon.paid_expenses(created_by_user_id, budget_child_category_id, vendor_contact_id, amount_paise, paid_on,
        funding_source, payment_method, status, verified_at, verified_by_user_id, payment_reference,
        evidence_exception_reason, operation_id)
    values (p_actor, p_category, p_vendor, p_amount, p_paid_on,
        case when p_kind = 'donation' then 'donor_direct' else 'sponsor_direct' end::parbon.funding_source,
        v_method, v_status, v_verified_at, v_verified_by, p_ref, v_exception, v_op)
    returning id into v_expense;
  end if;

  if p_kind = 'donation' then
    insert into parbon.donation_payments(created_by_user_id, donation_promise_id, amount_paise, paid_on, destination,
        payment_method, cash_collector_user_id, paid_expense_id, status, verified_at, verified_by_user_id,
        payment_reference, evidence_exception_reason, operation_id)
    values (p_actor, p_promise_id, p_amount, p_paid_on, v_dest, v_method, v_collector, v_expense, v_status,
        v_verified_at, v_verified_by, p_ref, v_exception, v_op)
    returning id into v_pay;
  else
    insert into parbon.sponsorship_payments(created_by_user_id, event_id, sponsor_contact_id, sponsorship_promise_id,
        amount_paise, paid_on, destination, payment_method, cash_collector_user_id, paid_expense_id, status,
        verified_at, verified_by_user_id, payment_reference, evidence_exception_reason, operation_id)
    values (p_actor, p_event_id, p_sponsor, p_promise_id, p_amount, p_paid_on, v_dest, v_method, v_collector,
        v_expense, v_status, v_verified_at, v_verified_by, p_ref, v_exception, v_op)
    returning id into v_pay;
  end if;

  perform parbon.attach_pair_files(p_files, p_kind, v_pay, v_expense);
  perform parbon.log_detail(p_kind || '_recorded', p_kind || '_payment', v_pay, v_exception,
                           null, jsonb_build_object('status', v_status, 'destination', v_dest, 'amount_paise', p_amount));
  if v_dest = 'vendor' and v_status = 'pending' then
    -- the volunteer's declaration, with actor and timestamp; nothing is posted until the Treasurer confirms
    perform parbon.log_detail('vendor_payment_declared', p_kind || '_payment', v_pay, null, null,
                             jsonb_build_object('declared_by_user_id', p_actor, 'declared_at', now()));
  end if;
  return jsonb_build_object('payment_id', v_pay, 'expense_id', v_expense, 'status', v_status,
                            'warnings', parbon.find_duplicates(p_ref, p_amount, p_paid_on, p_vendor));
end $$;

-- ---------------------------------------------------------------------------
-- record_donation: with p_promise_id -> a further fulfilment;
-- without -> an equal promise and receipt are created in one operation.
-- ---------------------------------------------------------------------------
create function parbon.record_donation(p_donor_contact_id uuid, p_amount_paise bigint, p_paid_on date,
  p_destination text, p_payment_method text default null, p_event_id uuid default null, p_promise_id uuid default null,
  p_payment_reference text default null, p_vendor_contact_id uuid default null, p_budget_child_category_id uuid default null,
  p_evidence_exception_reason text default null, p_files jsonb default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_event uuid; v_promise uuid := p_promise_id; pr parbon.donation_promises; v_out jsonb;
begin
  v_actor := parbon.require_user(array['treasurer_admin','volunteer']::parbon.user_role[]);
  v_params := jsonb_build_object('d', p_donor_contact_id, 'a', p_amount_paise, 'o', p_paid_on, 'dest', p_destination,
    'm', p_payment_method, 'e', p_event_id, 'p', p_promise_id, 'r', p_payment_reference, 'v', p_vendor_contact_id,
    'c', p_budget_child_category_id, 'x', p_evidence_exception_reason, 'f', p_files);
  v_res := parbon.begin_command('record_donation', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  if p_promise_id is not null then
    select * into pr from parbon.donation_promises where id = p_promise_id;
    if not found then raise exception 'Promise not found'; end if;
    if pr.donor_contact_id <> p_donor_contact_id then raise exception 'The promise belongs to a different donor'; end if;
    v_event := pr.event_id;
  else
    if p_event_id is null then raise exception 'An event is required when there is no promise'; end if;
    v_event := p_event_id;
  end if;
  perform parbon.lock_event_for_write(v_event);

  if v_promise is null then
    insert into parbon.donation_promises(created_by_user_id, event_id, donor_contact_id, promised_on,
        promised_amount_paise, promise_source, solicitor_user_id)
    values (v_actor, v_event, p_donor_contact_id, p_paid_on, p_amount_paise, 'with_receipt', v_actor)
    returning id into v_promise;
  end if;

  v_out := parbon.insert_receipt('donation', v_event, v_promise, null, p_amount_paise, p_paid_on, p_destination,
      p_payment_method, p_payment_reference, p_vendor_contact_id, p_budget_child_category_id,
      p_evidence_exception_reason, p_files, v_actor) || jsonb_build_object('promise_id', v_promise);
  return parbon.finish_command('record_donation', p_request_key, v_params, 'donation_payment',
                              (v_out ->> 'payment_id')::uuid, null, v_out);
end $$;

create function parbon.record_sponsorship_payment(p_sponsor_contact_id uuid, p_amount_paise bigint, p_paid_on date,
  p_destination text, p_payment_method text default null, p_event_id uuid default null, p_promise_id uuid default null,
  p_payment_reference text default null, p_vendor_contact_id uuid default null, p_budget_child_category_id uuid default null,
  p_evidence_exception_reason text default null, p_files jsonb default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_event uuid; pr parbon.sponsorship_promises; v_out jsonb;
begin
  v_actor := parbon.require_user(array['treasurer_admin','volunteer']::parbon.user_role[]);
  v_params := jsonb_build_object('s', p_sponsor_contact_id, 'a', p_amount_paise, 'o', p_paid_on, 'dest', p_destination,
    'm', p_payment_method, 'e', p_event_id, 'p', p_promise_id, 'r', p_payment_reference, 'v', p_vendor_contact_id,
    'c', p_budget_child_category_id, 'x', p_evidence_exception_reason, 'f', p_files);
  v_res := parbon.begin_command('record_sponsorship_payment', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  if p_promise_id is not null then
    select * into pr from parbon.sponsorship_promises where id = p_promise_id;
    if not found then raise exception 'Promise not found'; end if;
    if pr.sponsor_contact_id <> p_sponsor_contact_id then raise exception 'The promise belongs to a different sponsor'; end if;
    v_event := pr.event_id;
  else
    if p_event_id is null then raise exception 'An event is required'; end if;
    v_event := p_event_id;
  end if;
  perform parbon.lock_event_for_write(v_event);

  v_out := parbon.insert_receipt('sponsorship', v_event, p_promise_id, p_sponsor_contact_id, p_amount_paise, p_paid_on,
      p_destination, p_payment_method, p_payment_reference, p_vendor_contact_id, p_budget_child_category_id,
      p_evidence_exception_reason, p_files, v_actor);
  return parbon.finish_command('record_sponsorship_payment', p_request_key, v_params, 'sponsorship_payment',
                              (v_out ->> 'payment_id')::uuid, null, v_out);
end $$;

-- ---------------------------------------------------------------------------
-- verify_receipt: Treasurer confirms a pending donation / sponsorship.
-- For vendor-directed receipts the matched expense posts in the same transaction.
-- ---------------------------------------------------------------------------
create function parbon.verify_receipt(p_kind text, p_payment_id uuid, p_payment_reference text default null,
  p_files jsonb default null, p_evidence_exception_reason text default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_actor uuid; v_params jsonb; v_res jsonb; v_event uuid; r record; v_ref text; v_exception text;
  v_has_file boolean;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  if p_kind not in ('donation','sponsorship') then raise exception 'Kind must be donation or sponsorship'; end if;
  v_params := jsonb_build_object('k', p_kind, 'p', p_payment_id, 'r', p_payment_reference, 'f', p_files, 'x', p_evidence_exception_reason);
  v_res := parbon.begin_command('verify_receipt', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  if p_kind = 'donation' then
    select p.id, p.status, p.destination, p.payment_method, p.payment_reference, p.paid_expense_id, p.created_by_user_id, pr.event_id
      into r from parbon.donation_payments p join parbon.donation_promises pr on pr.id = p.donation_promise_id
      where p.id = p_payment_id for update of p;
  else
    select p.id, p.status, p.destination, p.payment_method, p.payment_reference, p.paid_expense_id, p.created_by_user_id, p.event_id
      into r from parbon.sponsorship_payments p where p.id = p_payment_id for update;
  end if;
  if not found then raise exception 'Record not found'; end if;
  perform parbon.lock_event_for_write(r.event_id);
  if r.status <> 'pending' then raise exception 'Only a pending record can be verified (status is %)', r.status; end if;

  v_ref := coalesce(nullif(btrim(p_payment_reference), ''), r.payment_reference);
  perform parbon.attach_pair_files(p_files, p_kind, p_payment_id, r.paid_expense_id);   -- new evidence first

  if r.destination = 'vendor' then
    -- the Treasurer confirms only against proof of the actual payment; no exception, a bill alone fails
    if nullif(btrim(coalesce(p_evidence_exception_reason, '')), '') is not null then
      raise exception 'An exception cannot replace payment proof for a vendor-directed payment'
        using errcode = 'check_violation'; end if;
    if not parbon.has_payment_proof(r.paid_expense_id,
         case when p_kind = 'donation' then p_payment_id end, case when p_kind = 'sponsorship' then p_payment_id end) then
      raise exception 'Proof of the actual vendor payment (payment proof or sponsor proof) is required - a bill or reference alone is not enough'
        using errcode = 'check_violation'; end if;
    v_exception := null;
  else
    v_has_file := parbon.has_file(p_donation => case when p_kind = 'donation' then p_payment_id end,
                                 p_sponsorship => case when p_kind = 'sponsorship' then p_payment_id end);
    v_exception := parbon.evidence_exception(v_ref, case when v_has_file then '[1]'::jsonb end, p_evidence_exception_reason, true);
  end if;

  if r.paid_expense_id is not null then
    update parbon.paid_expenses set status = 'posted', verified_at = now(), verified_by_user_id = v_actor,
        payment_reference = v_ref, evidence_exception_reason = v_exception
    where id = r.paid_expense_id;
  end if;
  if p_kind = 'donation' then
    update parbon.donation_payments set status = 'posted', verified_at = now(), verified_by_user_id = v_actor,
        payment_reference = v_ref, evidence_exception_reason = v_exception where id = p_payment_id;
  else
    update parbon.sponsorship_payments set status = 'posted', verified_at = now(), verified_by_user_id = v_actor,
        payment_reference = v_ref, evidence_exception_reason = v_exception where id = p_payment_id;
  end if;

  perform parbon.log_detail(p_kind || '_verified', p_kind || '_payment', p_payment_id, v_exception,
                           jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'posted'));
  if r.destination = 'vendor' then
    perform parbon.log_detail('vendor_payment_confirmed', p_kind || '_payment', p_payment_id, null,
                             jsonb_build_object('declared_by_user_id', r.created_by_user_id),
                             jsonb_build_object('confirmed_by_user_id', v_actor, 'confirmed_at', now()));
  end if;
  return parbon.finish_command('verify_receipt', p_request_key, v_params, p_kind || '_payment', p_payment_id, v_exception,
                              jsonb_build_object('payment_id', p_payment_id, 'expense_id', r.paid_expense_id, 'status', 'posted'));
end $$;

-- ---------------------------------------------------------------------------
-- reject_pending_record: resolves a pending item without posting it (reason required).
-- ---------------------------------------------------------------------------
create function parbon.reject_pending_record(p_kind text, p_id uuid, p_reason text, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_event uuid; v_expense uuid; v_status parbon.record_status;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  if p_reason is null or btrim(p_reason) = '' then raise exception 'A reason is required'; end if;
  if p_kind not in ('donation','sponsorship','expense') then raise exception 'Kind must be donation, sponsorship or expense'; end if;
  v_params := jsonb_build_object('k', p_kind, 'i', p_id, 'why', p_reason);
  v_res := parbon.begin_command('reject_pending_record', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  if p_kind = 'donation' then
    select pr.event_id, p.paid_expense_id, p.status into v_event, v_expense, v_status
    from parbon.donation_payments p join parbon.donation_promises pr on pr.id = p.donation_promise_id where p.id = p_id for update of p;
  elsif p_kind = 'sponsorship' then
    select event_id, paid_expense_id, status into v_event, v_expense, v_status from parbon.sponsorship_payments where id = p_id for update;
  else
    select parbon.category_event(budget_child_category_id), null::uuid, status into v_event, v_expense, v_status
    from parbon.paid_expenses where id = p_id for update;
  end if;
  if not found then raise exception 'Record not found'; end if;
  perform parbon.lock_event_for_write(v_event);
  if v_status <> 'pending' then raise exception 'Only a pending record can be rejected'; end if;

  if p_kind = 'expense' then
    if exists (select 1 from parbon.donation_payments where paid_expense_id = p_id)
       or exists (select 1 from parbon.sponsorship_payments where paid_expense_id = p_id) then
      raise exception 'Reject the donation or sponsorship that this expense belongs to instead';
    end if;
    update parbon.paid_expenses set status = 'rejected' where id = p_id;
  else
    if v_expense is not null then update parbon.paid_expenses set status = 'rejected' where id = v_expense; end if;
    if p_kind = 'donation' then update parbon.donation_payments set status = 'rejected' where id = p_id;
    else update parbon.sponsorship_payments set status = 'rejected' where id = p_id; end if;
  end if;
  perform parbon.log_detail(p_kind || '_rejected', case p_kind when 'expense' then 'paid_expense' else p_kind || '_payment' end,
                           p_id, p_reason, jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'rejected'));
  return parbon.finish_command('reject_pending_record', p_request_key, v_params,
                              case p_kind when 'expense' then 'paid_expense' else p_kind || '_payment' end, p_id, p_reason,
                              jsonb_build_object('id', p_id, 'status', 'rejected'));
end $$;

commit;
