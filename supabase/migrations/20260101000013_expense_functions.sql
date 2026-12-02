-- Expense workflow: submit -> (approve) -> pay -> (void payment).

create function public.submit_expense(
  p_year_id uuid, p_category_id uuid, p_vendor_id uuid, p_description text, p_bill_amount numeric,
  p_invoice_no text, p_bill_date date, p_notes text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_id uuid; v_threshold numeric := app.setting_num('approval.threshold', 0);
  v_required int := app.setting_num('approval.required_count', 1)::int; v_auto boolean; v_unbudgeted boolean;
begin
  perform app.require_permission('expense.submit');
  perform app.audit_ctx('submit_expense', null);
  if p_year_id is null or p_category_id is null then raise exception 'year and category are required' using errcode = '22004'; end if;
  if nullif(btrim(coalesce(p_description, '')), '') is null then raise exception 'a description is required' using errcode = '22004'; end if;
  perform app.check_amount(p_bill_amount);
  perform app.check_date(p_bill_date, p_year_id);
  if not exists (select 1 from public.expense_categories where id = p_category_id and is_active) then
    raise exception 'unknown or inactive expense category';
  end if;
  if p_vendor_id is not null and not exists (select 1 from public.vendors where id = p_vendor_id and is_active) then
    raise exception 'unknown or inactive vendor';
  end if;

  v_unbudgeted := not exists (select 1 from public.budget_lines where year_id = p_year_id and category_id = p_category_id and is_current);
  if v_unbudgeted and not app.setting_bool('expense.allow_unbudgeted', false) then
    raise exception 'this category has no budget line for the year' using errcode = '22023';
  end if;

  -- Up to the threshold: no approval step. Above it: the required number of approvers.
  v_auto := p_bill_amount <= v_threshold;
  insert into public.expenses (doc_no, year_id, category_id, vendor_id, description, bill_amount, invoice_no, bill_date,
                               status, approvals_required, auto_approved, unbudgeted, requested_by)
  values (app.next_doc_no('expense', p_year_id), p_year_id, p_category_id, p_vendor_id, btrim(p_description), p_bill_amount,
          nullif(btrim(coalesce(p_invoice_no, '')), ''), p_bill_date,
          case when v_auto then 'approved' else 'submitted' end,
          case when v_auto then 0 else greatest(v_required, 1) end, v_auto, v_unbudgeted, v_uid)
  returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.approve_expense(p_expense_id uuid, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); e public.expenses; v_n int;
begin
  perform app.require_permission('expense.approve');
  perform app.audit_ctx('approve_expense', p_comment);
  select * into e from public.expenses where id = p_expense_id for update;
  if not found then raise exception 'expense not found'; end if;
  if e.status <> 'submitted' then raise exception 'only a submitted expense can be approved (it is %)', e.status; end if;
  if e.requested_by = v_uid then
    raise exception 'maker-checker: you cannot approve an expense you submitted' using errcode = '42501';
  end if;
  insert into public.expense_approvals (expense_id, approver_id, decision, comment) values (e.id, v_uid, 'approved', p_comment);
  select count(*) into v_n from public.expense_approvals where expense_id = e.id and decision = 'approved';
  if v_n >= e.approvals_required then
    update public.expenses set status = 'approved' where id = e.id;
  end if;
  perform app.audit_ctx(null, null);
end $$;

create function public.reject_expense(p_expense_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); e public.expenses;
begin
  perform app.require_permission('expense.approve');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('reject_expense', p_reason);
  select * into e from public.expenses where id = p_expense_id for update;
  if not found then raise exception 'expense not found'; end if;
  if e.status <> 'submitted' then raise exception 'only a submitted expense can be rejected (it is %)', e.status; end if;
  if e.requested_by = v_uid then
    raise exception 'maker-checker: you cannot reject an expense you submitted' using errcode = '42501';
  end if;
  insert into public.expense_approvals (expense_id, approver_id, decision, comment) values (e.id, v_uid, 'rejected', p_reason);
  update public.expenses set status = 'rejected', decision_reason = p_reason where id = e.id;
  perform app.audit_ctx(null, null);
end $$;

-- The requester may withdraw their own; a holder of expense.void may cancel any. Not once money has gone out.
create function public.cancel_expense(p_expense_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); e public.expenses;
begin
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('cancel_expense', p_reason);
  select * into e from public.expenses where id = p_expense_id for update;
  if not found then raise exception 'expense not found'; end if;
  if not (e.requested_by = v_uid or app.has_permission('expense.void')) then
    raise exception 'permission denied: only the requester or someone who can void may cancel' using errcode = '42501';
  end if;
  if e.status not in ('submitted', 'approved') then raise exception 'an expense that is % cannot be cancelled', e.status; end if;
  if exists (select 1 from public.expense_payments where expense_id = e.id and status = 'posted') then
    raise exception 'payments exist: void them first' using errcode = '22023';
  end if;
  update public.expenses set status = 'cancelled', decision_reason = p_reason where id = e.id;
  perform app.audit_ctx(null, null);
end $$;

create function public.pay_expense(
  p_expense_id uuid, p_amount numeric, p_mode_id uuid, p_stage_id uuid, p_funded_by_id uuid, p_paid_on date,
  p_donor_id uuid default null, p_txn_ref text default null, p_no_bill_reason text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); e public.expenses; m public.payment_modes; f public.funded_by_types;
  v_acct uuid; v_pass uuid; v_paid numeric; v_id uuid; v_no_bill text := nullif(btrim(coalesce(p_no_bill_reason, '')), '');
begin
  perform app.require_permission('expense.pay');
  perform app.audit_ctx('pay_expense', v_no_bill);
  select * into e from public.expenses where id = p_expense_id for update;
  if not found then raise exception 'expense not found'; end if;
  if e.status <> 'approved' then raise exception 'only an approved expense can be paid (it is %)', e.status; end if;
  perform app.check_amount(p_amount);
  perform app.check_date(p_paid_on, e.year_id);

  select coalesce(sum(amount), 0) into v_paid from public.expense_payments where expense_id = e.id and status = 'posted';
  if v_paid + p_amount > e.bill_amount then
    raise exception 'payments would be % but the bill is %', v_paid + p_amount, e.bill_amount using errcode = '22003';
  end if;

  select * into m from public.payment_modes where id = p_mode_id and is_active;
  if not found then raise exception 'unknown or inactive payment mode'; end if;
  select * into f from public.funded_by_types where id = p_funded_by_id and is_active;
  if not found then raise exception 'unknown or inactive "funded by" type'; end if;
  if p_stage_id is not null and not exists (select 1 from public.payment_stages where id = p_stage_id and is_active) then
    raise exception 'unknown or inactive payment stage';
  end if;
  if m.requires_txn_ref and nullif(btrim(coalesce(p_txn_ref, '')), '') is null then
    raise exception 'a transaction reference is required for %', m.name using errcode = '22004';
  end if;
  -- A bill must be on file unless the payer says there is none (and why).
  if v_no_bill is null and not (app.has_active_proof('expense', e.id) or exists (
        select 1 from public.expense_payments ep where ep.expense_id = e.id and app.has_active_proof('expense_payment', ep.id))) then
    raise exception 'attach the bill or receipt first, or give a reason there is none' using errcode = '22004';
  end if;

  if f.is_donor_funded then
    if p_donor_id is null or not exists (select 1 from public.donors where id = p_donor_id) then
      raise exception 'a donor is required when a donor paid the vendor directly' using errcode = '22004';
    end if;
    select id into v_pass from public.accounts where type = 'pass_through' and is_active order by sort_order, name limit 1;
    if v_pass is null then raise exception 'no active pass-through account is set up'; end if;
    v_acct := v_pass;
  else
    if p_donor_id is not null then raise exception 'a donor may only be given for a donor-funded payment'; end if;
    select id into v_acct from public.accounts where id = m.default_account_id and is_active and type <> 'pass_through';
    if v_acct is null then raise exception 'payment mode % has no active account to pay from', m.name; end if;
  end if;

  insert into public.expense_payments (expense_id, year_id, stage_id, amount, mode_id, funded_by_id, donor_id, account_id,
                                       paid_on, txn_ref, no_bill_reason, paid_by)
  values (e.id, e.year_id, p_stage_id, p_amount, p_mode_id, f.id, case when f.is_donor_funded then p_donor_id end, v_acct,
          p_paid_on, nullif(btrim(coalesce(p_txn_ref, '')), ''), v_no_bill, v_uid)
  returning id into v_id;

  if f.is_donor_funded then
    -- Money comes in from the donor and goes straight out: net zero, touches neither bank nor cash.
    perform app.post_ledger(e.year_id, v_acct, p_paid_on, 'in',  p_amount, 'donor_funded_in',  v_id, e.doc_no);
    perform app.post_ledger(e.year_id, v_acct, p_paid_on, 'out', p_amount, 'donor_funded_out', v_id, e.doc_no);
  else
    perform app.post_ledger(e.year_id, v_acct, p_paid_on, 'out', p_amount, 'expense_payment', v_id, e.doc_no);
  end if;

  if v_paid + p_amount = e.bill_amount then update public.expenses set status = 'paid' where id = e.id; end if;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.void_expense_payment(p_payment_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); p public.expense_payments;
begin
  perform app.require_permission('expense.void');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('void_expense_payment', p_reason);
  select * into p from public.expense_payments where id = p_payment_id for update;
  if not found then raise exception 'expense payment not found'; end if;
  if p.status <> 'posted' then raise exception 'only a posted payment can be voided (it is %)', p.status; end if;
  update public.expense_payments set status = 'void', voided_by = v_uid, voided_at = now(), void_reason = p_reason where id = p.id;
  perform app.reverse_source(p.id, app.local_today(), 'void payment: ' || p_reason);
  update public.expenses set status = 'approved' where id = p.expense_id and status = 'paid';
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------ proofs (rows; files are Phase 4)
create function public.attach_proof(
  p_kind_id uuid, p_storage_path text, p_file_name text, p_mime text, p_size_bytes int, p_sha256 text,
  p_donation_payment_id uuid default null, p_expense_id uuid default null, p_expense_payment_id uuid default null,
  p_supersedes uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_owner uuid; v_id uuid; v_max numeric := app.setting_num('proof.max_bytes'); v_mimes jsonb := app.setting('proof.allowed_mime'); old public.attachments;
begin
  perform app.require_permission('proof.upload');
  perform app.audit_ctx('attach_proof', null);
  if num_nonnulls(p_donation_payment_id, p_expense_id, p_expense_payment_id) <> 1 then
    raise exception 'attach to exactly one record' using errcode = '22023';
  end if;
  if not exists (select 1 from public.proof_kinds where id = p_kind_id and is_active) then raise exception 'unknown or inactive proof kind'; end if;
  if v_max is not null and p_size_bytes > v_max then raise exception 'file is larger than % bytes', v_max using errcode = '22003'; end if;
  if v_mimes is not null and not (v_mimes ? p_mime) then raise exception 'file type % is not allowed', p_mime using errcode = '22023'; end if;

  select case
           when p_donation_payment_id is not null then (select created_by from public.donation_payments where id = p_donation_payment_id)
           when p_expense_id is not null then (select requested_by from public.expenses where id = p_expense_id)
           else (select paid_by from public.expense_payments where id = p_expense_payment_id)
         end into v_owner;
  if v_owner is null and not exists (
       select 1 from public.donation_payments where id = p_donation_payment_id
       union all select 1 from public.expenses where id = p_expense_id
       union all select 1 from public.expense_payments where id = p_expense_payment_id) then
    raise exception 'record not found';
  end if;
  if v_owner is distinct from v_uid and not app.has_permission('money.read_all') then
    raise exception 'permission denied: you can only add proof to your own records' using errcode = '42501';
  end if;

  if p_supersedes is not null then
    select * into old from public.attachments where id = p_supersedes for update;
    if not found or old.superseded_by is not null or old.removed_at is not null
       or (old.donation_payment_id, old.expense_id, old.expense_payment_id) is distinct from (p_donation_payment_id, p_expense_id, p_expense_payment_id) then
      raise exception 'the attachment to replace is not valid for this record' using errcode = '22023';
    end if;
  end if;

  insert into public.attachments (donation_payment_id, expense_id, expense_payment_id, kind_id, storage_path, file_name, mime, size_bytes, sha256, uploaded_by)
  values (p_donation_payment_id, p_expense_id, p_expense_payment_id, p_kind_id, p_storage_path, p_file_name, p_mime, p_size_bytes, lower(p_sha256), v_uid)
  returning id into v_id;
  if p_supersedes is not null then update public.attachments set superseded_by = v_id where id = p_supersedes; end if;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- Removal is only possible before the record is verified / paid.
create function public.remove_proof(p_attachment_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); a public.attachments; v_locked boolean;
begin
  perform app.require_permission('proof.upload');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('remove_proof', p_reason);
  select * into a from public.attachments where id = p_attachment_id for update;
  if not found then raise exception 'attachment not found'; end if;
  if a.uploaded_by is distinct from v_uid then raise exception 'permission denied: only the uploader may remove it' using errcode = '42501'; end if;
  if a.removed_at is not null or a.superseded_by is not null then raise exception 'attachment is already removed or replaced'; end if;
  select case
           when a.donation_payment_id is not null then (select status <> 'pending_verification' from public.donation_payments where id = a.donation_payment_id)
           when a.expense_id is not null then (select status in ('paid') or exists (select 1 from public.expense_payments ep where ep.expense_id = a.expense_id and ep.status = 'posted') from public.expenses where id = a.expense_id)
           else (select true from public.expense_payments where id = a.expense_payment_id)
         end into v_locked;
  if v_locked then raise exception 'attachments of verified or paid records can only be replaced, never removed' using errcode = '42501'; end if;
  update public.attachments set removed_at = now(), removed_by = v_uid, remove_reason = p_reason where id = a.id;
  perform app.audit_ctx(null, null);
end $$;
