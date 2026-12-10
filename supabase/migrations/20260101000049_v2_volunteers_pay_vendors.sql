-- Fundamentals (confirmed by the treasurer):
--  * Volunteers pay vendors. Every holder of expense.submit may record a direct vendor payment (the Treasurer verifies it); it no longer needs expense.d2v_submit as well.
--  * A volunteer logs a payment to a vendor in one of three ways: own money (a reimbursement request; the Treasurer's approval settles it and takes it from the account), committee funds (posted and deducted at once, no approval for now) or paid by a sponsor (goes to an approver, then booked as income and expense with the fund unchanged). The Treasurer logs a sponsor-paid bill and it is booked at once.
--  * Any holder of expense.submit may log a sponsor-paid bill; sponsorship.record is not needed.
--  * The Treasurer pays a vendor, or reimburses a volunteer for an expense already made (unchanged).
-- Bodies are unchanged from 043 and 048 apart from the permission checks.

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
  -- A volunteer's payment from committee funds is posted and deducted at once; no approval for now. Set d2v.volunteer_needs_verification to 1 to bring the verification step back.
  v_post boolean := ((v_persona = 'admin_treasurer') and app.has_permission('expense.pay')) or app.setting_num('d2v.volunteer_needs_verification', 0) = 0;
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
  -- Every volunteer pays vendors, so anyone who may enter expenses may record a direct vendor payment; the separate switch stays for people who may only do this.
  if not (app.has_permission('expense.d2v_submit') or app.has_permission('expense.submit')) then
    raise exception 'permission denied: expense.submit' using errcode = '42501';
  end if;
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
      when not v_post then 'pending_verification'
      when p_pay_amount = p_bill_amount then 'paid'
      else 'approved'
    end,
    0, v_post, v_unallocated, v_uid, v_for,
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

  if v_post then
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

alter table public.expenses
  add column if not exists paid_by_sponsor_id uuid references public.sponsors (id),
  add column if not exists sponsor_paid_on    date,
  add column if not exists sponsor_txn_ref    text;

-- Books a bill a sponsor paid straight to the vendor: income (the sponsor's payment) and expense in the same breath, so the committee fund does not change.
create or replace function app.settle_sponsor_paid_expense(p_expense uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.expenses; v_fb uuid; v_mode uuid; v_pass uuid; v_sp uuid; v_pay uuid;
begin
  select * into e from public.expenses where id = p_expense for update;
  if not found or e.paid_by_sponsor_id is null then return; end if;
  if exists (select 1 from public.expense_payments where expense_id = e.id) then return; end if;
  select id into v_fb from public.funded_by_types where organisation_id = e.organisation_id and is_donor_funded and is_active order by sort_order limit 1;
  if v_fb is null then raise exception 'no active "funded by" type for a donor or sponsor is set up'; end if;
  v_mode := app.na_payment_mode(e.organisation_id);
  select id into v_pass from public.accounts where organisation_id = e.organisation_id and type = 'pass_through' and is_active order by sort_order, name limit 1;
  if v_pass is null then raise exception 'no active pass-through account is set up'; end if;
  select st.sponsorship_id into v_sp from public.v_sponsorship_status st
   join public.sponsorships s on s.id = st.sponsorship_id
   where st.year_id = e.year_id and st.sponsor_id = e.paid_by_sponsor_id and st.event_id = e.event_id and s.status = 'active' and st.outstanding > 0
   order by s.created_at, s.id limit 1;
  if v_sp is null then
    insert into public.sponsorships (year_id, sponsor_id, package_id, event_id, committed_amount, benefits)
    values (e.year_id, e.paid_by_sponsor_id, null, e.event_id, e.bill_amount, null) returning id into v_sp;
  end if;
  insert into public.expense_payments (expense_id, year_id, amount, mode_id, funded_by_id, sponsor_id, sponsorship_id, account_id, paid_on, txn_ref, paid_by, status)
  values (e.id, e.year_id, e.bill_amount, v_mode, v_fb, e.paid_by_sponsor_id, v_sp, v_pass, coalesce(e.sponsor_paid_on, e.bill_date), e.sponsor_txn_ref, e.requested_by, 'posted')
  returning id into v_pay;
  perform app.post_ledger(e.year_id, v_pass, coalesce(e.sponsor_paid_on, e.bill_date), 'in',  e.bill_amount, 'donor_funded_in',  v_pay, e.doc_no);
  perform app.post_ledger(e.year_id, v_pass, coalesce(e.sponsor_paid_on, e.bill_date), 'out', e.bill_amount, 'donor_funded_out', v_pay, e.doc_no);
  update public.expenses set status = 'paid' where id = e.id and status = 'approved';
end $$;

-- When the approver approves a bill a sponsor paid, it is booked then.
create or replace function app.expense_sponsor_settle() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.paid_by_sponsor_id is not null and new.status = 'approved' and old.status is distinct from 'approved' then
    perform app.settle_sponsor_paid_expense(new.id);
  end if;
  return null;
end $$;
drop trigger if exists expenses_zz_sponsor_settle on public.expenses;
create trigger expenses_zz_sponsor_settle after update of status on public.expenses for each row execute function app.expense_sponsor_settle();

-- The Treasurer logs a bill a sponsor paid and it is booked at once. A volunteer's goes to an approver first (the usual approval rules and maker-checker); it is booked when approved.
create or replace function public.record_sponsor_paid_expense(
  p_year_id uuid, p_sponsor_id uuid, p_event_id uuid, p_category_id uuid, p_vendor_id uuid, p_description text, p_amount numeric,
  p_paid_on date, p_invoice_no text default null, p_bill_date date default null, p_txn_ref text default null,
  p_is_unplanned boolean default false, p_unplanned_reason text default null, p_bill_proof jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_org uuid := app.active_org();
  v_is_treasurer boolean := (coalesce(app.active_persona(), 'volunteer') = 'admin_treasurer') and app.has_permission('expense.pay');
  v_has_bill boolean := (p_bill_proof is not null and jsonb_typeof(p_bill_proof) = 'object' and nullif(p_bill_proof ->> 'storage_path', '') is not null);
  v_sp uuid; v_new boolean := false; v_no text; v_exp uuid; v_pay uuid; v_fb uuid; v_mode uuid; v_pass uuid; v_over boolean := false; v_status text;
begin
  perform app.require_permission('expense.submit');
  if p_event_id is null then raise exception 'a sponsorship must be against an event' using errcode = '22004'; end if;
  if p_year_id is null or p_category_id is null or p_vendor_id is null then raise exception 'year, category and vendor are required' using errcode = '22004'; end if;
  if nullif(btrim(coalesce(p_description, '')), '') is null then raise exception 'a description is required' using errcode = '22004'; end if;
  perform app.check_amount(p_amount);
  perform app.check_date(coalesce(p_bill_date, p_paid_on), p_year_id);
  perform app.check_date(p_paid_on, p_year_id);
  if not v_has_bill then raise exception 'attach the bill first' using errcode = '22004'; end if;
  if p_is_unplanned and nullif(btrim(coalesce(p_unplanned_reason, '')), '') is null then raise exception 'a reason is required for an unplanned expense' using errcode = '22004'; end if;
  if not exists (select 1 from public.sponsors where id = p_sponsor_id and is_active) then raise exception 'unknown or inactive sponsor'; end if;
  select id into v_fb from public.funded_by_types where organisation_id = v_org and is_donor_funded and is_active order by sort_order limit 1;
  if v_fb is null then raise exception 'no active "funded by" type for a donor or sponsor is set up'; end if;
  v_mode := app.na_payment_mode(v_org);
  select id into v_pass from public.accounts where organisation_id = v_org and type = 'pass_through' and is_active order by sort_order, name limit 1;
  if v_pass is null then raise exception 'no active pass-through account is set up'; end if;

  v_no := app.next_doc_no('expense', p_year_id);
  perform app.audit_ctx('record_sponsor_paid_expense', null);

  if not v_is_treasurer then
    -- A volunteer's entry waits for an approver; the sponsor's promise and the booking happen on approval.
    insert into public.expenses (doc_no, year_id, category_id, vendor_id, description, bill_amount, invoice_no, bill_date,
      status, approvals_required, auto_approved, unbudgeted, requested_by, created_for, event_id, is_unplanned, unplanned_reason, is_unallocated, is_over_budget,
      paid_by_sponsor_id, sponsor_paid_on, sponsor_txn_ref)
    values (v_no, p_year_id, p_category_id, p_vendor_id, btrim(p_description), p_amount, nullif(btrim(coalesce(p_invoice_no, '')), ''), coalesce(p_bill_date, p_paid_on),
      'submitted', 1, false, true, v_uid, v_uid, p_event_id, coalesce(p_is_unplanned, false), nullif(btrim(coalesce(p_unplanned_reason, '')), ''), true, v_over,
      p_sponsor_id, p_paid_on, nullif(btrim(coalesce(p_txn_ref, '')), ''))
    returning id, status into v_exp, v_status;
    insert into public.expense_classification (expense_id, is_planned, unplanned_reason, is_emergency, event_id)
    values (v_exp, not coalesce(p_is_unplanned, false), nullif(btrim(coalesce(p_unplanned_reason, '')), ''), false, p_event_id) on conflict (expense_id) do nothing;
    perform public.attach_proof((p_bill_proof ->> 'kind_id')::uuid, p_bill_proof ->> 'storage_path', p_bill_proof ->> 'file_name', p_bill_proof ->> 'mime',
      (p_bill_proof ->> 'size_bytes')::int, p_bill_proof ->> 'sha256', null, v_exp, null, null, null, null);
    -- Under an approval limit the rules may already have approved it; then it is booked now.
    if v_status = 'approved' then perform app.settle_sponsor_paid_expense(v_exp); end if;
    perform app.audit_ctx(null, null);
    return jsonb_build_object('expense_id', v_exp, 'pending_approval', v_status <> 'approved');
  end if;

  select st.sponsorship_id into v_sp from public.v_sponsorship_status st
   join public.sponsorships s on s.id = st.sponsorship_id
   where st.year_id = p_year_id and st.sponsor_id = p_sponsor_id and st.event_id = p_event_id and s.status = 'active' and st.outstanding > 0
   order by s.created_at, s.id limit 1;
  if v_sp is null then
    insert into public.sponsorships (year_id, sponsor_id, package_id, event_id, committed_amount, benefits)
    values (p_year_id, p_sponsor_id, null, p_event_id, p_amount, null) returning id into v_sp;
    v_new := true;
  end if;
  insert into public.expenses (doc_no, year_id, category_id, vendor_id, description, bill_amount, invoice_no, bill_date,
    status, approvals_required, auto_approved, unbudgeted, requested_by, created_for, event_id, is_unplanned, unplanned_reason, is_unallocated, is_over_budget)
  values (v_no, p_year_id, p_category_id, p_vendor_id, btrim(p_description), p_amount, nullif(btrim(coalesce(p_invoice_no, '')), ''), coalesce(p_bill_date, p_paid_on),
    'paid', 0, true, true, v_uid, v_uid, p_event_id, coalesce(p_is_unplanned, false), nullif(btrim(coalesce(p_unplanned_reason, '')), ''), true, v_over)
  returning id into v_exp;
  insert into public.expense_classification (expense_id, is_planned, unplanned_reason, is_emergency, event_id)
  values (v_exp, not coalesce(p_is_unplanned, false), nullif(btrim(coalesce(p_unplanned_reason, '')), ''), false, p_event_id) on conflict (expense_id) do nothing;
  perform public.attach_proof((p_bill_proof ->> 'kind_id')::uuid, p_bill_proof ->> 'storage_path', p_bill_proof ->> 'file_name', p_bill_proof ->> 'mime',
    (p_bill_proof ->> 'size_bytes')::int, p_bill_proof ->> 'sha256', null, v_exp, null, null, null, null);
  insert into public.expense_payments (expense_id, year_id, amount, mode_id, funded_by_id, sponsor_id, sponsorship_id, account_id, paid_on, txn_ref, paid_by, status)
  values (v_exp, p_year_id, p_amount, v_mode, v_fb, p_sponsor_id, v_sp, v_pass, p_paid_on, nullif(btrim(coalesce(p_txn_ref, '')), ''), v_uid, 'posted')
  returning id into v_pay;
  perform app.post_ledger(p_year_id, v_pass, p_paid_on, 'in',  p_amount, 'donor_funded_in',  v_pay, v_no);
  perform app.post_ledger(p_year_id, v_pass, p_paid_on, 'out', p_amount, 'donor_funded_out', v_pay, v_no);
  perform app.audit_ctx(null, null);
  return jsonb_build_object('expense_id', v_exp, 'sponsorship_id', v_sp, 'payment_id', v_pay, 'new_promise', v_new, 'pending_approval', false);
end $$;

-- A reimbursement the Treasurer approves is settled in the same step: the payment is posted as an expense and taken from the account of the chosen payment mode.
create or replace function public.approve_reimbursement_and_pay(p_claim_id uuid, p_mode_id uuid, p_comment text default null, p_txn_ref text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_permission('expense.approve');
  perform app.require_permission('expense.pay');
  perform public.approve_reimbursement(p_claim_id, p_comment);
  return public.mark_reimbursement_paid(p_claim_id, p_mode_id, p_txn_ref);
end $$;
revoke all on function public.approve_reimbursement_and_pay(uuid, uuid, text, text) from public, anon;
grant execute on function public.approve_reimbursement_and_pay(uuid, uuid, text, text) to authenticated;

-- A volunteer who enters expenses must be able to choose a sponsor, or add one by name, when logging a bill a sponsor paid.
drop policy sponsors_read on public.sponsors;
create policy sponsors_read on public.sponsors for select to authenticated
  using (app.has_permission('sponsorship.record') or app.has_permission('money.read_all') or app.has_permission('expense.submit'));
drop policy sponsors_ins on public.sponsors;
create policy sponsors_ins on public.sponsors for insert to authenticated
  with check (app.has_permission('sponsorship.record') or app.has_permission('expense.submit'));
