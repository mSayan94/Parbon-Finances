-- Direct vendor payments are open to both the Treasurer and Volunteer personas again (migration 042 restricted them to the Treasurer).
-- What stays closed: volunteer-to-volunteer payment. A volunteer cannot create a reimbursement or a direct payment for another volunteer.
-- Bodies are unchanged from 039 (submit_reimbursement) and 041 (record_d2v_expense) apart from the new check after the on-behalf-of permission.

create or replace function public.submit_reimbursement(
  p_year_id uuid,
  p_category_id uuid,
  p_vendor_id uuid,
  p_description text,
  p_bill_amount numeric,
  p_claim_amount numeric,
  p_invoice_no text default null,
  p_bill_date date default null,
  p_paid_to_vendor_on date default null,
  p_event_id uuid default null,
  p_activity_id uuid default null,
  p_is_unplanned boolean default false,
  p_unplanned_reason text default null,
  p_created_for uuid default null,
  p_proof jsonb default null,
  p_parent_expense_id uuid default null,
  p_vendor_txn_ref text default null,
  p_notes text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := app.active_org();
  v_for uuid := coalesce(p_created_for, v_uid);
  v_parent public.expenses;
  v_threshold numeric := app.setting_num('approval.threshold', 0);
  v_over boolean := false;
  v_unallocated boolean := false;
  v_auto boolean := false;
  v_exp_id uuid;
  v_claim_id uuid;
  v_claimed numeric := 0;
  v_no text;
  v_kind uuid;
  v_admin record;
begin
  perform app.require_permission('expense.submit');
  if p_created_for is not null and p_created_for <> v_uid then
    perform app.require_permission('obo.submit');
  end if;
  -- A volunteer cannot pay or create an entry for another volunteer; only the Treasurer persona may act for someone else.
  if p_created_for is not null and p_created_for <> v_uid and coalesce(app.active_persona(), 'volunteer') <> 'admin_treasurer'
     and exists (select 1 from public.organisation_memberships om where om.user_id = p_created_for and om.organisation_id = v_org and om.persona = 'volunteer') then
    raise exception 'a volunteer cannot create a payment for another volunteer' using errcode = '42501';
  end if;
  perform app.check_amount(p_claim_amount);

  if p_parent_expense_id is not null then
    select * into v_parent from public.expenses where id = p_parent_expense_id and organisation_id = v_org for update;
    if not found then raise exception 'parent expense not found'; end if;
    if v_parent.expense_kind <> 'reimbursement' then
      raise exception 'instalment reimbursement can only link to a reimbursement parent expense' using errcode = '22023';
    end if;
    if v_parent.status in ('rejected', 'cancelled') then
      raise exception 'cannot claim against a % expense', v_parent.status using errcode = '55000';
    end if;
    select coalesce(sum(amount), 0) into v_claimed
    from public.expense_reimbursements
    where expense_id = v_parent.id and status not in ('rejected', 'cancelled');
    if v_claimed + p_claim_amount > v_parent.bill_amount then
      raise exception 'claims total (%) would exceed parent bill (%)', v_claimed + p_claim_amount, v_parent.bill_amount using errcode = '22003';
    end if;
    v_exp_id := v_parent.id;
    v_over := v_parent.is_over_budget;
    v_auto := (v_parent.bill_amount <= v_threshold) and not v_over and not v_parent.is_unplanned;
  else
    if p_year_id is null or p_category_id is null then
      raise exception 'year and category are required' using errcode = '22004';
    end if;
    if nullif(btrim(coalesce(p_description, '')), '') is null then
      raise exception 'a description is required' using errcode = '22004';
    end if;
    perform app.check_amount(p_bill_amount);
    if p_claim_amount > p_bill_amount then
      raise exception 'reimbursement claim (%) cannot exceed bill amount (%)', p_claim_amount, p_bill_amount using errcode = '22003';
    end if;
    perform app.check_date(coalesce(p_bill_date, p_paid_to_vendor_on, app.local_today()), p_year_id);
    if not exists (select 1 from public.expense_categories where id = p_category_id and is_active) then
      raise exception 'unknown or inactive expense category';
    end if;
    if p_is_unplanned and nullif(btrim(coalesce(p_unplanned_reason, '')), '') is null then
      raise exception 'a reason is required for an unplanned expense' using errcode = '22004';
    end if;
    if p_proof is null or jsonb_typeof(p_proof) <> 'object' or nullif(p_proof ->> 'storage_path', '') is null then
      raise exception 'attach at least one supporting document (vendor bill or payment proof)' using errcode = '22004';
    end if;

    v_unallocated := (p_activity_id is null);
    if p_event_id is not null and p_activity_id is not null then
      v_over := app.is_activity_over_budget(v_org, p_event_id, p_activity_id, p_bill_amount);
    end if;
    v_auto := (p_bill_amount <= v_threshold) and not v_over and not coalesce(p_is_unplanned, false);
    v_no := app.next_doc_no('expense', p_year_id);

    perform app.audit_ctx('submit_reimbursement', p_notes);
    insert into public.expenses (
      doc_no, year_id, category_id, vendor_id, description, bill_amount, invoice_no, bill_date,
      status, approvals_required, auto_approved, unbudgeted, requested_by, created_for,
      expense_kind, event_id, activity_id, is_unplanned, unplanned_reason, is_unallocated, is_over_budget
    ) values (
      v_no, p_year_id, p_category_id, p_vendor_id, btrim(p_description), p_bill_amount,
      nullif(btrim(coalesce(p_invoice_no, '')), ''), coalesce(p_bill_date, p_paid_to_vendor_on, app.local_today()),
      case when v_auto then 'approved' else 'submitted' end,
      case when v_auto then 0 else 1 end,
      v_auto, v_unallocated, v_uid, v_for,
      'reimbursement', p_event_id, p_activity_id, coalesce(p_is_unplanned, false),
      nullif(btrim(coalesce(p_unplanned_reason, '')), ''), v_unallocated, v_over
    ) returning id into v_exp_id;

    insert into public.expense_classification (expense_id, is_planned, unplanned_reason, is_emergency, event_id)
    values (v_exp_id, not coalesce(p_is_unplanned, false), nullif(btrim(coalesce(p_unplanned_reason, '')), ''), false, p_event_id)
    on conflict (expense_id) do nothing;
  end if;

  if (p_proof is null or jsonb_typeof(p_proof) <> 'object' or nullif(p_proof ->> 'storage_path', '') is null)
     and not app.has_active_proof('expense', v_exp_id) then
    raise exception 'attach supporting bill or payment proof for this reimbursement' using errcode = '22004';
  end if;

  perform app.audit_ctx('submit_reimbursement_claim', p_notes);
  insert into public.expense_reimbursements (
    organisation_id, expense_id, year_id, amount, paid_to_vendor_on, vendor_txn_ref, notes,
    created_by, created_for, status, auto_approved
  ) values (
    v_org, v_exp_id, coalesce(v_parent.year_id, p_year_id), p_claim_amount,
    coalesce(p_paid_to_vendor_on, p_bill_date, app.local_today()),
    nullif(btrim(coalesce(p_vendor_txn_ref, '')), ''), nullif(btrim(coalesce(p_notes, '')), ''),
    v_uid, v_for,
    case when v_auto then 'pending_disbursement' else 'pending_approval' end,
    v_auto
  ) returning id into v_claim_id;

  if p_proof is not null and jsonb_typeof(p_proof) = 'object' and nullif(p_proof ->> 'storage_path', '') is not null then
    v_kind := (p_proof ->> 'kind_id')::uuid;
    perform public.attach_proof(
      v_kind, p_proof ->> 'storage_path', p_proof ->> 'file_name', p_proof ->> 'mime',
      (p_proof ->> 'size_bytes')::int, p_proof ->> 'sha256',
      null, case when p_parent_expense_id is null then v_exp_id else null end, null, null, null,
      case when p_parent_expense_id is not null then v_claim_id else null end
    );
  end if;

  if not v_auto then
    for v_admin in
      select m.user_id from public.organisation_memberships m
      where m.organisation_id = v_org and m.status = 'active' and m.persona = 'admin_treasurer'
        and m.user_id <> v_uid and m.user_id <> v_for
    loop
      insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
      values (v_org, v_admin.user_id, 'reimbursement_approval',
              'Reimbursement needs approval' || case when v_over then ' (Over budget)' else '' end,
              coalesce(v_parent.description, btrim(p_description)),
              jsonb_build_object('expense_id', v_exp_id, 'reimbursement_id', v_claim_id, 'over_budget', v_over));
    end loop;
  end if;

  perform app.audit_ctx(null, null);
  return jsonb_build_object('expense_id', v_exp_id, 'reimbursement_id', v_claim_id, 'auto_approved', v_auto);
end $$;

create or replace function public.record_d2v_expense(
  p_year_id uuid,
  p_category_id uuid,
  p_vendor_id uuid,
  p_description text,
  p_bill_amount numeric,
  p_pay_amount numeric,
  p_mode_id uuid,
  p_paid_on date,
  p_invoice_no text default null,
  p_bill_date date default null,
  p_txn_ref text default null,
  p_event_id uuid default null,
  p_activity_id uuid default null,
  p_is_unplanned boolean default false,
  p_unplanned_reason text default null,
  p_created_for uuid default null,
  p_bill_proof jsonb default null,
  p_payment_proof jsonb default null,
  p_no_evidence_justification text default null,
  p_notes text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := app.active_org();
  v_persona text := coalesce(app.active_persona(), 'volunteer');
  v_for uuid := coalesce(p_created_for, v_uid);
  v_is_treasurer boolean := (v_persona = 'admin_treasurer') and app.has_permission('expense.pay');
  v_has_bill boolean := (p_bill_proof is not null and jsonb_typeof(p_bill_proof) = 'object' and nullif(p_bill_proof ->> 'storage_path', '') is not null);
  v_has_pay boolean := (p_payment_proof is not null and jsonb_typeof(p_payment_proof) = 'object' and nullif(p_payment_proof ->> 'storage_path', '') is not null);
  v_no_ev_reason text := nullif(btrim(coalesce(p_no_evidence_justification, '')), '');
  v_over boolean := false;
  v_unallocated boolean := (p_activity_id is null);
  v_no text;
  v_exp_id uuid;
  v_pay_id uuid;
  v_mode public.payment_modes;
  v_acct uuid;
  v_fb uuid;
  v_admin record;
begin
  perform app.require_permission('expense.d2v_submit');
  if p_created_for is not null and p_created_for <> v_uid then
    perform app.require_permission('obo.submit');
  end if;
  -- A volunteer cannot pay or create an entry for another volunteer; only the Treasurer persona may act for someone else.
  if p_created_for is not null and p_created_for <> v_uid and coalesce(app.active_persona(), 'volunteer') <> 'admin_treasurer'
     and exists (select 1 from public.organisation_memberships om where om.user_id = p_created_for and om.organisation_id = v_org and om.persona = 'volunteer') then
    raise exception 'a volunteer cannot create a payment for another volunteer' using errcode = '42501';
  end if;
  if p_year_id is null or p_category_id is null or p_mode_id is null then
    raise exception 'year, category and payment mode are required' using errcode = '22004';
  end if;
  if nullif(btrim(coalesce(p_description, '')), '') is null then
    raise exception 'a description is required' using errcode = '22004';
  end if;
  perform app.check_amount(p_bill_amount);
  perform app.check_amount(p_pay_amount);
  if p_pay_amount > p_bill_amount then
    raise exception 'payment amount cannot exceed bill amount' using errcode = '22003';
  end if;
  perform app.check_date(p_paid_on, p_year_id);

  select * into v_mode from public.payment_modes where id = p_mode_id and is_active and organisation_id = v_org;
  if not found then raise exception 'unknown or inactive payment mode'; end if;
  select id into v_acct from public.accounts where id = v_mode.default_account_id and is_active and type <> 'pass_through';
  if v_acct is null then raise exception 'payment mode has no active Bank or Cash account'; end if;

  if p_is_unplanned and nullif(btrim(coalesce(p_unplanned_reason, '')), '') is null then
    raise exception 'a reason is required for an unplanned expense' using errcode = '22004';
  end if;

  -- Evidence rules (§16.3 & §16.4):
  -- Volunteer-recorded D2V MUST have payment/UPI proof for Treasurer verification.
  if not v_is_treasurer and not v_has_pay then
    raise exception 'payment/UPI proof is required when a volunteer records a Direct Vendor Payment' using errcode = '22004';
  end if;
  -- Treasurer without any proof must provide mandatory justification (no-proof exception).
  if v_is_treasurer and not v_has_bill and not v_has_pay and v_no_ev_reason is null then
    raise exception 'attach supporting evidence or provide a mandatory justification for no supporting evidence' using errcode = '22004';
  end if;

  if p_event_id is not null and p_activity_id is not null then
    v_over := app.is_activity_over_budget(v_org, p_event_id, p_activity_id, p_bill_amount);
  end if;

  v_no := app.next_doc_no('expense', p_year_id);
  perform app.audit_ctx('record_d2v_expense', coalesce(v_no_ev_reason, p_notes));

  insert into public.expenses (
    doc_no, year_id, category_id, vendor_id, description, bill_amount, invoice_no, bill_date,
    status, approvals_required, auto_approved, unbudgeted, requested_by, created_for,
    expense_kind, event_id, activity_id, is_unplanned, unplanned_reason, is_unallocated, is_over_budget,
    no_evidence_exception, no_evidence_justification,
    d2v_payment_mode_id, d2v_paid_on, d2v_txn_ref
  ) values (
    v_no, p_year_id, p_category_id, p_vendor_id, btrim(p_description), p_bill_amount,
    nullif(btrim(coalesce(p_invoice_no, '')), ''), coalesce(p_bill_date, p_paid_on),
    case
      when not v_is_treasurer then 'pending_verification'
      when p_pay_amount = p_bill_amount then 'paid'
      else 'approved'
    end,
    0, v_is_treasurer, v_unallocated, v_uid, v_for,
    'd2v', p_event_id, p_activity_id, coalesce(p_is_unplanned, false),
    nullif(btrim(coalesce(p_unplanned_reason, '')), ''), v_unallocated, v_over,
    (v_is_treasurer and not v_has_bill and not v_has_pay), v_no_ev_reason,
    p_mode_id, p_paid_on, nullif(btrim(coalesce(p_txn_ref, '')), '')
  ) returning id into v_exp_id;

  insert into public.expense_classification (expense_id, is_planned, unplanned_reason, is_emergency, event_id)
  values (v_exp_id, not coalesce(p_is_unplanned, false), nullif(btrim(coalesce(p_unplanned_reason, '')), ''), false, p_event_id)
  on conflict (expense_id) do nothing;

  if v_has_bill then
    perform public.attach_proof(
      (p_bill_proof ->> 'kind_id')::uuid, p_bill_proof ->> 'storage_path', p_bill_proof ->> 'file_name',
      p_bill_proof ->> 'mime', (p_bill_proof ->> 'size_bytes')::int, p_bill_proof ->> 'sha256',
      null, v_exp_id, null, null, null, null
    );
  end if;

  if v_is_treasurer then
    select id into v_fb from public.funded_by_types where organisation_id = v_org and not is_donor_funded and is_active order by sort_order limit 1;
    insert into public.expense_payments (
      expense_id, year_id, amount, mode_id, funded_by_id, account_id, paid_on, txn_ref, no_bill_reason, paid_by, status
    ) values (
      v_exp_id, p_year_id, p_pay_amount, p_mode_id, v_fb, v_acct, p_paid_on,
      nullif(btrim(coalesce(p_txn_ref, '')), ''), v_no_ev_reason, v_uid, 'posted'
    ) returning id into v_pay_id;
    perform app.post_ledger(p_year_id, v_acct, p_paid_on, 'out', p_pay_amount, 'expense_payment', v_pay_id, v_no);

    if v_has_pay then
      perform public.attach_proof(
        (p_payment_proof ->> 'kind_id')::uuid, p_payment_proof ->> 'storage_path', p_payment_proof ->> 'file_name',
        p_payment_proof ->> 'mime', (p_payment_proof ->> 'size_bytes')::int, p_payment_proof ->> 'sha256',
        null, null, v_pay_id, null, null, null
      );
    end if;
  else
    -- Attach payment proof directly to parent expense while awaiting Treasurer verification.
    if v_has_pay then
      perform public.attach_proof(
        (p_payment_proof ->> 'kind_id')::uuid, p_payment_proof ->> 'storage_path', p_payment_proof ->> 'file_name',
        p_payment_proof ->> 'mime', (p_payment_proof ->> 'size_bytes')::int, p_payment_proof ->> 'sha256',
        null, v_exp_id, null, null, null, null
      );
    end if;
    for v_admin in
      select m.user_id from public.organisation_memberships m
      where m.organisation_id = v_org and m.status = 'active' and m.persona = 'admin_treasurer'
        and m.user_id <> v_uid and m.user_id <> v_for
    loop
      insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
      values (v_org, v_admin.user_id, 'd2v_verification',
              'D2V payment pending verification: ' || v_no,
              btrim(p_description),
              jsonb_build_object('expense_id', v_exp_id));
    end loop;
  end if;

  perform app.audit_ctx(null, null);
  return v_exp_id;
end $$;
