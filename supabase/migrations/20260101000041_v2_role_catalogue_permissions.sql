-- v2.0 role catalogue support: two permissions the catalogue needs that did not exist as their own switch.
--  * expense.d2v_submit: recording a vendor payment made directly (separately assignable from ordinary expense entry).
--  * document.read: viewing uploaded bills, receipts and payment proofs, without any other financial access.
-- Both are plain permission codes. Which roles hold them is data (seed / admin), not part of this migration.

insert into public.permissions (code, description) values
  ('expense.d2v_submit', 'Record a vendor payment made directly'),
  ('document.read',      'View uploaded bills, receipts and payment proofs')
on conflict (code) do nothing;

-- Viewing documents is read only, so the Member / Auditor persona may hold it; recording a payment is not.
create or replace function app.is_read_only_permission(p_code text) returns boolean
language sql immutable set search_path = '' as $$
  select p_code in (
    'donor.read', 'donor.info_read', 'money.read_all', 'totals.read',
    'audit.read', 'integrity.read', 'report.read', 'report.download',
    'volunteer.activity_read', 'finance.detail_read', 'document.read'
  );
$$;

-- Direct vendor payment: now needs its own permission instead of plain expense entry. Body is unchanged from 039 otherwise.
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

-- Documents: the permission to view them opens the attachment rows (the storage read policy follows these rows).
drop policy if exists attachments_read on public.attachments;
create policy attachments_read on public.attachments for select to authenticated
  using (uploaded_by = (select auth.uid())
         or app.has_permission('money.read_all')
         or app.has_permission('expense.approve')
         or app.has_permission('expense.verify_d2v')
         or app.has_permission('donation.verify')
         or app.has_permission('document.read'));

-- A role whose only entry permission is the direct vendor payment must still start the person as a Volunteer, not a read-only Member.
create or replace function app.ensure_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_persona text;
  v_has_primary boolean;
  v_is_admin boolean;
begin
  select r.is_system_admin into v_is_admin from public.roles r where r.id = new.role_id;
  if v_is_admin or exists (
    select 1 from public.role_permissions rp
    where rp.role_id = new.role_id and rp.permission_code in ('expense.approve', 'expense.pay')
  ) then
    v_persona := 'admin_treasurer';
  elsif exists (
    select 1 from public.role_permissions rp
    where rp.role_id = new.role_id and rp.permission_code in ('expense.submit', 'expense.d2v_submit', 'donation.record', 'sponsorship.record')
  ) then
    v_persona := 'volunteer';
  else
    v_persona := 'member_auditor';
  end if;

  select exists (
    select 1 from public.organisation_memberships
    where organisation_id = new.organisation_id and status = 'active' and is_primary_treasurer
  ) into v_has_primary;

  insert into public.organisation_memberships (organisation_id, user_id, status, persona, is_primary_treasurer, created_by)
  values (new.organisation_id, new.user_id, 'active', v_persona,
          (v_persona = 'admin_treasurer' and not v_has_primary), auth.uid())
  on conflict (organisation_id, user_id) do update
    set status = 'active',
        ended_at = null,
        updated_at = now(),
        persona = case
          when organisation_memberships.persona = 'admin_treasurer' or excluded.persona = 'admin_treasurer' then 'admin_treasurer'
          when organisation_memberships.persona = 'volunteer' or excluded.persona = 'volunteer' then 'volunteer'
          else 'member_auditor'
        end;
  return new;
end $$;
