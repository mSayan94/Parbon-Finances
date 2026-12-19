-- =============================================================================
-- Parbon v1 / 012_commands_expenses.sql
-- Controlled commands: reimbursement claims and expenses.
--   submit / resubmit / return / reject / settle claim
--   record expense, verify volunteer-cash expense
-- Settlement is all-or-nothing: the Treasurer pays the volunteer first, then
-- records the payment and marks the claim settled in ONE transaction.
-- =============================================================================
begin;

-- Lock a cash holder and make sure the custody can cover an outgoing amount.
create function parbon.lock_holder_and_check(p_holder uuid, p_needed bigint) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_balance bigint;
begin
  perform 1 from parbon.app_users where id = p_holder for update;
  if not found then raise exception 'Cash holder not found'; end if;
  v_balance := parbon.cash_balance(p_holder);
  if v_balance < p_needed then
    raise exception 'Insufficient cash in custody: available % paise, needed % paise', v_balance, p_needed
      using errcode = 'check_violation';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Claims
-- ---------------------------------------------------------------------------
-- p_bill: {"storage_key","original_filename","mime_type","size_bytes"}  (exactly one bill)
create function parbon.submit_claim(p_vendor_contact_id uuid, p_budget_child_category_id uuid, p_bill_date date,
  p_claimed_amount_paise bigint, p_bill jsonb, p_comments text default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_id uuid; v_threshold bigint; v_type text;
begin
  -- Treasurer reimbursements never enter the approval queue: they use record_own_reimbursement.
  v_actor := parbon.require_user(array['volunteer']::parbon.user_role[]);
  v_params := jsonb_build_object('v', p_vendor_contact_id, 'c', p_budget_child_category_id, 'd', p_bill_date,
                                 'a', p_claimed_amount_paise, 'b', p_bill, 'm', p_comments);
  v_res := parbon.begin_command('submit_claim', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  if p_bill is null or jsonb_typeof(p_bill) <> 'object' then
    raise exception 'A bill attachment is required' using errcode = 'check_violation'; end if;
  perform parbon.lock_event_for_write(parbon.category_event(p_budget_child_category_id));

  insert into parbon.reimbursement_requests(created_by_user_id, submitted_by_user_id, vendor_contact_id,
      budget_child_category_id, bill_date, claimed_amount_paise, comments)
  values (v_actor, v_actor, p_vendor_contact_id, p_budget_child_category_id, p_bill_date, p_claimed_amount_paise, p_comments)
  returning id into v_id;
  perform parbon.attach_files(jsonb_build_array(p_bill || jsonb_build_object('file_kind', 'bill')), p_claim => v_id);

  v_threshold := parbon.approval_threshold_paise();
  v_type := case when p_claimed_amount_paise < v_threshold then 'automatic' else 'explicit_treasurer_approval' end;
  perform parbon.log_detail('claim_submitted', 'reimbursement_request', v_id, null, null,
                           jsonb_build_object('claimed_amount_paise', p_claimed_amount_paise, 'approval_type_required', v_type));
  return parbon.finish_command('submit_claim', p_request_key, v_params, 'reimbursement_request', v_id, null,
    jsonb_build_object('claim_id', v_id, 'approval_type_required', v_type,
                       'warnings', parbon.find_duplicates(null, p_claimed_amount_paise, p_bill_date, p_vendor_contact_id)));
end $$;

-- Resubmit a RETURNED claim under the same request id. Only supplied fields change.
create function parbon.resubmit_claim(p_claim_id uuid, p_vendor_contact_id uuid default null,
  p_budget_child_category_id uuid default null, p_bill_date date default null, p_claimed_amount_paise bigint default null,
  p_comments text default null, p_bill jsonb default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; c parbon.reimbursement_requests; v_cat uuid;
begin
  v_actor := parbon.require_user(array['volunteer']::parbon.user_role[]);
  v_params := jsonb_build_object('id', p_claim_id, 'v', p_vendor_contact_id, 'c', p_budget_child_category_id,
    'd', p_bill_date, 'a', p_claimed_amount_paise, 'm', p_comments, 'b', p_bill);
  v_res := parbon.begin_command('resubmit_claim', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  select * into c from parbon.reimbursement_requests where id = p_claim_id for update;
  if not found then raise exception 'Claim not found'; end if;
  if c.submitted_by_user_id <> v_actor then raise exception 'Only the submitter can resubmit a claim'; end if;
  if c.status <> 'returned' then raise exception 'Only a returned claim can be resubmitted (status is %)', c.status; end if;
  v_cat := coalesce(p_budget_child_category_id, c.budget_child_category_id);
  perform parbon.lock_event_for_write(parbon.category_event(v_cat));

  if p_bill is not null then
    update parbon.supporting_files set is_current = false
    where reimbursement_request_id = p_claim_id and file_kind = 'bill' and is_current;
    perform parbon.attach_files(jsonb_build_array(p_bill || jsonb_build_object('file_kind', 'bill')), p_claim => p_claim_id);
  end if;
  update parbon.reimbursement_requests
     set vendor_contact_id = coalesce(p_vendor_contact_id, vendor_contact_id),
         budget_child_category_id = v_cat,
         bill_date = coalesce(p_bill_date, bill_date),
         claimed_amount_paise = coalesce(p_claimed_amount_paise, claimed_amount_paise),
         comments = coalesce(p_comments, comments),
         status = 'submitted'
   where id = p_claim_id;
  perform parbon.log_detail('claim_resubmitted', 'reimbursement_request', p_claim_id, null,
                           jsonb_build_object('status', 'returned'), jsonb_build_object('status', 'submitted'));
  return parbon.finish_command('resubmit_claim', p_request_key, v_params, 'reimbursement_request', p_claim_id, null,
                              jsonb_build_object('claim_id', p_claim_id));
end $$;

create function parbon.return_claim(p_claim_id uuid, p_reason text, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_params jsonb; v_res jsonb; c parbon.reimbursement_requests; v_actor uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  if p_reason is null or btrim(p_reason) = '' then raise exception 'A reason is required to return a claim'; end if;
  v_params := jsonb_build_object('id', p_claim_id, 'why', p_reason);
  v_res := parbon.begin_command('return_claim', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  select * into c from parbon.reimbursement_requests where id = p_claim_id for update;
  if not found then raise exception 'Claim not found'; end if;
  if c.status <> 'submitted' then raise exception 'Only a submitted claim can be returned (status is %)', c.status; end if;
  update parbon.reimbursement_requests set status = 'returned' where id = p_claim_id;
  perform parbon.log_detail('claim_returned', 'reimbursement_request', p_claim_id, p_reason,
                           jsonb_build_object('status', 'submitted'), jsonb_build_object('status', 'returned', 'decided_by', v_actor));
  return parbon.finish_command('return_claim', p_request_key, v_params, 'reimbursement_request', p_claim_id, p_reason,
                              jsonb_build_object('claim_id', p_claim_id, 'status', 'returned'));
end $$;

create function parbon.reject_claim(p_claim_id uuid, p_reason text, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_params jsonb; v_res jsonb; c parbon.reimbursement_requests; v_actor uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  if p_reason is null or btrim(p_reason) = '' then raise exception 'A reason is required to reject a claim'; end if;
  v_params := jsonb_build_object('id', p_claim_id, 'why', p_reason);
  v_res := parbon.begin_command('reject_claim', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  select * into c from parbon.reimbursement_requests where id = p_claim_id for update;
  if not found then raise exception 'Claim not found'; end if;
  if c.status not in ('submitted','returned') then raise exception 'This claim cannot be rejected (status is %)', c.status; end if;
  update parbon.reimbursement_requests set status = 'rejected' where id = p_claim_id;
  perform parbon.log_detail('claim_rejected', 'reimbursement_request', p_claim_id, p_reason,
                           jsonb_build_object('status', c.status), jsonb_build_object('status', 'rejected', 'decided_by', v_actor));
  return parbon.finish_command('reject_claim', p_request_key, v_params, 'reimbursement_request', p_claim_id, p_reason,
                              jsonb_build_object('claim_id', p_claim_id, 'status', 'rejected'));
end $$;

-- Settle in full. Below the approval threshold qualifies automatically; at or above it,
-- p_approve must be true (explicit Treasurer approval). Partial settlement is rejected.
create function parbon.settle_claim(p_claim_id uuid, p_funding_source text, p_payment_method text, p_paid_on date,
  p_approve boolean default false, p_payment_reference text default null, p_files jsonb default null,
  p_evidence_exception_reason text default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_actor uuid; v_params jsonb; v_res jsonb; c parbon.reimbursement_requests;
  v_threshold bigint; v_type text; v_fund parbon.funding_source; v_method parbon.payment_method; v_exception text;
  v_holder uuid; v_expense uuid; v_has_files boolean;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('id', p_claim_id, 'f', p_funding_source, 'm', p_payment_method, 'd', p_paid_on,
    'ap', p_approve, 'r', p_payment_reference, 'fl', p_files, 'x', p_evidence_exception_reason);
  v_res := parbon.begin_command('settle_claim', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  select * into c from parbon.reimbursement_requests where id = p_claim_id for update;   -- serialises settlement
  if not found then raise exception 'Claim not found'; end if;
  if c.status = 'settled' then raise exception 'This claim is already settled' using errcode = 'unique_violation'; end if;
  if c.status <> 'submitted' then raise exception 'Only a submitted claim can be settled (status is %)', c.status; end if;
  if c.submitted_by_user_id = v_actor then
    raise exception 'Your own reimbursement is recorded as settled with record_own_reimbursement, not through the queue';
  end if;
  perform parbon.lock_event_for_write(parbon.category_event(c.budget_child_category_id));

  v_threshold := parbon.approval_threshold_paise();
  if c.claimed_amount_paise < v_threshold then v_type := 'automatic';
  else
    if not coalesce(p_approve, false) then
      raise exception 'Claims of % paise or more need explicit Treasurer approval', v_threshold using errcode = 'check_violation'; end if;
    v_type := 'explicit_treasurer_approval';
  end if;

  if lower(coalesce(p_payment_method, '')) in ('cheque','check') then
    raise exception 'Cheques are outside v1' using errcode = 'check_violation'; end if;
  v_method := p_payment_method::parbon.payment_method;
  if p_funding_source not in ('committee_bank','treasurer_cash') then
    raise exception 'A claim is settled from committee Bank or Treasurer-held Cash'; end if;
  v_fund := p_funding_source::parbon.funding_source;
  if v_fund = 'treasurer_cash' then
    v_method := 'cash'; v_holder := v_actor;
    perform parbon.lock_holder_and_check(v_holder, c.claimed_amount_paise);
  elsif v_method is null or v_method = 'cash' then
    raise exception 'Bank settlements need a UPI or bank-transfer method'; end if;

  v_has_files := p_files is not null and jsonb_typeof(p_files) = 'array' and jsonb_array_length(p_files) > 0;
  v_exception := parbon.evidence_exception(p_payment_reference, case when v_has_files then '[1]'::jsonb end,
                   p_evidence_exception_reason, true);

  insert into parbon.paid_expenses(created_by_user_id, budget_child_category_id, vendor_contact_id, reimbursement_request_id,
      amount_paise, paid_on, funding_source, payment_method, cash_holder_user_id, status, verified_at, verified_by_user_id,
      payment_reference, comments, evidence_exception_reason, operation_id)
  values (v_actor, c.budget_child_category_id, c.vendor_contact_id, c.id, c.claimed_amount_paise, p_paid_on, v_fund, v_method,
      v_holder, 'posted', now(), v_actor, p_payment_reference, c.comments, v_exception, parbon.current_operation_id())
  returning id into v_expense;
  perform parbon.attach_files(p_files, p_expense => v_expense);

  update parbon.reimbursement_requests set status = 'settled', current_settlement_expense_id = v_expense where id = c.id;
  perform parbon.log_detail('claim_settled', 'reimbursement_request', c.id, v_exception,
                           jsonb_build_object('status', 'submitted'),
                           jsonb_build_object('status', 'settled', 'approval_type', v_type, 'approved_by', v_actor,
                                              'expense_id', v_expense, 'amount_paise', c.claimed_amount_paise));
  return parbon.finish_command('settle_claim', p_request_key, v_params, 'reimbursement_request', c.id, v_exception,
    jsonb_build_object('claim_id', c.id, 'expense_id', v_expense, 'approval_type', v_type,
                       'warnings', parbon.find_duplicates(p_payment_reference, c.claimed_amount_paise, p_paid_on, c.vendor_contact_id)));
end $$;

-- ---------------------------------------------------------------------------
-- Treasurer's OWN reimbursement: record-as-settled in ONE operation.
-- Needs the bill AND proof of the committee-to-Treasurer payment upfront. It never enters the
-- reimbursement queue and the Rs 2,000 approval threshold does not apply (no approver exists).
-- ---------------------------------------------------------------------------
create function parbon.record_own_reimbursement(p_vendor_contact_id uuid, p_budget_child_category_id uuid, p_bill_date date,
  p_amount_paise bigint, p_bill jsonb, p_payment_proof jsonb, p_funding_source text, p_payment_method text,
  p_paid_on date, p_payment_reference text default null, p_comments text default null,
  p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_actor uuid; v_params jsonb; v_res jsonb; v_fund parbon.funding_source; v_method parbon.payment_method;
  v_holder uuid; v_claim uuid; v_expense uuid; v_proof jsonb;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('v', p_vendor_contact_id, 'c', p_budget_child_category_id, 'bd', p_bill_date, 'a', p_amount_paise,
    'b', p_bill, 'pp', p_payment_proof, 'f', p_funding_source, 'm', p_payment_method, 'd', p_paid_on, 'r', p_payment_reference,
    'cm', p_comments);
  v_res := parbon.begin_command('record_own_reimbursement', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  if p_bill is null or jsonb_typeof(p_bill) <> 'object' then
    raise exception 'A bill attachment is required' using errcode = 'check_violation'; end if;
  v_proof := case when p_payment_proof is null then null
                  when jsonb_typeof(p_payment_proof) = 'object' then jsonb_build_array(p_payment_proof)
                  else p_payment_proof end;
  if v_proof is null or jsonb_typeof(v_proof) <> 'array' or jsonb_array_length(v_proof) = 0 then
    raise exception 'Proof of the committee payment to the Treasurer is required upfront (a bill or reference alone is not enough)'
      using errcode = 'check_violation'; end if;
  if exists (select 1 from jsonb_array_elements(v_proof) e
             where e ->> 'file_kind' is not null and e ->> 'file_kind' <> 'payment_proof') then
    raise exception 'The payment-proof field cannot contain an attachment marked as a bill or any other kind - attach the vendor bill separately'
      using errcode = 'check_violation'; end if;
  v_proof := (select jsonb_agg(e || jsonb_build_object('file_kind', 'payment_proof')) from jsonb_array_elements(v_proof) e);
  if lower(coalesce(p_payment_method, '')) in ('cheque','check') then
    raise exception 'Cheques are outside v1' using errcode = 'check_violation'; end if;
  v_method := p_payment_method::parbon.payment_method;
  if p_funding_source not in ('committee_bank','treasurer_cash') then
    raise exception 'Pay from committee Bank or Treasurer-held Cash'; end if;
  v_fund := p_funding_source::parbon.funding_source;
  perform parbon.lock_event_for_write(parbon.category_event(p_budget_child_category_id));
  if v_fund = 'treasurer_cash' then
    v_method := 'cash'; v_holder := v_actor;
    perform parbon.lock_holder_and_check(v_holder, p_amount_paise);
  elsif v_method is null or v_method = 'cash' then
    raise exception 'Bank payments need a UPI or bank-transfer method'; end if;

  insert into parbon.reimbursement_requests(created_by_user_id, submitted_by_user_id, vendor_contact_id,
      budget_child_category_id, bill_date, claimed_amount_paise, comments)
  values (v_actor, v_actor, p_vendor_contact_id, p_budget_child_category_id, p_bill_date, p_amount_paise, p_comments)
  returning id into v_claim;
  perform parbon.attach_files(jsonb_build_array(p_bill || jsonb_build_object('file_kind', 'bill')), p_claim => v_claim);

  insert into parbon.paid_expenses(created_by_user_id, budget_child_category_id, vendor_contact_id, reimbursement_request_id,
      amount_paise, paid_on, funding_source, payment_method, cash_holder_user_id, status, verified_at, verified_by_user_id,
      payment_reference, comments, operation_id)
  values (v_actor, p_budget_child_category_id, p_vendor_contact_id, v_claim, p_amount_paise, p_paid_on, v_fund, v_method,
      v_holder, 'posted', now(), v_actor, p_payment_reference, p_comments, parbon.current_operation_id())
  returning id into v_expense;
  perform parbon.attach_files(v_proof, p_expense => v_expense);

  update parbon.reimbursement_requests set status = 'settled', current_settlement_expense_id = v_expense where id = v_claim;
  perform parbon.log_detail('claim_settled', 'reimbursement_request', v_claim, null, null,
    jsonb_build_object('status', 'settled', 'approval_type', 'treasurer_own_with_proof', 'approved_by', v_actor,
                       'expense_id', v_expense, 'amount_paise', p_amount_paise));
  return parbon.finish_command('record_own_reimbursement', p_request_key, v_params, 'reimbursement_request', v_claim, null,
    jsonb_build_object('claim_id', v_claim, 'expense_id', v_expense, 'approval_type', 'treasurer_own_with_proof',
                       'warnings', parbon.find_duplicates(p_payment_reference, p_amount_paise, p_paid_on, p_vendor_contact_id)));
end $$;

-- ---------------------------------------------------------------------------
-- Direct expenses
--   Treasurer: committee Bank or Treasurer-held Cash, posted at once.
--   Volunteer: from committee cash they hold; PENDING until the Treasurer verifies with proof.
--   No reimbursement is generated.
-- ---------------------------------------------------------------------------
create function parbon.record_expense(p_budget_child_category_id uuid, p_vendor_contact_id uuid, p_amount_paise bigint,
  p_paid_on date, p_funding_source text, p_payment_method text default null, p_payment_reference text default null,
  p_comments text default null, p_evidence_exception_reason text default null, p_files jsonb default null,
  p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_actor uuid; v_role parbon.user_role; v_params jsonb; v_res jsonb; v_fund parbon.funding_source; v_method parbon.payment_method;
  v_status parbon.record_status; v_holder uuid; v_exception text; v_id uuid; v_verified_at timestamptz; v_verified_by uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin','volunteer']::parbon.user_role[]);
  select role into v_role from parbon.app_users where id = v_actor;
  v_params := jsonb_build_object('c', p_budget_child_category_id, 'v', p_vendor_contact_id, 'a', p_amount_paise, 'd', p_paid_on,
    'f', p_funding_source, 'm', p_payment_method, 'r', p_payment_reference, 'cm', p_comments, 'x', p_evidence_exception_reason, 'fl', p_files);
  v_res := parbon.begin_command('record_expense', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  if lower(coalesce(p_payment_method, '')) in ('cheque','check') then
    raise exception 'Cheques are outside v1' using errcode = 'check_violation'; end if;
  v_method := p_payment_method::parbon.payment_method;
  if p_funding_source not in ('committee_bank','treasurer_cash','volunteer_cash') then
    raise exception 'Funding source must be committee_bank, treasurer_cash or volunteer_cash'; end if;
  v_fund := p_funding_source::parbon.funding_source;
  perform parbon.lock_event_for_write(parbon.category_event(p_budget_child_category_id));

  -- Proof of the ACTUAL payment is mandatory for every direct expense (Treasurer or volunteer);
  -- a bill or reference alone fails and no exception overrides it.
  if nullif(btrim(coalesce(p_evidence_exception_reason, '')), '') is not null then
    raise exception 'An exception cannot replace payment proof for a direct expense' using errcode = 'check_violation'; end if;
  if not parbon.files_have_payment_proof(p_files) then
    raise exception 'Proof of the actual payment (payment proof) is required - a bill or reference alone is not enough'
      using errcode = 'check_violation'; end if;
  if v_role = 'treasurer_admin' then
    if v_fund = 'volunteer_cash' then raise exception 'The Treasurer records Bank or Treasurer-held Cash expenses'; end if;
    v_status := 'posted'; v_verified_at := now(); v_verified_by := v_actor;
  else
    if v_fund <> 'volunteer_cash' then raise exception 'Volunteers record expenses paid from cash they hold'; end if;
    v_status := 'pending';
  end if;
  if v_fund = 'committee_bank' then
    if v_method is null or v_method = 'cash' then raise exception 'Bank expenses need a UPI or bank-transfer method'; end if;
  else
    v_method := 'cash'; v_holder := v_actor;
    if v_status = 'posted' then perform parbon.lock_holder_and_check(v_holder, p_amount_paise); end if;
  end if;

  insert into parbon.paid_expenses(created_by_user_id, budget_child_category_id, vendor_contact_id, amount_paise, paid_on,
      funding_source, payment_method, cash_holder_user_id, status, verified_at, verified_by_user_id, payment_reference,
      comments, evidence_exception_reason, operation_id)
  values (v_actor, p_budget_child_category_id, p_vendor_contact_id, p_amount_paise, p_paid_on, v_fund, v_method, v_holder,
      v_status, v_verified_at, v_verified_by, p_payment_reference, p_comments, v_exception, parbon.current_operation_id())
  returning id into v_id;
  perform parbon.attach_files(p_files, p_expense => v_id);
  perform parbon.log_detail('expense_recorded', 'paid_expense', v_id, v_exception, null,
                           jsonb_build_object('status', v_status, 'funding_source', v_fund, 'amount_paise', p_amount_paise));
  if v_status = 'pending' then
    perform parbon.log_detail('vendor_payment_declared', 'paid_expense', v_id, null, null,
                             jsonb_build_object('declared_by_user_id', v_actor, 'declared_at', now()));
  end if;
  return parbon.finish_command('record_expense', p_request_key, v_params, 'paid_expense', v_id, v_exception,
    jsonb_build_object('expense_id', v_id, 'status', v_status,
                       'warnings', parbon.find_duplicates(p_payment_reference, p_amount_paise, p_paid_on, p_vendor_contact_id)));
end $$;

-- Treasurer verifies a volunteer's vendor payment from held cash. Proof is mandatory (no exception).
create function parbon.verify_volunteer_expense(p_expense_id uuid, p_payment_reference text default null,
  p_files jsonb default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; x parbon.paid_expenses; v_ref text;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('id', p_expense_id, 'r', p_payment_reference, 'fl', p_files);
  v_res := parbon.begin_command('verify_volunteer_expense', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  select * into x from parbon.paid_expenses where id = p_expense_id for update;
  if not found then raise exception 'Expense not found'; end if;
  if x.status <> 'pending' or x.funding_source <> 'volunteer_cash' then
    raise exception 'Only a pending volunteer-cash expense can be verified here'; end if;
  perform parbon.lock_event_for_write(parbon.category_event(x.budget_child_category_id));

  perform parbon.attach_files(p_files, p_expense => p_expense_id);
  if not parbon.has_payment_proof(p_expense => p_expense_id) then
    raise exception 'Proof of the actual payment is mandatory to verify a volunteer vendor payment (a bill alone is not enough)'
      using errcode = 'check_violation'; end if;
  perform parbon.lock_holder_and_check(x.cash_holder_user_id, x.amount_paise);

  v_ref := coalesce(nullif(btrim(p_payment_reference), ''), x.payment_reference);
  update parbon.paid_expenses set status = 'posted', verified_at = now(), verified_by_user_id = v_actor, payment_reference = v_ref
  where id = p_expense_id;
  perform parbon.log_detail('expense_verified', 'paid_expense', p_expense_id, null,
                           jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'posted'));
  perform parbon.log_detail('vendor_payment_confirmed', 'paid_expense', p_expense_id, null,
                           jsonb_build_object('declared_by_user_id', x.created_by_user_id),
                           jsonb_build_object('confirmed_by_user_id', v_actor, 'confirmed_at', now()));
  return parbon.finish_command('verify_volunteer_expense', p_request_key, v_params, 'paid_expense', p_expense_id, null,
                              jsonb_build_object('expense_id', p_expense_id, 'status', 'posted'));
end $$;

commit;
