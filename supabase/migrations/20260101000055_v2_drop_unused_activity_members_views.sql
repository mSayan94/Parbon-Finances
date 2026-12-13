-- Cleanup: only what the current model uses stays.
-- Gone: the old activity budgets (activities, event_activity_budgets, activity_id on expenses, pledges and
-- donation payments), event members, the event coordinator, the quotation column of budget lines, the
-- year-wide budget views, the duplicate/integrity report views that nothing reads, and the functions behind them.
-- An expense is judged against its own category's planned amount (the event budget), not against an activity.

drop view if exists public.v_flags;
drop view if exists public.v_budget_vs_actual;
drop view if exists public.v_pledge_status;
drop view if exists public.v_duplicate_donations;
drop view if exists public.v_duplicate_expenses;
drop view if exists public.v_fund_year_position;
drop view if exists public.v_integrity_results;
drop view if exists public.v_integrity_checks;

drop function if exists public.approve_budget_line(uuid);
drop function if exists public.set_budget_line(uuid, uuid, numeric, numeric, text);
drop function if exists public.publish_activity_budget(uuid, uuid, numeric, text, text);
drop function if exists public.suggest_activity_budget(uuid, uuid, numeric, text);
drop function if exists public.save_expense_category(uuid, text, boolean, integer, boolean);
drop function if exists public.find_duplicate_donations(uuid, numeric, date, uuid, text);
drop function if exists public.get_today(date);
drop function if exists public.link_vendor_sponsorship_expense(uuid, uuid);
drop function if exists public.record_vendor_sponsorship(uuid, numeric, date, uuid, text, text, text, uuid);
drop function if exists public.void_vendor_sponsorship(uuid, text);
drop function if exists app.is_activity_over_budget(uuid, uuid, uuid, numeric);

drop table if exists public.event_activity_budgets cascade;
drop function if exists app.guard_event_activity_budget();
drop table if exists public.event_members cascade;

drop trigger if exists pledges_same_org on public.pledges;
drop trigger if exists donation_payments_same_org on public.donation_payments;
drop trigger if exists expenses_same_org on public.expenses;
alter table public.pledges drop column if exists activity_id;
alter table public.donation_payments drop column if exists activity_id;
alter table public.expenses drop column if exists activity_id, drop column if exists is_unallocated;
alter table public.events drop column if exists coordinator_id;
alter table public.budget_lines drop column if exists market_quotation;
drop table if exists public.activities cascade;
create trigger pledges_same_org before insert or update on public.pledges for each row
  execute function app.check_same_org('year_id:puja_years', 'donor_id:donors', 'donor_category_id:donor_categories', 'event_id:events');
create trigger donation_payments_same_org before insert or update on public.donation_payments for each row
  execute function app.check_same_org('year_id:puja_years', 'pledge_id:pledges', 'mode_id:payment_modes', 'account_id:accounts', 'event_id:events', 'reverses_payment_id:donation_payments');
create trigger expenses_same_org before insert or update on public.expenses for each row
  execute function app.check_same_org('year_id:puja_years', 'category_id:expense_categories', 'vendor_id:vendors', 'event_id:events', 'd2v_payment_mode_id:payment_modes');

-- is this amount more than what is left of the category's planned amount (null when the category has no plan)
create or replace function app.is_category_over_budget(p_org uuid, p_category_id uuid, p_amount numeric)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select p_amount > (b.approved_budget - b.actual - b.committed)
                     from public.v_budget_position b
                    where b.organisation_id = p_org and b.category_id = p_category_id), false)
$$;
revoke all on function app.is_category_over_budget(uuid, uuid, numeric) from public, anon, authenticated;

create view public.v_pledge_status with (security_invoker = true) as
 SELECT pl.organisation_id,
    pl.id AS pledge_id,
    pl.year_id,
    pl.donor_id,
    pl.donor_category_id,
    pl.event_id,
    pl.purpose,
    pl.is_restricted,
    pl.restriction_note,
    pl.created_by,
    pl.created_for,
    pl.solicitor_id,
    pl.solicitor_name,
    pl.created_at,
    pl.committed_amount,
    r.via_accounts,
    r.via_donor_payment,
    r.received,
    ((pl.committed_amount - r.received))::numeric(14,2) AS balance_due,
    (GREATEST((r.received - pl.committed_amount), (0)::numeric))::numeric(14,2) AS excess_amount,
        CASE
            WHEN (pl.status = 'cancelled'::text) THEN 0
            WHEN ((pl.committed_amount - r.received) > (0)::numeric) THEN GREATEST((app.local_today() - (pl.created_at)::date), 0)
            ELSE 0
        END AS days_pending,
        CASE
            WHEN (pl.status = 'cancelled'::text) THEN 'cancelled'::text
            WHEN (r.received > pl.committed_amount) THEN 'overpaid'::text
            WHEN ((r.received > (0)::numeric) AND ((pl.committed_amount - r.received) <= (0)::numeric)) THEN 'received'::text
            WHEN (r.received > (0)::numeric) THEN 'partial'::text
            ELSE 'pending'::text
        END AS status
   FROM ((pledges pl
     CROSS JOIN LATERAL ( SELECT (COALESCE(( SELECT sum(dp.amount) AS sum
                   FROM donation_payments dp
                  WHERE ((dp.pledge_id = pl.id) AND (dp.status = 'verified'::text))), (0)::numeric))::numeric(14,2) AS via_accounts,
                CASE
                    WHEN (pl.id = ( SELECT p2.id
                       FROM pledges p2
                      WHERE ((p2.year_id = pl.year_id) AND (p2.donor_id = pl.donor_id) AND (p2.status <> 'cancelled'::text))
                      ORDER BY p2.created_at, p2.id
                     LIMIT 1)) THEN (COALESCE(( SELECT sum(ep.amount) AS sum
                       FROM expense_payments ep
                      WHERE ((ep.donor_id = pl.donor_id) AND (ep.year_id = pl.year_id) AND (ep.status = 'posted'::text))), (0)::numeric))::numeric(14,2)
                    ELSE (0)::numeric(14,2)
                END AS via_donor_payment) v)
     CROSS JOIN LATERAL ( SELECT ((v.via_accounts + v.via_donor_payment))::numeric(14,2) AS received,
            v.via_accounts,
            v.via_donor_payment) r);
revoke all on public.v_pledge_status from public, anon, authenticated;
grant select on public.v_pledge_status to authenticated;

create view public.v_flags with (security_invoker = true) as
 SELECT 'no_bill'::text AS flag,
    ep.year_id,
    ep.id AS record_id,
    e.doc_no,
    ep.no_bill_reason AS detail
   FROM (expense_payments ep
     JOIN expenses e ON ((e.id = ep.expense_id)))
  WHERE ((ep.status = 'posted'::text) AND (ep.no_bill_reason IS NOT NULL))
UNION ALL
 SELECT 'unbudgeted'::text AS flag,
    e.year_id,
    e.id AS record_id,
    e.doc_no,
    'no budget line for this category'::text AS detail
   FROM expenses e
  WHERE (e.unbudgeted AND (e.status <> ALL (ARRAY['rejected'::text, 'cancelled'::text])))
UNION ALL
 SELECT 'needs_review'::text AS flag,
    dp.year_id,
    dp.id AS record_id,
    dp.doc_no,
    'imported with a guessed value'::text AS detail
   FROM donation_payments dp
  WHERE (dp.needs_review AND (dp.status <> 'rejected'::text))
UNION ALL
 SELECT 'needs_review'::text AS flag,
    ep.year_id,
    ep.id AS record_id,
    e.doc_no,
    'imported with a guessed value'::text AS detail
   FROM (expense_payments ep
     JOIN expenses e ON ((e.id = ep.expense_id)))
  WHERE (ep.needs_review AND (ep.status = 'posted'::text))
UNION ALL
 SELECT 'overpaid'::text AS flag,
    ps.year_id,
    ps.pledge_id AS record_id,
    NULL::text AS doc_no,
    'received exceeds committed'::text AS detail
   FROM v_pledge_status ps
  WHERE (ps.status = 'overpaid'::text)
UNION ALL
 SELECT 'over_budget'::text AS flag,
    b.year_id,
    b.category_id AS record_id,
    b.category AS doc_no,
    'spent exceeds budget'::text AS detail
   FROM v_budget_position b
  WHERE (b.available < (0)::numeric);
revoke all on public.v_flags from public, anon, authenticated;
grant select on public.v_flags to authenticated;

-- the entry functions lose their activity parameter (a new signature, so the old one goes first)
drop function if exists public.record_donation(uuid, uuid, numeric, uuid, date, text, numeric, uuid, text, jsonb, uuid, uuid, uuid, text, uuid, uuid, text);
drop function if exists public.create_commitment(uuid, uuid, numeric, uuid, uuid, uuid, text, boolean, text, uuid, uuid, text);
drop function if exists public.submit_reimbursement(uuid, uuid, uuid, text, numeric, numeric, text, date, date, uuid, uuid, boolean, text, uuid, jsonb, uuid, text, text);
drop function if exists public.record_d2v_expense(uuid, uuid, uuid, text, numeric, numeric, uuid, date, text, date, text, uuid, uuid, boolean, text, uuid, jsonb, jsonb, text, text);

CREATE OR REPLACE FUNCTION public.record_donation(p_year_id uuid, p_donor_id uuid, p_amount numeric, p_mode_id uuid, p_received_on date, p_txn_ref text DEFAULT NULL::text, p_committed numeric DEFAULT NULL::numeric, p_category_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text, p_proof jsonb DEFAULT NULL::jsonb, p_pledge_id uuid DEFAULT NULL::uuid, p_event_id uuid DEFAULT NULL::uuid, p_purpose text DEFAULT NULL::text, p_created_for uuid DEFAULT NULL::uuid, p_solicitor_id uuid DEFAULT NULL::uuid, p_solicitor_name text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_org uuid := app.active_org();
  v_mode public.payment_modes;
  v_acct public.accounts;
  v_pl public.pledges;
  v_donor public.donors;
  v_id uuid;
  v_cat uuid;
  v_no text;
  v_persona text := coalesce(app.active_persona(), 'volunteer');
  v_instant boolean;
  v_treasurer boolean;
  v_ty text;
  v_admin record;
begin
  perform app.require_permission('donation.record');
  if p_created_for is not null and p_created_for <> v_uid then
    perform app.require_permission('obo.submit');
  end if;
  perform app.audit_ctx('record_donation', null);
  if p_year_id is null or p_donor_id is null or p_mode_id is null then
    raise exception 'year, donor and payment mode are required' using errcode = '22004';
  end if;
  perform app.check_amount(p_amount);
  perform app.check_date(p_received_on, p_year_id);

  select * into v_mode from public.payment_modes where id = p_mode_id and is_active;
  if not found then raise exception 'unknown or inactive payment mode'; end if;
  if v_mode.requires_txn_ref and nullif(btrim(coalesce(p_txn_ref, '')), '') is null then
    raise exception 'a transaction reference is required for %', v_mode.name using errcode = '22004';
  end if;
  select * into v_acct from public.accounts where id = v_mode.default_account_id and is_active;
  if not found then raise exception 'payment mode % has no active account to post to', v_mode.name; end if;

  -- Non-cash modes (requires_proof = true) demand proof; cash (requires_proof = false) makes proof optional.
  if v_mode.requires_proof then
    perform app.require_receipt_proof('donation', true, p_proof);
  end if;

  select * into v_donor from public.donors where id = p_donor_id and is_active;
  if not found then raise exception 'unknown or inactive donor'; end if;

  if p_pledge_id is not null then
    select * into v_pl from public.pledges where id = p_pledge_id and year_id = p_year_id and donor_id = p_donor_id for update;
    if not found then raise exception 'matching commitment not found'; end if;
  else
    select * into v_pl from public.pledges
     where year_id = p_year_id and donor_id = p_donor_id and status = 'active'
       and event_id is not distinct from p_event_id
     order by created_at desc limit 1 for update;
    if not found then
      v_cat := coalesce(p_category_id, v_donor.donor_category_id);
      if v_cat is null then raise exception 'a donor category is required for a new pledge' using errcode = '22004'; end if;
      insert into public.pledges (year_id, donor_id, donor_category_id, committed_amount, event_id, purpose, created_by, created_for, solicitor_id, solicitor_name)
      values (p_year_id, p_donor_id, v_cat, coalesce(p_committed, 0), p_event_id, nullif(btrim(coalesce(p_purpose, '')), ''), v_uid, coalesce(p_created_for, v_uid), p_solicitor_id, nullif(btrim(coalesce(p_solicitor_name, '')), ''))
      returning * into v_pl;
    elsif p_committed is not null and p_committed > v_pl.committed_amount then
      update public.pledges set committed_amount = p_committed where id = v_pl.id;
    end if;
  end if;

  -- Cash is collected the moment it is recorded (the collector is identified and hands it over later, donor by donor).
  -- Bank, UPI and cheque wait for the Treasurer to validate them against their proof. A Treasurer entry is validated on the spot.
  v_treasurer := (v_persona = 'admin_treasurer');
  v_instant := v_treasurer or v_acct.type = 'cash';
  v_no := app.next_doc_no('donation', p_year_id);

  if v_instant then
    v_ty := app.build_thank_you_note(v_org, p_donor_id, p_amount, v_no, p_received_on);
  end if;

  insert into public.donation_payments (
    doc_no, year_id, pledge_id, amount, mode_id, account_id, received_on, txn_ref, notes,
    status, verified_by, verified_at, created_by, created_for, solicitor_id, solicitor_name,
    collector_id, event_id, purpose, thank_you_note, thank_you_generated_at
  ) values (
    v_no, p_year_id, v_pl.id, p_amount, p_mode_id,
    case when v_instant then v_acct.id else null end,
    p_received_on, nullif(btrim(coalesce(p_txn_ref, '')), ''), p_notes,
    case when v_instant then 'verified' else 'pending_verification' end,
    case when v_treasurer then v_uid else null end,
    case when v_instant then now() else null end,
    v_uid, coalesce(p_created_for, v_uid), p_solicitor_id, nullif(btrim(coalesce(p_solicitor_name, '')), ''),
    case when v_acct.type = 'cash' then v_uid else null end,
    coalesce(p_event_id, v_pl.event_id), 
    coalesce(nullif(btrim(coalesce(p_purpose, '')), ''), v_pl.purpose),
    v_ty, case when v_instant then now() else null end
  ) returning id into v_id;

  if v_instant then
    perform app.post_ledger(p_year_id, v_acct.id, p_received_on, 'in', p_amount, 'donation_payment', v_id, v_no);
  else
    for v_admin in
      select m.user_id from public.organisation_memberships m
      where m.organisation_id = v_org and m.status = 'active' and m.persona = 'admin_treasurer'
    loop
      insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
      values (v_org, v_admin.user_id, 'donation_pending',
              'Donation pending verification: ' || v_no,
              v_donor.full_name || ' · ' || v_mode.name,
              jsonb_build_object('donation_payment_id', v_id));
    end loop;
  end if;

  if p_proof is not null and jsonb_typeof(p_proof) = 'object'
     and nullif(p_proof ->> 'storage_path', '') is not null then
    perform app.attach_receipt_proof(p_proof, v_id, null);
  end if;

  perform app.audit_ctx(null, null);
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.create_commitment(p_year_id uuid, p_donor_id uuid, p_committed numeric, p_category_id uuid DEFAULT NULL::uuid, p_event_id uuid DEFAULT NULL::uuid, p_purpose text DEFAULT NULL::text, p_is_restricted boolean DEFAULT false, p_restriction_note text DEFAULT NULL::text, p_created_for uuid DEFAULT NULL::uuid, p_solicitor_id uuid DEFAULT NULL::uuid, p_solicitor_name text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_donor public.donors;
  v_cat uuid;
  v_for uuid := coalesce(p_created_for, v_uid);
  v_id uuid;
begin
  perform app.require_permission('donation.record');
  if p_created_for is not null and p_created_for <> v_uid then
    perform app.require_permission('obo.submit');
  end if;
  if p_event_id is null then raise exception 'a promise must be against an event' using errcode = '22004'; end if;
  if p_committed is null or p_committed <= 0 then
    raise exception 'committed amount must be greater than zero' using errcode = '22003';
  end if;
  select * into v_donor from public.donors where id = p_donor_id and is_active;
  if not found then raise exception 'unknown or inactive donor'; end if;
  v_cat := coalesce(p_category_id, v_donor.donor_category_id);
  if v_cat is null then raise exception 'a donor category is required' using errcode = '22004'; end if;
  if p_is_restricted and nullif(btrim(coalesce(p_restriction_note, '')), '') is null and p_event_id is null then
    raise exception 'specify the restriction or event for a restricted donation commitment' using errcode = '22004';
  end if;

  perform app.audit_ctx('create_commitment', p_purpose);
  insert into public.pledges (
    year_id, donor_id, donor_category_id, committed_amount, notes, created_by,
    event_id, purpose, is_restricted, restriction_note, created_for,
    solicitor_id, solicitor_name, status
  ) values (
    p_year_id, p_donor_id, v_cat, p_committed, nullif(btrim(coalesce(p_purpose, '')), ''), v_uid,
    p_event_id, nullif(btrim(coalesce(p_purpose, '')), ''), coalesce(p_is_restricted, false),
    nullif(btrim(coalesce(p_restriction_note, '')), ''), v_for,
    p_solicitor_id, nullif(btrim(coalesce(p_solicitor_name, '')), ''), 'active'
  ) returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.submit_reimbursement(p_year_id uuid, p_category_id uuid, p_vendor_id uuid, p_description text, p_bill_amount numeric, p_claim_amount numeric, p_invoice_no text DEFAULT NULL::text, p_bill_date date DEFAULT NULL::date, p_paid_to_vendor_on date DEFAULT NULL::date, p_event_id uuid DEFAULT NULL::uuid, p_is_unplanned boolean DEFAULT false, p_unplanned_reason text DEFAULT NULL::text, p_created_for uuid DEFAULT NULL::uuid, p_proof jsonb DEFAULT NULL::jsonb, p_parent_expense_id uuid DEFAULT NULL::uuid, p_vendor_txn_ref text DEFAULT NULL::text, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_org uuid := app.active_org();
  v_for uuid := coalesce(p_created_for, v_uid);
  v_parent public.expenses;
  v_threshold numeric := app.setting_num('approval.threshold', 0);
  v_over boolean := false;
  v_unbudgeted boolean := false;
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

    v_unbudgeted := not exists (select 1 from public.budget_lines bl where bl.category_id = p_category_id and bl.is_current and bl.approved_by is not null);
    v_over := app.is_category_over_budget(v_org, p_category_id, p_bill_amount);
    v_auto := (p_bill_amount <= v_threshold) and not v_over and not coalesce(p_is_unplanned, false);
    v_no := app.next_doc_no('expense', p_year_id);

    perform app.audit_ctx('submit_reimbursement', p_notes);
    insert into public.expenses (
      doc_no, year_id, category_id, vendor_id, description, bill_amount, invoice_no, bill_date,
      status, approvals_required, auto_approved, unbudgeted, requested_by, created_for,
      expense_kind, event_id, is_unplanned, unplanned_reason, is_over_budget
    ) values (
      v_no, p_year_id, p_category_id, p_vendor_id, btrim(p_description), p_bill_amount,
      nullif(btrim(coalesce(p_invoice_no, '')), ''), coalesce(p_bill_date, p_paid_to_vendor_on, app.local_today()),
      case when v_auto then 'approved' else 'submitted' end,
      case when v_auto then 0 else 1 end,
      v_auto, v_unbudgeted, v_uid, v_for,
      'reimbursement', p_event_id, coalesce(p_is_unplanned, false),
      nullif(btrim(coalesce(p_unplanned_reason, '')), ''), v_over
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
end $function$;

CREATE OR REPLACE FUNCTION public.record_d2v_expense(p_year_id uuid, p_category_id uuid, p_vendor_id uuid, p_description text, p_bill_amount numeric, p_pay_amount numeric, p_mode_id uuid, p_paid_on date, p_invoice_no text DEFAULT NULL::text, p_bill_date date DEFAULT NULL::date, p_txn_ref text DEFAULT NULL::text, p_event_id uuid DEFAULT NULL::uuid, p_is_unplanned boolean DEFAULT false, p_unplanned_reason text DEFAULT NULL::text, p_created_for uuid DEFAULT NULL::uuid, p_bill_proof jsonb DEFAULT NULL::jsonb, p_payment_proof jsonb DEFAULT NULL::jsonb, p_no_evidence_justification text DEFAULT NULL::text, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_unbudgeted boolean := not exists (select 1 from public.budget_lines bl where bl.category_id = p_category_id and bl.is_current and bl.approved_by is not null);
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

  v_over := app.is_category_over_budget(v_org, p_category_id, p_bill_amount);

  v_no := app.next_doc_no('expense', p_year_id);
  perform app.audit_ctx('record_d2v_expense', coalesce(v_no_ev_reason, p_notes));

  insert into public.expenses (
    doc_no, year_id, category_id, vendor_id, description, bill_amount, invoice_no, bill_date,
    status, approvals_required, auto_approved, unbudgeted, requested_by, created_for,
    expense_kind, event_id, is_unplanned, unplanned_reason, is_over_budget,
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
    0, v_post, v_unbudgeted, v_uid, v_for,
    'd2v', p_event_id, coalesce(p_is_unplanned, false),
    nullif(btrim(coalesce(p_unplanned_reason, '')), ''), v_over,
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
end $function$;

CREATE OR REPLACE FUNCTION public.record_sponsor_paid_expense(p_year_id uuid, p_sponsor_id uuid, p_event_id uuid, p_category_id uuid, p_vendor_id uuid, p_description text, p_amount numeric, p_paid_on date, p_invoice_no text DEFAULT NULL::text, p_bill_date date DEFAULT NULL::date, p_txn_ref text DEFAULT NULL::text, p_is_unplanned boolean DEFAULT false, p_unplanned_reason text DEFAULT NULL::text, p_bill_proof jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      status, approvals_required, auto_approved, unbudgeted, requested_by, created_for, event_id, is_unplanned, unplanned_reason, is_over_budget,
      paid_by_sponsor_id, sponsor_paid_on, sponsor_txn_ref)
    values (v_no, p_year_id, p_category_id, p_vendor_id, btrim(p_description), p_amount, nullif(btrim(coalesce(p_invoice_no, '')), ''), coalesce(p_bill_date, p_paid_on),
      'submitted', 1, false, true, v_uid, v_uid, p_event_id, coalesce(p_is_unplanned, false), nullif(btrim(coalesce(p_unplanned_reason, '')), ''), v_over,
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
    status, approvals_required, auto_approved, unbudgeted, requested_by, created_for, event_id, is_unplanned, unplanned_reason, is_over_budget)
  values (v_no, p_year_id, p_category_id, p_vendor_id, btrim(p_description), p_amount, nullif(btrim(coalesce(p_invoice_no, '')), ''), coalesce(p_bill_date, p_paid_on),
    'paid', 0, true, true, v_uid, v_uid, p_event_id, coalesce(p_is_unplanned, false), nullif(btrim(coalesce(p_unplanned_reason, '')), ''), v_over)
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
end $function$;

CREATE OR REPLACE FUNCTION public.dashboard_totals(p_year_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_detail boolean := app.has_permission('totals.read');
begin
  if not app.is_active_user() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if not exists (select 1 from public.puja_years where id = p_year_id and organisation_id = app.active_org()) then
    raise exception 'unknown year' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'fund', (select to_jsonb(fs) from public.v_fund_summary fs where fs.year_id = p_year_id),
    'accounts_all_time', coalesce((select jsonb_agg(to_jsonb(ab) order by ab.sort_order, ab.name)
                                    from public.v_account_balances ab
                                    join public.accounts a on a.id = ab.account_id and a.organisation_id = app.active_org()
                                   where ab.is_active), '[]'::jsonb),
    'accounts_year', case when v_detail then coalesce((select jsonb_agg(to_jsonb(ay)) from public.v_account_balances_year ay where ay.year_id = p_year_id), '[]'::jsonb) else '[]'::jsonb end,
    'by_category', case when v_detail then coalesce((select jsonb_agg(jsonb_build_object(
          'category_id', dc.id, 'name', dc.name, 'color', dc.color,
          'committed', x.committed, 'received', x.received) order by dc.sort_order, dc.name)
        from public.donor_categories dc
        cross join lateral (select coalesce(sum(committed_amount), 0) as committed, coalesce(sum(received), 0) as received
                            from public.v_pledge_status where year_id = p_year_id and donor_category_id = dc.id) x
        where dc.organisation_id = app.active_org() and (dc.is_active or x.committed > 0)), '[]'::jsonb) else '[]'::jsonb end
  );
end $function$;

revoke all on function public.record_donation(uuid, uuid, numeric, uuid, date, text, numeric, uuid, text, jsonb, uuid, uuid, text, uuid, uuid, text) from public, anon;
grant execute on function public.record_donation(uuid, uuid, numeric, uuid, date, text, numeric, uuid, text, jsonb, uuid, uuid, text, uuid, uuid, text) to authenticated;
revoke all on function public.create_commitment(uuid, uuid, numeric, uuid, uuid, text, boolean, text, uuid, uuid, text) from public, anon;
grant execute on function public.create_commitment(uuid, uuid, numeric, uuid, uuid, text, boolean, text, uuid, uuid, text) to authenticated;
revoke all on function public.submit_reimbursement(uuid, uuid, uuid, text, numeric, numeric, text, date, date, uuid, boolean, text, uuid, jsonb, uuid, text, text) from public, anon;
grant execute on function public.submit_reimbursement(uuid, uuid, uuid, text, numeric, numeric, text, date, date, uuid, boolean, text, uuid, jsonb, uuid, text, text) to authenticated;
revoke all on function public.record_d2v_expense(uuid, uuid, uuid, text, numeric, numeric, uuid, date, text, date, text, uuid, boolean, text, uuid, jsonb, jsonb, text, text) from public, anon;
grant execute on function public.record_d2v_expense(uuid, uuid, uuid, text, numeric, numeric, uuid, date, text, date, text, uuid, boolean, text, uuid, jsonb, jsonb, text, text) to authenticated;
