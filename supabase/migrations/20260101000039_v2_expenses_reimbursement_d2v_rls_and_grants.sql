-- v2.0 Phase 1: Two-track Expense Management (Volunteer Reimbursement + Direct Vendor Payment),
-- OBO Created For + approval independence, Return for Correction, No-Proof Exception,
-- Special D2V Amount Override, and Restricted Post-Payment Editing.

-- ------------------------------------------------------------------ 1. Extend expenses
alter table public.expenses drop constraint if exists expenses_status_check;
alter table public.expenses add constraint expenses_status_check check (
  status in ('draft', 'submitted', 'pending_verification', 'returned', 'approved', 'pending_disbursement', 'paid', 'rejected', 'cancelled')
);

alter table public.expenses
  add column if not exists expense_kind              text not null default 'd2v'
    check (expense_kind in ('reimbursement', 'd2v')),
  add column if not exists created_for               uuid references public.profiles (id),
  add column if not exists event_id                  uuid references public.events (id),
  add column if not exists activity_id               uuid references public.activities (id),
  add column if not exists is_unplanned              boolean not null default false,
  add column if not exists unplanned_reason          text,
  add column if not exists is_unallocated            boolean not null default false,
  add column if not exists is_over_budget            boolean not null default false,
  add column if not exists no_evidence_exception     boolean not null default false,
  add column if not exists no_evidence_justification text,
  add column if not exists returned_reason           text,
  add column if not exists returned_by               uuid references public.profiles (id),
  add column if not exists returned_at               timestamptz,
  add column if not exists original_bill_amount      numeric(14,2),
  add column if not exists amount_override_reason    text,
  add column if not exists amount_overridden_by      uuid references public.profiles (id),
  add column if not exists amount_overridden_at      timestamptz,
  add column if not exists d2v_payment_mode_id       uuid references public.payment_modes (id),
  add column if not exists d2v_paid_on               date,
  add column if not exists d2v_txn_ref               text;

update public.expenses set created_for = requested_by where created_for is null;

drop trigger if exists expenses_same_org on public.expenses;
create trigger expenses_same_org before insert or update on public.expenses for each row execute function
  app.check_same_org('year_id:puja_years', 'category_id:expense_categories', 'vendor_id:vendors',
                     'event_id:events', 'activity_id:activities', 'd2v_payment_mode_id:payment_modes');

-- ------------------------------------------------------------------ 2. Volunteer Reimbursement Claims (instalments against a parent expense)
create table public.expense_reimbursements (
  id                 uuid primary key default gen_random_uuid(),
  organisation_id    uuid not null default app.active_org() references public.organisations (id),
  expense_id         uuid not null references public.expenses (id),
  year_id            uuid not null references public.puja_years (id),
  amount             numeric(14,2) not null check (amount > 0),
  paid_to_vendor_on  date not null,
  vendor_txn_ref     text,
  notes              text,
  created_by         uuid not null default auth.uid() references public.profiles (id),
  created_for        uuid not null references public.profiles (id),
  status             text not null default 'pending_approval'
    check (status in ('pending_approval', 'returned', 'pending_disbursement', 'paid', 'rejected', 'cancelled')),
  auto_approved      boolean not null default false,
  decided_by         uuid references public.profiles (id),
  decided_at         timestamptz,
  decision_reason    text,
  returned_by        uuid references public.profiles (id),
  returned_at        timestamptz,
  returned_reason    text,
  disbursed_mode_id  uuid references public.payment_modes (id),
  disbursed_on       date,
  disbursed_by       uuid references public.profiles (id),
  disburse_txn_ref   text,
  expense_payment_id uuid references public.expense_payments (id),
  created_at         timestamptz not null default now()
);
create index expense_reimbursements_exp_idx on public.expense_reimbursements (expense_id, status);
create index expense_reimbursements_year_idx on public.expense_reimbursements (organisation_id, year_id, status);

create trigger expense_reimbursements_tenant before insert or update on public.expense_reimbursements
  for each row execute function app.enforce_tenant();
create trigger expense_reimbursements_same_org before insert or update on public.expense_reimbursements
  for each row execute function app.check_same_org('expense_id:expenses', 'year_id:puja_years', 'disbursed_mode_id:payment_modes', 'expense_payment_id:expense_payments');
create trigger expense_reimbursements_audit after insert or update or delete on public.expense_reimbursements
  for each row execute function app.audit_trigger();
create trigger expense_reimbursements_no_delete before delete on public.expense_reimbursements
  for each row execute function app.forbid_change();

-- Allow attachments on reimbursement claims too.
alter table public.attachments add column if not exists reimbursement_id uuid references public.expense_reimbursements (id);
alter table public.attachments drop constraint if exists attachments_one_parent;
alter table public.attachments add constraint attachments_one_parent
  check (num_nonnulls(donation_payment_id, expense_id, expense_payment_id, sponsorship_payment_id, reimbursement_id) = 1);
create index if not exists attachments_reimb_idx on public.attachments (reimbursement_id) where reimbursement_id is not null;

drop trigger if exists attachments_same_org on public.attachments;
create trigger attachments_same_org before insert or update on public.attachments for each row execute function
  app.check_same_org('donation_payment_id:donation_payments', 'expense_id:expenses', 'expense_payment_id:expense_payments',
                     'sponsorship_payment_id:sponsorship_payments', 'reimbursement_id:expense_reimbursements', 'kind_id:proof_kinds');

create or replace function app.has_active_proof(p_kind text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.attachments a
    where a.superseded_by is null and a.removed_at is null
      and case p_kind
            when 'donation_payment' then a.donation_payment_id = p_id
            when 'expense' then a.expense_id = p_id
            when 'expense_payment' then a.expense_payment_id = p_id
            when 'sponsorship_payment' then a.sponsorship_payment_id = p_id
            when 'reimbursement' then a.reimbursement_id = p_id
          end);
$$;

drop function if exists public.attach_proof(uuid, text, text, text, int, text, uuid, uuid, uuid, uuid, uuid);
create function public.attach_proof(
  p_kind_id uuid, p_storage_path text, p_file_name text, p_mime text, p_size_bytes int, p_sha256 text,
  p_donation_payment_id uuid default null, p_expense_id uuid default null, p_expense_payment_id uuid default null,
  p_supersedes uuid default null, p_sponsorship_payment_id uuid default null, p_reimbursement_id uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_owner uuid; v_id uuid; v_max numeric := app.setting_num('proof.max_bytes'); v_mimes jsonb := app.setting('proof.allowed_mime'); old public.attachments;
begin
  perform app.require_permission('proof.upload');
  perform app.audit_ctx('attach_proof', null);
  if num_nonnulls(p_donation_payment_id, p_expense_id, p_expense_payment_id, p_sponsorship_payment_id, p_reimbursement_id) <> 1 then
    raise exception 'attach to exactly one record' using errcode = '22023';
  end if;
  if not exists (select 1 from public.proof_kinds where id = p_kind_id and is_active) then raise exception 'unknown or inactive proof kind'; end if;
  if v_max is not null and p_size_bytes > v_max then raise exception 'file is larger than % bytes', v_max using errcode = '22003'; end if;
  if v_mimes is not null and not (v_mimes ? p_mime) then raise exception 'file type % is not allowed', p_mime using errcode = '22023'; end if;

  if not exists (
       select 1 from public.donation_payments where id = p_donation_payment_id
       union all select 1 from public.expenses where id = p_expense_id
       union all select 1 from public.expense_payments where id = p_expense_payment_id
       union all select 1 from public.sponsorship_payments where id = p_sponsorship_payment_id
       union all select 1 from public.expense_reimbursements where id = p_reimbursement_id) then
    raise exception 'record not found';
  end if;
  select case
           when p_donation_payment_id is not null then (select created_by from public.donation_payments where id = p_donation_payment_id)
           when p_expense_id is not null then (select requested_by from public.expenses where id = p_expense_id)
           when p_sponsorship_payment_id is not null then (select created_by from public.sponsorship_payments where id = p_sponsorship_payment_id)
           when p_reimbursement_id is not null then (select created_by from public.expense_reimbursements where id = p_reimbursement_id)
           else (select paid_by from public.expense_payments where id = p_expense_payment_id)
         end into v_owner;
  if v_owner is distinct from v_uid and not app.has_permission('money.read_all') then
    raise exception 'permission denied: you can only add proof to your own records' using errcode = '42501';
  end if;

  if p_supersedes is not null then
    select * into old from public.attachments where id = p_supersedes for update;
    if not found or old.superseded_by is not null or old.removed_at is not null
       or (old.donation_payment_id, old.expense_id, old.expense_payment_id, old.sponsorship_payment_id, old.reimbursement_id)
          is distinct from (p_donation_payment_id, p_expense_id, p_expense_payment_id, p_sponsorship_payment_id, p_reimbursement_id) then
      raise exception 'the attachment to replace is not valid for this record' using errcode = '22023';
    end if;
  end if;

  insert into public.attachments (donation_payment_id, expense_id, expense_payment_id, sponsorship_payment_id, reimbursement_id, kind_id, storage_path, file_name, mime, size_bytes, sha256, uploaded_by)
  values (p_donation_payment_id, p_expense_id, p_expense_payment_id, p_sponsorship_payment_id, p_reimbursement_id, p_kind_id, p_storage_path, p_file_name, p_mime, p_size_bytes, lower(p_sha256), v_uid)
  returning id into v_id;
  if p_supersedes is not null then update public.attachments set superseded_by = v_id where id = p_supersedes; end if;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- ------------------------------------------------------------------ 3. Guard updates for returned/override/post-pay edits
create or replace function app.guard_expense() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_replan boolean := coalesce(current_setting('app.replan', true), '') = 'on';
  v_resubmit boolean := coalesce(current_setting('app.expense_resubmit', true), '') = 'on';
  v_override boolean := coalesce(current_setting('app.d2v_override', true), '') = 'on';
  v_post_pay boolean := coalesce(current_setting('app.post_pay_correct', true), '') = 'on';
begin
  if tg_op = 'DELETE' then
    raise exception 'expenses are never deleted' using errcode = '42501';
  end if;

  if v_post_pay then
    -- Post-payment correction allows ONLY bill_date and category_id to change (never amount, vendor, OBO).
    if (new.doc_no, new.year_id, new.vendor_id, new.description, new.bill_amount, new.invoice_no,
        new.unbudgeted, new.requested_by, new.created_for, new.requested_at, new.source, new.expense_kind)
       is distinct from
       (old.doc_no, old.year_id, old.vendor_id, old.description, old.bill_amount, old.invoice_no,
        old.unbudgeted, old.requested_by, old.created_for, old.requested_at, old.source, old.expense_kind) then
      raise exception 'post-payment correction cannot alter amount, vendor or ownership' using errcode = '42501';
    end if;
    return new;
  end if;

  if v_override then
    if old.status <> 'pending_verification' or old.expense_kind <> 'd2v' then
      raise exception 'amount override is only permitted during Volunteer D2V verification' using errcode = '42501';
    end if;
    if (new.doc_no, new.year_id, new.vendor_id, new.requested_by, new.created_for, new.requested_at, new.source)
       is distinct from
       (old.doc_no, old.year_id, old.vendor_id, old.requested_by, old.created_for, old.requested_at, old.source) then
      raise exception 'vendor and submitter cannot be altered during D2V override' using errcode = '42501';
    end if;
    return new;
  end if;

  if v_resubmit then
    if old.status <> 'returned' then
      raise exception 'only a returned expense can be edited and resubmitted' using errcode = '42501';
    end if;
    if (new.doc_no, new.year_id, new.requested_by, new.created_for, new.requested_at, new.source, new.expense_kind)
       is distinct from
       (old.doc_no, old.year_id, old.requested_by, old.created_for, old.requested_at, old.source, old.expense_kind) then
      raise exception 'cannot alter document number or ownership on resubmit' using errcode = '42501';
    end if;
    return new;
  end if;

  if (new.doc_no, new.year_id, new.category_id, new.vendor_id, new.description, new.bill_amount, new.invoice_no,
      new.bill_date, new.unbudgeted, new.requested_by, new.requested_at, new.source)
     is distinct from
     (old.doc_no, old.year_id, old.category_id, old.vendor_id, old.description, old.bill_amount, old.invoice_no,
      old.bill_date, old.unbudgeted, old.requested_by, old.requested_at, old.source)
     or (not v_replan and (new.approvals_required, new.auto_approved) is distinct from (old.approvals_required, old.auto_approved)) then
    raise exception 'a submitted expense cannot be edited: cancel it or return for correction' using errcode = '42501';
  end if;

  if old.status <> new.status and not (
       (old.status = 'submitted'            and new.status in ('approved', 'returned', 'rejected', 'cancelled'))
    or (old.status = 'pending_verification' and new.status in ('approved', 'paid', 'returned', 'rejected', 'cancelled'))
    or (old.status = 'returned'             and new.status in ('submitted', 'pending_verification', 'approved', 'cancelled'))
    or (old.status = 'approved'             and new.status in ('pending_disbursement', 'paid', 'cancelled'))
    or (old.status = 'pending_disbursement' and new.status in ('paid', 'cancelled'))
    or (old.status = 'paid'                 and new.status = 'approved')
    or (v_replan and old.status = 'approved' and new.status = 'submitted')
  ) then
    raise exception 'invalid expense status change % -> %', old.status, new.status using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function app.guard_expense_payment() returns trigger
language plpgsql set search_path = '' as $$
declare v_post_pay boolean := coalesce(current_setting('app.post_pay_correct', true), '') = 'on';
begin
  if tg_op = 'DELETE' then
    raise exception 'expense payments are never deleted' using errcode = '42501';
  end if;
  if v_post_pay then
    if (new.expense_id, new.year_id, new.stage_id, new.amount, new.funded_by_id, new.donor_id, new.sponsor_id,
        new.paid_by, new.created_at, new.source, new.status)
       is distinct from
       (old.expense_id, old.year_id, old.stage_id, old.amount, old.funded_by_id, old.donor_id, old.sponsor_id,
        old.paid_by, old.created_at, old.source, old.status) then
      raise exception 'post-payment correction can only adjust date or payment mode, never amount' using errcode = '42501';
    end if;
    return new;
  end if;

  if (new.expense_id, new.year_id, new.stage_id, new.amount, new.mode_id, new.funded_by_id, new.donor_id, new.sponsor_id,
      new.account_id, new.paid_on, new.txn_ref, new.no_bill_reason, new.paid_by, new.created_at, new.source)
     is distinct from
     (old.expense_id, old.year_id, old.stage_id, old.amount, old.mode_id, old.funded_by_id, old.donor_id, old.sponsor_id,
      old.account_id, old.paid_on, old.txn_ref, old.no_bill_reason, old.paid_by, old.created_at, old.source) then
    raise exception 'a posted expense payment cannot be edited: void it and enter a new one' using errcode = '42501';
  end if;
  if not (old.status = 'posted' and new.status = 'void') and new is distinct from old then
    raise exception 'a voided expense payment cannot be changed' using errcode = '42501';
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ 4. Budget overspend helper
create function app.is_activity_over_budget(
  p_org uuid, p_event_id uuid, p_activity_id uuid, p_add_amount numeric
) returns boolean language sql stable security definer set search_path = '' as $$
  with cap as (
    select b.approved_budget
    from public.event_activity_budgets b
    where b.organisation_id = p_org and b.event_id = p_event_id and b.activity_id = p_activity_id
      and b.is_current and b.status = 'published'
  ), used as (
    select coalesce(sum(
      case when e.status in ('paid', 'approved', 'pending_disbursement') then e.bill_amount else 0 end
    ), 0) as amt
    from public.expenses e
    where e.organisation_id = p_org and e.event_id = p_event_id and e.activity_id = p_activity_id
      and e.status not in ('rejected', 'cancelled', 'draft')
  )
  select case
    when not exists (select 1 from cap) then false
    else (select amt from used) + coalesce(p_add_amount, 0) > (select approved_budget from cap)
  end;
$$;

-- ------------------------------------------------------------------ 5. Update approve_expense & reject_expense for OBO independence + notifications
create or replace function public.approve_expense(p_expense_id uuid, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); e public.expenses; v_n int; p public.expense_approval_plans; s jsonb; v_step int := null;
  v_done boolean; v_all boolean := true; v_prior_open boolean := false;
begin
  perform app.require_permission('expense.approve');
  perform app.audit_ctx('approve_expense', p_comment);
  select * into e from public.expenses where id = p_expense_id for update;
  if not found then raise exception 'expense not found'; end if;
  if e.status <> 'submitted' then raise exception 'only a submitted expense can be approved (it is %)', e.status; end if;
  if e.requested_by = v_uid or e.created_for = v_uid then
    raise exception 'maker-checker: you cannot approve an expense you submitted or that was submitted on your behalf' using errcode = '42501';
  end if;

  select * into p from public.expense_approval_plans where expense_id = e.id and is_current;
  if not found then
    insert into public.expense_approvals (expense_id, approver_id, decision, comment) values (e.id, v_uid, 'approved', p_comment);
    select count(*) into v_n from public.expense_approvals where expense_id = e.id and decision = 'approved';
    if v_n >= e.approvals_required then
      update public.expenses set status = 'approved' where id = e.id;
    end if;
    perform app.audit_ctx(null, null);
    return;
  end if;

  for s in select value from jsonb_array_elements(p.steps) loop
    select count(*) >= (s ->> 'count')::int into v_done
      from public.expense_approvals where expense_id = e.id and decision = 'approved' and step_no = (s ->> 'step')::int;
    if not v_done and v_step is null and app.has_permission(s ->> 'permission') then
      if p.sequential and v_prior_open then
        raise exception 'an earlier approval step must finish first' using errcode = '42501';
      end if;
      v_step := (s ->> 'step')::int;
    end if;
    if not v_done then v_prior_open := true; end if;
  end loop;
  if v_step is null then
    raise exception 'permission denied: none of the remaining approval steps accept your role' using errcode = '42501';
  end if;

  insert into public.expense_approvals (expense_id, approver_id, decision, comment, step_no) values (e.id, v_uid, 'approved', p_comment, v_step);
  for s in select value from jsonb_array_elements(p.steps) loop
    select count(*) >= (s ->> 'count')::int into v_done
      from public.expense_approvals where expense_id = e.id and decision = 'approved' and step_no = (s ->> 'step')::int;
    if not v_done then v_all := false; end if;
  end loop;
  if v_all then
    update public.expenses set status = 'approved' where id = e.id;
  end if;
  perform app.audit_ctx(null, null);
end $$;

create or replace function public.reject_expense(p_expense_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); e public.expenses;
begin
  perform app.require_permission('expense.approve');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('reject_expense', p_reason);
  select * into e from public.expenses where id = p_expense_id for update;
  if not found then raise exception 'expense not found'; end if;
  if e.status not in ('submitted', 'pending_verification') then
    raise exception 'only a submitted or pending verification expense can be rejected (it is %)', e.status;
  end if;
  if e.requested_by = v_uid or e.created_for = v_uid then
    raise exception 'maker-checker: you cannot reject an expense you submitted or that was submitted on your behalf' using errcode = '42501';
  end if;
  insert into public.expense_approvals (expense_id, approver_id, decision, comment) values (e.id, v_uid, 'rejected', p_reason);
  update public.expenses set status = 'rejected', decision_reason = btrim(p_reason) where id = e.id;
  if e.requested_by is not null then
    insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
    values (e.organisation_id, e.requested_by, 'expense_rejected',
            'Expense rejected: ' || e.doc_no, btrim(p_reason), jsonb_build_object('expense_id', e.id));
  end if;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ 6. Reimbursement workflow (parent bill + instalment claims)
create function public.submit_reimbursement(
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

create function public.approve_reimbursement(p_claim_id uuid, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := app.active_org();
  c public.expense_reimbursements;
  e public.expenses;
begin
  perform app.require_permission('expense.approve');
  select * into c from public.expense_reimbursements where id = p_claim_id and organisation_id = v_org for update;
  if not found then raise exception 'reimbursement request not found'; end if;
  if c.status <> 'pending_approval' then
    raise exception 'only a pending reimbursement can be approved (it is %)', c.status;
  end if;
  select * into e from public.expenses where id = c.expense_id for update;
  if v_uid in (c.created_by, c.created_for, e.requested_by, e.created_for) then
    raise exception 'maker-checker: neither the submitter nor the beneficiary may approve this reimbursement' using errcode = '42501';
  end if;

  perform app.audit_ctx('approve_reimbursement', p_comment);
  update public.expense_reimbursements
     set status = 'pending_disbursement', decided_by = v_uid, decided_at = now(), decision_reason = nullif(btrim(coalesce(p_comment, '')), '')
   where id = c.id;
  if e.status = 'submitted' then
    update public.expenses set status = 'approved' where id = e.id;
  end if;

  insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
  values (v_org, c.created_by, 'expense_approved',
          'Reimbursement approved: ' || e.doc_no,
          coalesce(nullif(btrim(coalesce(p_comment, '')), ''), e.description),
          jsonb_build_object('expense_id', e.id, 'reimbursement_id', c.id));
  perform app.audit_ctx(null, null);
end $$;

create function public.return_reimbursement(p_claim_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_org uuid := app.active_org(); c public.expense_reimbursements; e public.expenses;
begin
  perform app.require_permission('expense.approve');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is required when returning for correction' using errcode = '22004';
  end if;
  select * into c from public.expense_reimbursements where id = p_claim_id and organisation_id = v_org for update;
  if not found then raise exception 'reimbursement request not found'; end if;
  if c.status <> 'pending_approval' then raise exception 'only a pending reimbursement can be returned (it is %)', c.status; end if;
  select * into e from public.expenses where id = c.expense_id;
  if v_uid in (c.created_by, c.created_for) then
    raise exception 'maker-checker: you cannot return your own reimbursement' using errcode = '42501';
  end if;

  perform app.audit_ctx('return_reimbursement', p_reason);
  update public.expense_reimbursements
     set status = 'returned', returned_by = v_uid, returned_at = now(), returned_reason = btrim(p_reason)
   where id = c.id;

  insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
  values (v_org, c.created_by, 'expense_returned',
          'Reimbursement returned for correction: ' || e.doc_no, btrim(p_reason),
          jsonb_build_object('expense_id', e.id, 'reimbursement_id', c.id));
  perform app.audit_ctx(null, null);
end $$;

create function public.resubmit_reimbursement(
  p_claim_id uuid, p_amount numeric, p_paid_to_vendor_on date,
  p_description text default null, p_notes text default null, p_proof jsonb default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := app.active_org();
  c public.expense_reimbursements;
  e public.expenses;
  v_threshold numeric := app.setting_num('approval.threshold', 0);
  v_auto boolean;
  v_claimed numeric;
begin
  perform app.require_permission('expense.submit');
  select * into c from public.expense_reimbursements where id = p_claim_id and organisation_id = v_org for update;
  if not found then raise exception 'reimbursement request not found'; end if;
  if c.status <> 'returned' then raise exception 'only a returned reimbursement can be resubmitted'; end if;
  if v_uid not in (c.created_by, c.created_for) then
    raise exception 'only the submitter can edit and resubmit this returned request' using errcode = '42501';
  end if;
  perform app.check_amount(p_amount);
  select * into e from public.expenses where id = c.expense_id for update;
  select coalesce(sum(amount), 0) into v_claimed
  from public.expense_reimbursements where expense_id = e.id and id <> c.id and status not in ('rejected', 'cancelled');
  if v_claimed + p_amount > e.bill_amount then
    raise exception 'claim exceeds parent bill amount' using errcode = '22003';
  end if;

  v_auto := (e.bill_amount <= v_threshold) and not e.is_over_budget and not e.is_unplanned;
  perform app.audit_ctx('resubmit_reimbursement', p_notes);
  if nullif(btrim(coalesce(p_description, '')), '') is not null then
    perform set_config('app.expense_resubmit', 'on', true);
    update public.expenses set description = btrim(p_description) where id = e.id;
    perform set_config('app.expense_resubmit', '', true);
  end if;

  update public.expense_reimbursements
     set amount = p_amount,
         paid_to_vendor_on = coalesce(p_paid_to_vendor_on, paid_to_vendor_on),
         notes = coalesce(nullif(btrim(coalesce(p_notes, '')), ''), notes),
         status = case when v_auto then 'pending_disbursement' else 'pending_approval' end,
         auto_approved = v_auto
   where id = c.id;

  if p_proof is not null and jsonb_typeof(p_proof) = 'object' and nullif(p_proof ->> 'storage_path', '') is not null then
    perform public.attach_proof(
      (p_proof ->> 'kind_id')::uuid, p_proof ->> 'storage_path', p_proof ->> 'file_name', p_proof ->> 'mime',
      (p_proof ->> 'size_bytes')::int, p_proof ->> 'sha256', null, null, null, null, null, c.id
    );
  end if;
  perform app.audit_ctx(null, null);
end $$;

create function public.reject_reimbursement(p_claim_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_org uuid := app.active_org(); c public.expense_reimbursements; e public.expenses;
begin
  perform app.require_permission('expense.approve');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  select * into c from public.expense_reimbursements where id = p_claim_id and organisation_id = v_org for update;
  if not found then raise exception 'reimbursement request not found'; end if;
  if c.status <> 'pending_approval' then raise exception 'only a pending reimbursement can be rejected'; end if;
  select * into e from public.expenses where id = c.expense_id for update;
  if v_uid in (c.created_by, c.created_for) then
    raise exception 'maker-checker: cannot reject your own reimbursement' using errcode = '42501';
  end if;
  perform app.audit_ctx('reject_reimbursement', p_reason);
  update public.expense_reimbursements
     set status = 'rejected', decided_by = v_uid, decided_at = now(), decision_reason = btrim(p_reason)
   where id = c.id;
  insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
  values (v_org, c.created_by, 'expense_rejected',
          'Reimbursement rejected: ' || e.doc_no, btrim(p_reason),
          jsonb_build_object('expense_id', e.id, 'reimbursement_id', c.id));
  perform app.audit_ctx(null, null);
end $$;

-- Treasurer marks an approved reimbursement as Paid (records today's date & posts bank/cash outflow).
create function public.mark_reimbursement_paid(
  p_claim_id uuid, p_mode_id uuid, p_txn_ref text default null, p_notes text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := app.active_org();
  c public.expense_reimbursements;
  e public.expenses;
  m public.payment_modes;
  v_acct uuid;
  v_fb uuid;
  v_pay_id uuid;
  v_today date := app.local_today();
  v_paid numeric;
begin
  if not (app.has_permission('expense.disburse') or app.has_permission('expense.pay')) then
    raise exception 'permission denied: Treasurer disbursement permission required' using errcode = '42501';
  end if;
  select * into c from public.expense_reimbursements where id = p_claim_id and organisation_id = v_org for update;
  if not found then raise exception 'reimbursement not found'; end if;
  if c.status <> 'pending_disbursement' then
    raise exception 'reimbursement is not awaiting disbursement (it is %)', c.status;
  end if;
  select * into e from public.expenses where id = c.expense_id for update;
  select * into m from public.payment_modes where id = p_mode_id and is_active and organisation_id = v_org;
  if not found then raise exception 'unknown or inactive payment mode'; end if;
  select id into v_acct from public.accounts where id = m.default_account_id and is_active and type <> 'pass_through';
  if v_acct is null then raise exception 'payment mode has no active Bank or Cash account'; end if;
  select id into v_fb from public.funded_by_types where organisation_id = v_org and not is_donor_funded and is_active order by sort_order limit 1;
  if v_fb is null then raise exception 'no non-donor funded_by_type configured'; end if;

  perform app.audit_ctx('mark_reimbursement_paid', p_notes);
  insert into public.expense_payments (
    expense_id, year_id, amount, mode_id, funded_by_id, account_id, paid_on, txn_ref, paid_by, status
  ) values (
    e.id, e.year_id, c.amount, p_mode_id, v_fb, v_acct, v_today, nullif(btrim(coalesce(p_txn_ref, '')), ''), v_uid, 'posted'
  ) returning id into v_pay_id;

  perform app.post_ledger(e.year_id, v_acct, v_today, 'out', c.amount, 'expense_payment', v_pay_id, e.doc_no);

  update public.expense_reimbursements
     set status = 'paid', disbursed_mode_id = p_mode_id, disbursed_on = v_today,
         disbursed_by = v_uid, disburse_txn_ref = nullif(btrim(coalesce(p_txn_ref, '')), ''),
         expense_payment_id = v_pay_id
   where id = c.id;

  select coalesce(sum(amount), 0) into v_paid from public.expense_payments where expense_id = e.id and status = 'posted';
  if v_paid >= e.bill_amount then
    update public.expenses set status = 'paid' where id = e.id;
  end if;
  perform app.audit_ctx(null, null);
  return v_pay_id;
end $$;

-- ------------------------------------------------------------------ 7. Direct Vendor Payment (D2V) workflows
create function public.record_d2v_expense(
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
  perform app.require_permission('expense.submit');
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

-- Special D2V Amount Override (§16.11) — only during Volunteer D2V verification.
create function public.override_d2v_amount(p_expense_id uuid, p_new_amount numeric, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.active_org(); v_uid uuid := auth.uid(); e public.expenses;
begin
  if not (app.has_permission('expense.verify_d2v') or app.has_permission('expense.approve')) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a mandatory justification is required to override D2V amount' using errcode = '22004';
  end if;
  perform app.check_amount(p_new_amount);
  select * into e from public.expenses where id = p_expense_id and organisation_id = v_org for update;
  if not found then raise exception 'expense not found'; end if;
  if e.expense_kind <> 'd2v' or e.status <> 'pending_verification' then
    raise exception 'amount override is only permitted during Volunteer D2V verification' using errcode = '55000';
  end if;

  perform app.audit_ctx('override_d2v_amount', p_reason);
  perform set_config('app.d2v_override', 'on', true);
  update public.expenses
     set original_bill_amount = coalesce(original_bill_amount, bill_amount),
         bill_amount = p_new_amount,
         amount_override_reason = btrim(p_reason),
         amount_overridden_by = v_uid,
         amount_overridden_at = now()
   where id = e.id;
  perform set_config('app.d2v_override', '', true);
  perform app.audit_ctx(null, null);
end $$;

-- Verify & confirm Volunteer-recorded D2V expense (§16.11).
create function public.verify_d2v_expense(
  p_expense_id uuid, p_pay_amount numeric default null, p_mode_id uuid default null,
  p_paid_on date default null, p_txn_ref text default null,
  p_payment_proof jsonb default null, p_comment text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := app.active_org();
  v_uid uuid := auth.uid();
  e public.expenses;
  v_mode_id uuid;
  v_mode public.payment_modes;
  v_acct uuid;
  v_fb uuid;
  v_amt numeric;
  v_date date;
  v_pay_id uuid;
begin
  if not (app.has_permission('expense.verify_d2v') or app.has_permission('expense.approve')) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select * into e from public.expenses where id = p_expense_id and organisation_id = v_org for update;
  if not found then raise exception 'expense not found'; end if;
  if e.expense_kind <> 'd2v' or e.status <> 'pending_verification' then
    raise exception 'only a pending-verification D2V expense can be verified (it is %)', e.status;
  end if;
  if v_uid in (e.requested_by, e.created_for) then
    raise exception 'maker-checker: you cannot verify your own D2V submission' using errcode = '42501';
  end if;

  v_mode_id := coalesce(p_mode_id, e.d2v_payment_mode_id);
  if v_mode_id is null then raise exception 'payment mode is required' using errcode = '22004'; end if;
  select * into v_mode from public.payment_modes where id = v_mode_id and is_active and organisation_id = v_org;
  if not found then raise exception 'unknown or inactive payment mode'; end if;
  select id into v_acct from public.accounts where id = v_mode.default_account_id and is_active and type <> 'pass_through';
  if v_acct is null then raise exception 'payment mode has no active Bank or Cash account'; end if;
  select id into v_fb from public.funded_by_types where organisation_id = v_org and not is_donor_funded and is_active order by sort_order limit 1;

  v_amt := coalesce(p_pay_amount, e.bill_amount);
  perform app.check_amount(v_amt);
  if v_amt > e.bill_amount then raise exception 'payment cannot exceed bill amount'; end if;
  v_date := coalesce(p_paid_on, e.d2v_paid_on, e.bill_date);
  perform app.check_date(v_date, e.year_id);

  if not app.has_active_proof('expense', e.id)
     and (p_payment_proof is null or jsonb_typeof(p_payment_proof) <> 'object' or nullif(p_payment_proof ->> 'storage_path', '') is null) then
    raise exception 'payment/UPI proof is required to verify a Volunteer D2V expense' using errcode = '22004';
  end if;

  perform app.audit_ctx('verify_d2v_expense', p_comment);
  insert into public.expense_payments (
    expense_id, year_id, amount, mode_id, funded_by_id, account_id, paid_on, txn_ref, paid_by, status
  ) values (
    e.id, e.year_id, v_amt, v_mode_id, v_fb, v_acct, v_date,
    coalesce(nullif(btrim(coalesce(p_txn_ref, '')), ''), e.d2v_txn_ref), v_uid, 'posted'
  ) returning id into v_pay_id;

  perform app.post_ledger(e.year_id, v_acct, v_date, 'out', v_amt, 'expense_payment', v_pay_id, e.doc_no);

  if p_payment_proof is not null and jsonb_typeof(p_payment_proof) = 'object' and nullif(p_payment_proof ->> 'storage_path', '') is not null then
    perform public.attach_proof(
      (p_payment_proof ->> 'kind_id')::uuid, p_payment_proof ->> 'storage_path', p_payment_proof ->> 'file_name',
      p_payment_proof ->> 'mime', (p_payment_proof ->> 'size_bytes')::int, p_payment_proof ->> 'sha256',
      null, null, v_pay_id, null, null, null
    );
  end if;

  update public.expenses
     set status = case when v_amt = e.bill_amount then 'paid' else 'approved' end,
         decision_reason = nullif(btrim(coalesce(p_comment, '')), '')
   where id = e.id;

  if e.requested_by is not null then
    insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
    values (v_org, e.requested_by, 'expense_approved',
            'D2V payment verified: ' || e.doc_no, e.description, jsonb_build_object('expense_id', e.id));
  end if;
  perform app.audit_ctx(null, null);
  return v_pay_id;
end $$;

-- Return for Correction & Resubmit for Expenses (§16.12)
create function public.return_expense(p_expense_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_org uuid := app.active_org(); e public.expenses;
begin
  if not (app.has_permission('expense.approve') or app.has_permission('expense.verify_d2v')) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is required when returning for correction' using errcode = '22004';
  end if;
  select * into e from public.expenses where id = p_expense_id and organisation_id = v_org for update;
  if not found then raise exception 'expense not found'; end if;
  if e.status not in ('submitted', 'pending_verification') then
    raise exception 'only submitted or pending verification expenses can be returned (it is %)', e.status;
  end if;
  if v_uid in (e.requested_by, e.created_for) then
    raise exception 'maker-checker: you cannot return your own submission' using errcode = '42501';
  end if;

  perform app.audit_ctx('return_expense', p_reason);
  update public.expenses
     set status = 'returned', returned_by = v_uid, returned_at = now(), returned_reason = btrim(p_reason)
   where id = e.id;

  if e.requested_by is not null then
    insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
    values (v_org, e.requested_by, 'expense_returned',
            'Expense returned for correction: ' || e.doc_no, btrim(p_reason), jsonb_build_object('expense_id', e.id));
  end if;
  perform app.audit_ctx(null, null);
end $$;

create function public.resubmit_expense(
  p_expense_id uuid, p_description text, p_bill_amount numeric, p_category_id uuid,
  p_vendor_id uuid default null, p_invoice_no text default null, p_bill_date date default null,
  p_proof jsonb default null
) returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_org uuid := app.active_org(); e public.expenses; v_new_status text;
begin
  perform app.require_permission('expense.submit');
  select * into e from public.expenses where id = p_expense_id and organisation_id = v_org for update;
  if not found then raise exception 'expense not found'; end if;
  if e.status <> 'returned' then raise exception 'only a returned expense can be resubmitted'; end if;
  if v_uid not in (e.requested_by, e.created_for) then
    raise exception 'only the submitter can edit and resubmit this returned expense' using errcode = '42501';
  end if;
  perform app.check_amount(p_bill_amount);

  v_new_status := case when e.expense_kind = 'd2v' then 'pending_verification' else 'submitted' end;
  perform app.audit_ctx('resubmit_expense', null);
  perform set_config('app.expense_resubmit', 'on', true);
  update public.expenses
     set description = coalesce(nullif(btrim(coalesce(p_description, '')), ''), description),
         bill_amount = p_bill_amount,
         category_id = coalesce(p_category_id, category_id),
         vendor_id = p_vendor_id,
         invoice_no = nullif(btrim(coalesce(p_invoice_no, '')), ''),
         bill_date = coalesce(p_bill_date, bill_date),
         status = v_new_status
   where id = e.id;
  perform set_config('app.expense_resubmit', '', true);

  if p_proof is not null and jsonb_typeof(p_proof) = 'object' and nullif(p_proof ->> 'storage_path', '') is not null then
    perform public.attach_proof(
      (p_proof ->> 'kind_id')::uuid, p_proof ->> 'storage_path', p_proof ->> 'file_name', p_proof ->> 'mime',
      (p_proof ->> 'size_bytes')::int, p_proof ->> 'sha256', null, e.id, null, null, null, null
    );
  end if;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ 8. Post-Payment Restricted Correction (§16.13: Date, Category, Mode ONLY)
create function public.correct_expense_post_payment(
  p_expense_id uuid, p_new_bill_date date default null, p_new_category_id uuid default null,
  p_payment_id uuid default null, p_new_mode_id uuid default null, p_reason text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := app.active_org();
  e public.expenses;
  ep public.expense_payments;
  v_mode public.payment_modes;
  v_new_acct uuid;
begin
  perform app.require_permission('expense.pay');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a mandatory reason is required for post-payment correction' using errcode = '22004';
  end if;
  select * into e from public.expenses where id = p_expense_id and organisation_id = v_org for update;
  if not found then raise exception 'expense not found'; end if;
  if e.status <> 'paid' then raise exception 'post-payment correction applies only to paid expenses'; end if;
  if p_new_bill_date is not null then perform app.check_date(p_new_bill_date, e.year_id); end if;
  if p_new_category_id is not null and not exists (select 1 from public.expense_categories where id = p_new_category_id and organisation_id = v_org) then
    raise exception 'unknown expense category';
  end if;

  perform app.audit_ctx('correct_expense_post_payment', p_reason);
  perform set_config('app.post_pay_correct', 'on', true);

  if p_new_bill_date is not null or p_new_category_id is not null then
    update public.expenses
       set bill_date = coalesce(p_new_bill_date, bill_date),
           category_id = coalesce(p_new_category_id, category_id)
     where id = e.id;
  end if;

  if p_payment_id is not null and (p_new_mode_id is not null or p_new_bill_date is not null) then
    select * into ep from public.expense_payments where id = p_payment_id and expense_id = e.id and status = 'posted' for update;
    if not found then raise exception 'posted expense payment not found'; end if;
    if p_new_mode_id is not null and p_new_mode_id <> ep.mode_id then
      select * into v_mode from public.payment_modes where id = p_new_mode_id and is_active and organisation_id = v_org;
      if not found then raise exception 'unknown or inactive payment mode'; end if;
      select id into v_new_acct from public.accounts where id = v_mode.default_account_id and is_active and type <> 'pass_through';
      if v_new_acct is null then raise exception 'payment mode has no active account'; end if;
      if v_new_acct <> ep.account_id then
        -- Reverse old account ledger entry and post to the new account so Bank/Cash balances stay exact.
        perform app.reverse_source(ep.id, coalesce(p_new_bill_date, ep.paid_on), 'post-pay mode correction: ' || btrim(p_reason));
        perform app.post_ledger(ep.year_id, v_new_acct, coalesce(p_new_bill_date, ep.paid_on), 'out', ep.amount, 'expense_payment', ep.id, e.doc_no);
      end if;
      update public.expense_payments
         set mode_id = p_new_mode_id, account_id = v_new_acct, paid_on = coalesce(p_new_bill_date, paid_on)
       where id = ep.id;
    elsif p_new_bill_date is not null then
      update public.expense_payments set paid_on = p_new_bill_date where id = ep.id;
    end if;
  end if;

  perform set_config('app.post_pay_correct', '', true);
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ 9. Views & RLS & Grants
create view public.v_reimbursement_liability with (security_invoker = true) as
select r.organisation_id, r.year_id, r.id as reimbursement_id, r.expense_id, e.doc_no, e.description,
       r.created_by, r.created_for, r.amount, r.paid_to_vendor_on, r.status
from public.expense_reimbursements r
join public.expenses e on e.id = r.expense_id
where r.status in ('pending_approval', 'pending_disbursement', 'returned');

alter table public.expense_reimbursements enable row level security;
revoke all on public.expense_reimbursements from public, anon, authenticated;
revoke all on public.expense_reimbursements, public.v_reimbursement_liability from public, anon, authenticated;
grant select on public.expense_reimbursements, public.v_reimbursement_liability to authenticated;

create policy tenant_isolation on public.expense_reimbursements as restrictive for all to authenticated
  using (organisation_id = app.active_org()) with check (organisation_id = app.active_org());
create policy expense_reimbursements_read on public.expense_reimbursements for select to authenticated
  using (created_by = (select auth.uid()) or created_for = (select auth.uid())
         or app.has_permission('money.read_all') or app.has_permission('volunteer.activity_read')
         or app.has_permission('expense.approve') or app.has_permission('expense.disburse'));

-- Update expenses / attachments read policies to include created_for and volunteer.activity_read.
drop policy if exists expenses_read on public.expenses;
create policy expenses_read on public.expenses for select to authenticated
  using (requested_by = (select auth.uid()) or created_for = (select auth.uid())
         or app.has_permission('money.read_all') or app.has_permission('volunteer.activity_read')
         or app.has_permission('expense.approve') or app.has_permission('expense.verify_d2v'));

drop policy if exists attachments_read on public.attachments;
create policy attachments_read on public.attachments for select to authenticated
  using (uploaded_by = (select auth.uid())
         or app.has_permission('money.read_all')
         or app.has_permission('expense.approve')
         or app.has_permission('expense.verify_d2v')
         or app.has_permission('donation.verify'));

revoke all on function
  app.is_activity_over_budget(uuid, uuid, uuid, numeric),
  public.attach_proof(uuid, text, text, text, int, text, uuid, uuid, uuid, uuid, uuid, uuid),
  public.submit_reimbursement(uuid, uuid, uuid, text, numeric, numeric, text, date, date, uuid, uuid, boolean, text, uuid, jsonb, uuid, text, text),
  public.approve_reimbursement(uuid, text),
  public.return_reimbursement(uuid, text),
  public.resubmit_reimbursement(uuid, numeric, date, text, text, jsonb),
  public.reject_reimbursement(uuid, text),
  public.mark_reimbursement_paid(uuid, uuid, text, text),
  public.record_d2v_expense(uuid, uuid, uuid, text, numeric, numeric, uuid, date, text, date, text, uuid, uuid, boolean, text, uuid, jsonb, jsonb, text, text),
  public.override_d2v_amount(uuid, numeric, text),
  public.verify_d2v_expense(uuid, numeric, uuid, date, text, jsonb, text),
  public.return_expense(uuid, text),
  public.resubmit_expense(uuid, text, numeric, uuid, uuid, text, date, jsonb),
  public.correct_expense_post_payment(uuid, date, uuid, uuid, uuid, text)
from public, anon;

grant execute on function
  public.attach_proof(uuid, text, text, text, int, text, uuid, uuid, uuid, uuid, uuid, uuid),
  public.submit_reimbursement(uuid, uuid, uuid, text, numeric, numeric, text, date, date, uuid, uuid, boolean, text, uuid, jsonb, uuid, text, text),
  public.approve_reimbursement(uuid, text),
  public.return_reimbursement(uuid, text),
  public.resubmit_reimbursement(uuid, numeric, date, text, text, jsonb),
  public.reject_reimbursement(uuid, text),
  public.mark_reimbursement_paid(uuid, uuid, text, text),
  public.record_d2v_expense(uuid, uuid, uuid, text, numeric, numeric, uuid, date, text, date, text, uuid, uuid, boolean, text, uuid, jsonb, jsonb, text, text),
  public.override_d2v_amount(uuid, numeric, text),
  public.verify_d2v_expense(uuid, numeric, uuid, date, text, jsonb, text),
  public.return_expense(uuid, text),
  public.resubmit_expense(uuid, text, numeric, uuid, uuid, text, date, jsonb),
  public.correct_expense_post_payment(uuid, date, uuid, uuid, uuid, text)
to authenticated;
