-- =============================================================================
-- Parbon v1 / 026_home_reports_admin_enhancements.sql
-- Home cash transfers, Reports and Administration.
--
-- Assessment first (what already exists and is REUSED unchanged):
--   * post_transfer        Treasurer posts a deposit immediately (narrowed here, see gap 7)
--   * x_ledger, v_committee_balances, v_cash_by_holder, v_event_financial_summary,
--     v_financial_year_summary, v_posted_event_activity, v_donation_payments,
--     v_sponsorship_payments, v_expense_records, v_budget_vs_actual, v_change_history,
--     v_events_by_year, v_contacts, v_app_users
--   * create_event, copy_event, activate_event, close_event, create_contact, update_contact,
--     update_user_access, transfer_main_treasurer, enter_starting_balances, update_setting
--
-- Genuine gaps closed here (nothing else is added; no new table):
--   1. A Volunteer could not hand money over. money_transfers had no pending state and
--      post_transfer is Treasurer-only. Fix: money_transfers gets the same pending ->
--      posted/rejected lifecycle the receipts already use (status, verified_*, decision_reason),
--      plus submit_transfer (Volunteer), confirm_transfer and reject_transfer (Treasurer).
--      Pending transfers never reach x_ledger, so balances change only on confirmation.
--   2. A Volunteer could not learn whether they hold cash (v_cash_by_holder is Treasurer-only).
--      v_my_cash_custody returns one row for the caller: has_cash for a volunteer (the amount is
--      withheld, shown only inside their own transfer form), the amount for a Treasurer.
--   3. Transfer history had no read projection: v_money_transfers (Treasurer: all, Volunteer: own),
--      and a Volunteer could not list Treasurers to hand cash to: v_transfer_recipients.
--   4. Starting balances and settings had no read projection: v_starting_balances, v_app_settings
--      (Treasurer only). Auditors could not resolve actor ids in the audit trail: v_audit_history
--      adds the actor name to v_change_history without widening what values are visible.
--   5. close_event did not know about pending transfers: it now refuses while any remain.
--   6. create_user needs the identity provider's user id, which a browser cannot know.
--      create_user_by_email looks the id up from the identity provider by email.
--   7. Transfer integrity: (a) a pending amount is reserved (cash_available) so it cannot be spent or
--      moved twice, and confirmation needs only custody >= the amount, so cash collected after
--      submitting stays with the holder; (b) submit_transfer takes the amount actually transferred and
--      validates it against the full custody inside the transaction; (c) post_transfer only lets a
--      Treasurer deposit their own cash to the bank (no moving other people's cash, no cash handovers);
--      (d) expense verification/settlement (lock_holder_and_check) counts only available cash.
--
-- Idempotent: safe to run again. One transaction.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 1. Transfer lifecycle columns (existing rows stay 'posted')
-- ---------------------------------------------------------------------------
alter table parbon.money_transfers
  add column if not exists status              parbon.record_status not null default 'posted',
  add column if not exists verified_at         timestamptz,
  add column if not exists verified_by_user_id uuid references parbon.app_users (id) on delete restrict,
  add column if not exists decision_reason     text;

alter table parbon.money_transfers drop constraint if exists money_transfers_status_ck;
alter table parbon.money_transfers add constraint money_transfers_status_ck check (
  (status = 'pending'  and verified_at is null and decision_reason is null) or
  (status = 'posted') or
  (status = 'rejected' and verified_at is not null and verified_by_user_id is not null
                       and btrim(coalesce(decision_reason, '')) <> ''));

-- One open request per holder: no duplicate transfers of the same cash.
create unique index if not exists money_transfers_one_pending_uq
  on parbon.money_transfers (from_cash_holder_user_id) where status = 'pending';

-- Posted/rejected transfers stay immutable. Only a pending one may be decided.
create or replace function parbon.guard_transfer_update() returns trigger
language plpgsql as $$
declare c_free constant text[] := array['status','verified_at','verified_by_user_id','decision_reason','payment_reference_norm'];
begin
  if old.status <> 'pending' then
    raise exception 'Posted or rejected transfers are immutable - use a reversal and replacement'
      using errcode = 'restrict_violation';
  end if;
  if new.status = 'pending' or (to_jsonb(new) - c_free) is distinct from (to_jsonb(old) - c_free) then
    raise exception 'A pending transfer can only be confirmed or rejected, not edited'
      using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
drop trigger if exists trg_money_transfers_freeze on parbon.money_transfers;
drop trigger if exists trg_money_transfers_guard on parbon.money_transfers;
create trigger trg_money_transfers_guard before update on parbon.money_transfers
  for each row execute function parbon.guard_transfer_update();

-- Pending / rejected transfers must not touch the ledger.
create or replace view parbon.x_ledger as
  select pr.event_id, p.paid_on as occurred_on, 'donation'::text as ledger_kind,
         'donation_payments'::text as source_table, p.id as source_id, p.entry_kind,
         parbon.signed_amount(p.amount_paise, p.entry_kind) as contribution_paise,
         case when p.destination = 'committee' then parbon.signed_amount(p.amount_paise, p.entry_kind) else 0 end as collection_paise,
         0::bigint as expense_paise,
         case when p.destination = 'committee' and p.payment_method <> 'cash'
              then parbon.signed_amount(p.amount_paise, p.entry_kind) else 0 end as bank_delta_paise,
         case when p.destination = 'committee' and p.payment_method = 'cash'
              then parbon.signed_amount(p.amount_paise, p.entry_kind) else 0 end as cash_delta_paise,
         p.cash_collector_user_id as cash_holder_user_id
  from parbon.donation_payments p
  join parbon.donation_promises pr on pr.id = p.donation_promise_id
  where p.status = 'posted'
  union all
  select p.event_id, p.paid_on, 'sponsorship', 'sponsorship_payments', p.id, p.entry_kind,
         parbon.signed_amount(p.amount_paise, p.entry_kind),
         case when p.destination = 'committee' then parbon.signed_amount(p.amount_paise, p.entry_kind) else 0 end,
         0,
         case when p.destination = 'committee' and p.payment_method <> 'cash'
              then parbon.signed_amount(p.amount_paise, p.entry_kind) else 0 end,
         case when p.destination = 'committee' and p.payment_method = 'cash'
              then parbon.signed_amount(p.amount_paise, p.entry_kind) else 0 end,
         p.cash_collector_user_id
  from parbon.sponsorship_payments p
  where p.status = 'posted'
  union all
  select parbon.category_event(x.budget_child_category_id), x.paid_on, 'expense', 'paid_expenses', x.id, x.entry_kind,
         0, 0, parbon.signed_amount(x.amount_paise, x.entry_kind),
         case when x.funding_source = 'committee_bank' then -parbon.signed_amount(x.amount_paise, x.entry_kind) else 0 end,
         case when x.funding_source in ('treasurer_cash','volunteer_cash')
              then -parbon.signed_amount(x.amount_paise, x.entry_kind) else 0 end,
         x.cash_holder_user_id
  from parbon.paid_expenses x
  where x.status = 'posted'
  union all
  select t.event_id, t.transfer_on, 'transfer_out', 'money_transfers', t.id, t.entry_kind,
         0, 0, 0,
         case when t.transfer_kind in ('upi_handover','bank_deposit') then parbon.signed_amount(t.amount_paise, t.entry_kind) else 0 end,
         -parbon.signed_amount(t.amount_paise, t.entry_kind),
         t.from_cash_holder_user_id
  from parbon.money_transfers t
  where t.status = 'posted'
  union all
  select t.event_id, t.transfer_on, 'transfer_in', 'money_transfers', t.id, t.entry_kind,
         0, 0, 0, 0, parbon.signed_amount(t.amount_paise, t.entry_kind), t.to_cash_holder_user_id
  from parbon.money_transfers t
  where t.transfer_kind = 'cash_handover' and t.status = 'posted'
  union all
  select null::uuid, b.effective_on, 'opening', 'starting_balances', b.id, 'original'::parbon.entry_kind,
         0, 0, 0,
         case when b.balance_kind = 'bank' then b.amount_paise else 0 end,
         case when b.balance_kind = 'cash' then b.amount_paise else 0 end,
         b.cash_holder_user_id
  from parbon.starting_balances b;

-- ---------------------------------------------------------------------------
-- 2. Commands
-- ---------------------------------------------------------------------------
-- A pending transfer reserves the holder's cash: it cannot be spent or transferred again, and every
-- command that lowers custody already ends with assert_cash_non_negative.
-- Cash reserved by a holder's pending transfer, and what remains free to spend or transfer.
create or replace function parbon.pending_transfer_paise(p_holder uuid) returns bigint
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce(sum(amount_paise), 0)::bigint from parbon.money_transfers
  where from_cash_holder_user_id = p_holder and status = 'pending'
$$;
create or replace function parbon.cash_available(p_holder uuid) returns bigint
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select parbon.cash_balance(p_holder) - parbon.pending_transfer_paise(p_holder)
$$;
revoke all on function parbon.pending_transfer_paise(uuid), parbon.cash_available(uuid) from public;

-- Expense verification, settlement and posting check the holder's custody through this helper.
-- It must count only AVAILABLE cash, otherwise a Treasurer could approve spending that uses cash
-- already reserved by a pending transfer.
create or replace function parbon.lock_holder_and_check(p_holder uuid, p_needed bigint) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_balance bigint;
begin
  perform 1 from parbon.app_users where id = p_holder for update;
  if not found then raise exception 'Cash holder not found'; end if;
  v_balance := parbon.cash_available(p_holder);
  if v_balance < p_needed then
    raise exception 'Insufficient cash in custody: available % paise, needed % paise (cash awaiting Treasurer confirmation is reserved)', v_balance, p_needed
      using errcode = 'check_violation';
  end if;
end $$;

-- Every command that lowers custody (expense, reversal, transfer) already ends with this check,
-- so reserved cash can no longer be spent or moved twice.
create or replace function parbon.assert_cash_non_negative(p_holder uuid) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if p_holder is not null and parbon.cash_available(p_holder) < 0 then
    raise exception 'This change would make a cash holder''s custody negative (cash awaiting Treasurer confirmation is reserved)'
      using errcode = 'check_violation';
  end if;
end $$;

-- Volunteer submits the amount they actually transferred; it must equal their full current custody,
-- checked here in the same transaction. Cash collected afterwards stays with the volunteer.
create or replace function parbon.submit_transfer(p_transfer_kind text, p_transfer_on date, p_to_holder_user_id uuid,
  p_amount_paise bigint, p_payment_reference text default null, p_files jsonb default null, p_request_key text default null)
returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_actor uuid; v_params jsonb; v_res jsonb; v_kind parbon.transfer_kind; v_event uuid; v_balance bigint; v_id uuid;
begin
  v_actor := parbon.require_user(array['volunteer']::parbon.user_role[]);
  v_params := jsonb_build_object('k', p_transfer_kind, 'd', p_transfer_on, 't', p_to_holder_user_id, 'a', p_amount_paise,
    'r', p_payment_reference, 'fl', p_files);
  v_res := parbon.begin_command('submit_transfer', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  if p_transfer_kind not in ('cash_handover','upi_handover') then
    raise exception 'A volunteer can hand over cash to a Treasurer or transfer it to the committee bank (UPI or bank transfer)';
  end if;
  v_kind := p_transfer_kind::parbon.transfer_kind;
  if p_amount_paise is null or p_amount_paise <= 0 then raise exception 'Enter the amount you transferred'; end if;
  select id into v_event from parbon.events where status = 'active';
  if v_event is null then raise exception 'There is no active event to record this transfer under'; end if;
  perform parbon.lock_event_for_write(v_event);
  perform 1 from parbon.app_users where id = v_actor for update;

  if exists (select 1 from parbon.money_transfers where from_cash_holder_user_id = v_actor and status = 'pending') then
    raise exception 'You already have a transfer awaiting Treasurer confirmation' using errcode = 'check_violation'; end if;
  if exists (select 1 from parbon.paid_expenses where cash_holder_user_id = v_actor and status = 'pending') then
    raise exception 'Resolve your pending expense verifications before handing over cash' using errcode = 'check_violation'; end if;
  v_balance := parbon.cash_available(v_actor);
  if v_balance <= 0 then raise exception 'You have no cash in custody'; end if;
  -- Validated against the balance as it is NOW, in this transaction, under the holder lock.
  if p_amount_paise <> v_balance then
    raise exception 'The amount must equal all the cash you currently hold, which is % paise. Your balance may have changed; check it and resubmit', v_balance
      using errcode = 'check_violation'; end if;

  if v_kind = 'cash_handover' then
    if not exists (select 1 from parbon.app_users where id = p_to_holder_user_id and is_active and role = 'treasurer_admin') then
      raise exception 'Choose an active Treasurer to receive the cash'; end if;
  else
    p_to_holder_user_id := null;
    if not parbon.files_have_payment_proof(p_files) then
      raise exception 'Proof of the actual transfer (payment proof) is required' using errcode = 'check_violation'; end if;
  end if;

  insert into parbon.money_transfers(created_by_user_id, event_id, transfer_on, transfer_kind, amount_paise,
      from_cash_holder_user_id, to_cash_holder_user_id, payment_reference, status, operation_id)
  values (v_actor, v_event, p_transfer_on, v_kind, p_amount_paise, v_actor, p_to_holder_user_id, p_payment_reference,
      'pending', parbon.current_operation_id())
  returning id into v_id;
  perform parbon.attach_files(p_files, p_transfer => v_id);
  perform parbon.log_detail('transfer_submitted', 'money_transfer', v_id, null, null,
    jsonb_build_object('kind', v_kind, 'amount_paise', p_amount_paise, 'to', p_to_holder_user_id));
  return parbon.finish_command('submit_transfer', p_request_key, v_params, 'money_transfer', v_id, null,
    jsonb_build_object('transfer_id', v_id, 'event_id', v_event, 'amount_paise', p_amount_paise));
end $$;

-- Treasurer confirms actual receipt. A cash handover is confirmed by the Treasurer it names
-- (or the Main Treasurer); electronic transfers by any Treasurer. Custody must still cover the amount.
create or replace function parbon.confirm_transfer(p_transfer_id uuid, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; t parbon.money_transfers; v_balance bigint; v_main boolean;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('t', p_transfer_id);
  v_res := parbon.begin_command('confirm_transfer', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  select * into t from parbon.money_transfers where id = p_transfer_id for update;
  if not found then raise exception 'Transfer not found'; end if;
  if t.status <> 'pending' then raise exception 'This transfer is no longer pending' using errcode = 'check_violation'; end if;
  if not exists (select 1 from parbon.events where id = t.event_id and status = 'active') then
    raise exception 'The event for this transfer is no longer active' using errcode = 'check_violation'; end if;
  perform parbon.lock_event_for_write(t.event_id);
  perform 1 from parbon.app_users where id in (t.from_cash_holder_user_id, coalesce(t.to_cash_holder_user_id, t.from_cash_holder_user_id))
    order by id for update;
  select is_main_treasurer into v_main from parbon.app_users where id = v_actor;
  if t.transfer_kind = 'cash_handover' and v_actor <> t.to_cash_holder_user_id and not v_main then
    raise exception 'Only the receiving Treasurer or the Main Treasurer can confirm this cash handover'
      using errcode = 'check_violation'; end if;
  if t.transfer_kind = 'cash_handover' and not exists
     (select 1 from parbon.app_users where id = t.to_cash_holder_user_id and is_active and role = 'treasurer_admin') then
    raise exception 'The receiving Treasurer is no longer active; reject this transfer' using errcode = 'check_violation'; end if;
  if exists (select 1 from parbon.paid_expenses where cash_holder_user_id = t.from_cash_holder_user_id and status = 'pending') then
    raise exception 'Resolve this holder''s pending expense verifications first' using errcode = 'check_violation'; end if;
  v_balance := parbon.cash_balance(t.from_cash_holder_user_id);
  if v_balance < t.amount_paise then
    raise exception 'Cash custody (% paise) no longer covers this transfer (% paise). Reject it so it can be resubmitted', v_balance, t.amount_paise
      using errcode = 'check_violation'; end if;

  update parbon.money_transfers set status = 'posted', verified_at = now(), verified_by_user_id = v_actor where id = t.id;
  perform parbon.assert_cash_non_negative(t.from_cash_holder_user_id);
  perform parbon.log_detail('transfer_confirmed', 'money_transfer', t.id, null, jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'posted', 'kind', t.transfer_kind, 'amount_paise', t.amount_paise));
  return parbon.finish_command('confirm_transfer', p_request_key, v_params, 'money_transfer', t.id, null,
    jsonb_build_object('transfer_id', t.id, 'event_id', t.event_id));
end $$;

create or replace function parbon.reject_transfer(p_transfer_id uuid, p_reason text, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; t parbon.money_transfers;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  if p_reason is null or btrim(p_reason) = '' then raise exception 'A rejection reason is required'; end if;
  v_params := jsonb_build_object('t', p_transfer_id, 'why', p_reason);
  v_res := parbon.begin_command('reject_transfer', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  select * into t from parbon.money_transfers where id = p_transfer_id for update;
  if not found then raise exception 'Transfer not found'; end if;
  if t.status <> 'pending' then raise exception 'This transfer is no longer pending' using errcode = 'check_violation'; end if;
  update parbon.money_transfers set status = 'rejected', verified_at = now(), verified_by_user_id = v_actor,
         decision_reason = btrim(p_reason) where id = t.id;
  perform parbon.log_detail('transfer_rejected', 'money_transfer', t.id, btrim(p_reason),
    jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'rejected'));
  return parbon.finish_command('reject_transfer', p_request_key, v_params, 'money_transfer', t.id, btrim(p_reason),
    jsonb_build_object('transfer_id', t.id));
end $$;

-- post_transfer (immediate) is narrowed to a Treasurer depositing their OWN cash to the committee bank.
-- Volunteer cash moves only through submit -> confirm, so a pending request cannot be duplicated.
create or replace function parbon.post_transfer(p_transfer_kind text, p_transfer_on date, p_from_holder_user_id uuid,
  p_amount_paise bigint, p_to_holder_user_id uuid default null, p_payment_reference text default null,
  p_files jsonb default null, p_evidence_exception_reason text default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_actor uuid; v_params jsonb; v_res jsonb; v_kind parbon.transfer_kind; v_event uuid;
  v_balance bigint; v_exception text; v_id uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('k', p_transfer_kind, 'd', p_transfer_on, 'f', p_from_holder_user_id, 'a', p_amount_paise,
    't', p_to_holder_user_id, 'r', p_payment_reference, 'fl', p_files, 'x', p_evidence_exception_reason);
  v_res := parbon.begin_command('post_transfer', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  v_kind := p_transfer_kind::parbon.transfer_kind;
  if v_kind = 'cash_handover' or p_to_holder_user_id is not null then
    raise exception 'Immediate posting is only for a Treasurer depositing cash to the bank; volunteers hand cash over through a submitted transfer'
      using errcode = 'check_violation'; end if;
  if p_from_holder_user_id is distinct from v_actor then
    raise exception 'A Treasurer can only deposit cash from their own custody' using errcode = 'check_violation'; end if;
  if p_amount_paise is null or p_amount_paise <= 0 then raise exception 'Enter the amount deposited'; end if;
  select id into v_event from parbon.events where status = 'active';
  if v_event is null then raise exception 'There is no active event to record this transfer under'; end if;
  perform parbon.lock_event_for_write(v_event);
  perform 1 from parbon.app_users where id = v_actor for update;

  if exists (select 1 from parbon.paid_expenses where cash_holder_user_id = v_actor and status = 'pending') then
    raise exception 'Resolve your pending expense verifications before depositing cash' using errcode = 'check_violation'; end if;
  v_balance := parbon.cash_available(v_actor);
  if v_balance <= 0 then raise exception 'You have no cash in custody'; end if;
  if p_amount_paise > v_balance then
    raise exception 'The amount exceeds the cash in custody (% paise)', v_balance using errcode = 'check_violation'; end if;

  v_exception := parbon.evidence_exception(p_payment_reference, p_files, p_evidence_exception_reason, true);
  insert into parbon.money_transfers(created_by_user_id, event_id, transfer_on, transfer_kind, amount_paise,
      from_cash_holder_user_id, to_cash_holder_user_id, payment_reference, operation_id)
  values (v_actor, v_event, p_transfer_on, v_kind, p_amount_paise, v_actor, null, p_payment_reference, parbon.current_operation_id())
  returning id into v_id;
  perform parbon.attach_files(p_files, p_transfer => v_id);
  perform parbon.log_detail('transfer_posted', 'money_transfer', v_id, v_exception, null,
                           jsonb_build_object('kind', v_kind, 'amount_paise', p_amount_paise));
  return parbon.finish_command('post_transfer', p_request_key, v_params, 'money_transfer', v_id, v_exception,
    jsonb_build_object('transfer_id', v_id, 'event_id', v_event,
                       'warnings', parbon.find_duplicates(p_payment_reference, p_amount_paise, p_transfer_on, null)));
end $$;

-- close_event: also refuse while transfers await confirmation.
create or replace function parbon.close_event(p_event_id uuid, p_reason text default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_actor uuid; v_params jsonb; v_res jsonb; e parbon.events;
  v_pending jsonb; v_cancelled_donations integer; v_cancelled_sponsorships integer;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('e', p_event_id, 'why', p_reason);
  v_res := parbon.begin_command('close_event', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  select * into e from parbon.events where id = p_event_id for update;
  if not found then raise exception 'Event not found'; end if;
  if e.status <> 'active' then raise exception 'Only the active event can be closed (status is %)', e.status; end if;

  select jsonb_build_object(
    'pending_donations',     (select count(*) from parbon.donation_payments p join parbon.donation_promises pr on pr.id = p.donation_promise_id
                              where pr.event_id = p_event_id and p.status = 'pending'),
    'pending_sponsorships',  (select count(*) from parbon.sponsorship_payments where event_id = p_event_id and status = 'pending'),
    'pending_expenses',      (select count(*) from parbon.paid_expenses where status = 'pending'
                              and parbon.category_event(budget_child_category_id) = p_event_id),
    'open_reimbursements',   (select count(*) from parbon.reimbursement_requests where status in ('submitted','returned')
                              and parbon.category_event(budget_child_category_id) = p_event_id),
    'pending_transfers',     (select count(*) from parbon.money_transfers where event_id = p_event_id and status = 'pending'))
  into v_pending;
  if exists (select 1 from jsonb_each_text(v_pending) where value::int > 0) then
    raise exception 'Cannot close: unresolved items remain %', v_pending using errcode = 'check_violation';
  end if;

  update parbon.donation_promises pr
     set cancelled_at = now(), cancelled_by_user_id = v_actor, cancellation_reason = 'Event closed'
   where pr.event_id = p_event_id and pr.cancelled_at is null
     and pr.promised_amount_paise > (select coalesce(sum(parbon.signed_amount(p.amount_paise, p.entry_kind)), 0)
                                     from parbon.donation_payments p where p.donation_promise_id = pr.id and p.status = 'posted');
  get diagnostics v_cancelled_donations = row_count;
  update parbon.sponsorship_promises pr
     set cancelled_at = now(), cancelled_by_user_id = v_actor, cancellation_reason = 'Event closed'
   where pr.event_id = p_event_id and pr.cancelled_at is null
     and pr.promised_amount_paise > (select coalesce(sum(parbon.signed_amount(p.amount_paise, p.entry_kind)), 0)
                                     from parbon.sponsorship_payments p where p.sponsorship_promise_id = pr.id and p.status = 'posted');
  get diagnostics v_cancelled_sponsorships = row_count;

  update parbon.events set status = 'closed', closed_at = now(), closed_by_user_id = v_actor where id = p_event_id;
  perform parbon.log_detail('event_closed', 'event', p_event_id, p_reason,
                           jsonb_build_object('status', 'active'),
                           jsonb_build_object('status', 'closed', 'donation_promises_cancelled', v_cancelled_donations,
                                              'sponsorship_promises_cancelled', v_cancelled_sponsorships));
  return parbon.finish_command('close_event', p_request_key, v_params, 'event', p_event_id, p_reason,
    jsonb_build_object('event_id', p_event_id, 'donation_promises_cancelled', v_cancelled_donations,
                       'sponsorship_promises_cancelled', v_cancelled_sponsorships));
end $$;

-- create_user needs the identity provider's user id; resolve it from the e-mail the person signs in with.
-- The person must already exist in the identity provider (invited or signed up).
create or replace function parbon.create_user_by_email(p_email text, p_contact_id uuid, p_role parbon.user_role,
  p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_subject text;
begin
  perform parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  if nullif(btrim(coalesce(p_email, '')), '') is null then raise exception 'Enter the login e-mail'; end if;
  if to_regclass('auth.users') is null then
    raise exception 'The identity provider is not available in this database'; end if;
  execute 'select id::text from auth.users where lower(email) = lower($1) limit 1' into v_subject using btrim(p_email);
  if v_subject is null then
    raise exception 'No sign-in account exists for % yet. Invite this e-mail in the identity provider first', btrim(p_email)
      using errcode = 'no_data_found'; end if;
  return parbon.create_user(v_subject, p_contact_id, p_role, p_request_key);
end $$;

-- ---------------------------------------------------------------------------
-- 3. Read projections
-- ---------------------------------------------------------------------------
-- The view reads x_ledger itself (as its owner). Calling the internal cash helpers would need execute
-- rights for the application role, which would let it ask for anyone's balance.
create or replace view parbon.v_my_cash_custody with (security_barrier = true) as
  select h.holder_user_id,
         case when h.role = 'treasurer_admin' then h.available_paise end as custody_paise,
         h.has_pending_expenses,
         h.available_paise > 0 as has_cash
  from (
    select u.id as holder_user_id, u.role,
           coalesce((select sum(l.cash_delta_paise) from parbon.x_ledger l where l.cash_holder_user_id = u.id), 0)::bigint
           - coalesce((select sum(t.amount_paise) from parbon.money_transfers t
                       where t.from_cash_holder_user_id = u.id and t.status = 'pending'), 0)::bigint as available_paise,
           exists (select 1 from parbon.paid_expenses x where x.cash_holder_user_id = u.id and x.status = 'pending') as has_pending_expenses
    from parbon.app_users u
    where u.id = parbon.current_user_id() and u.role in ('volunteer','treasurer_admin')
  ) h;

create or replace view parbon.v_money_transfers with (security_barrier = true) as
  select t.id as transfer_id, t.event_id, t.transfer_on, t.transfer_kind, t.amount_paise, t.status,
         t.from_cash_holder_user_id as from_holder_user_id, fc.display_name as from_holder_name,
         t.to_cash_holder_user_id as to_holder_user_id, tc.display_name as to_holder_name,
         t.payment_reference, t.decision_reason, t.created_at, t.verified_at,
         vc.display_name as verified_by_name, t.entry_kind, t.reverses_id, t.replaces_id,
         (select count(*) from parbon.supporting_files f where f.money_transfer_id = t.id and f.is_current)::int as file_count
  from parbon.money_transfers t
  join parbon.app_users fu on fu.id = t.from_cash_holder_user_id
  join parbon.contacts fc  on fc.id = fu.contact_id
  left join parbon.app_users tu on tu.id = t.to_cash_holder_user_id
  left join parbon.contacts tc  on tc.id = tu.contact_id
  left join parbon.app_users vu on vu.id = t.verified_by_user_id
  left join parbon.contacts vc  on vc.id = vu.contact_id
  where parbon.is_treasurer()
     or (parbon.current_user_role() = 'volunteer' and t.from_cash_holder_user_id = parbon.current_user_id());

-- A volunteer must be able to choose a receiving Treasurer, but v_app_users shows them only themselves.
create or replace view parbon.v_transfer_recipients with (security_barrier = true) as
  select u.id as user_id, c.display_name, u.is_main_treasurer
  from parbon.app_users u join parbon.contacts c on c.id = u.contact_id
  where u.is_active and u.role = 'treasurer_admin'
    and parbon.current_user_role() in ('volunteer','treasurer_admin');

create or replace view parbon.v_starting_balances with (security_barrier = true) as
  select max(b.amount_paise) filter (where b.balance_kind = 'bank')::bigint as bank_paise,
         max(b.amount_paise) filter (where b.balance_kind = 'cash')::bigint as cash_paise,
         min(b.effective_on) as effective_on,
         max(c.display_name) filter (where b.balance_kind = 'cash') as cash_holder_name,
         min(b.created_at) as entered_at
  from parbon.starting_balances b
  left join parbon.app_users u on u.id = b.cash_holder_user_id
  left join parbon.contacts c on c.id = u.contact_id
  where parbon.is_treasurer()
  having count(*) > 0;

-- Audit history for the Reports screen: v_change_history (same row and value visibility) plus the actor's name.
-- Auditors could not resolve actor ids, because v_app_users shows them only themselves.
create or replace view parbon.v_audit_history with (security_barrier = true) as
  select h.id, h.changed_at, h.action, h.entity_kind, h.entity_id, h.actor_kind, h.actor_user_id,
         case when parbon.current_user_role() in ('treasurer_admin', 'member_auditor')
              then (select c.display_name from parbon.app_users u join parbon.contacts c on c.id = u.contact_id
                    where u.id = h.actor_user_id) end as actor_name,
         h.reason, h.before_data, h.after_data
  from parbon.v_change_history h;

create or replace view parbon.v_app_settings with (security_barrier = true) as
  select s.setting_key, s.setting_value
  from parbon.app_settings s
  where parbon.is_treasurer();

-- ---------------------------------------------------------------------------
-- 4. Grants
-- ---------------------------------------------------------------------------
grant select on parbon.v_my_cash_custody, parbon.v_money_transfers, parbon.v_transfer_recipients, parbon.v_starting_balances,
                parbon.v_app_settings, parbon.v_audit_history to parbon_app;
grant execute on function
  parbon.submit_transfer(text, date, uuid, bigint, text, jsonb, text),
  parbon.confirm_transfer(uuid, text),
  parbon.reject_transfer(uuid, text, text),
  parbon.create_user_by_email(text, uuid, parbon.user_role, text),
  parbon.close_event(uuid, text, text)
to parbon_app;
revoke all on function parbon.guard_transfer_update() from public;

commit;
