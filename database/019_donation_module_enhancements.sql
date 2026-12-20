-- =============================================================================
-- Parbon v1 / 019_donation_module_enhancements.sql
-- Incremental migration for the Donation & Sponsorship module. Apply once, after 018.
-- Safe to re-run: views and the function are replaced, nothing is dropped.
--
--   1. v_donation_payments / v_sponsorship_payments  (authorised payment ledgers)
--   2. reject_pending_record: rejecting the only payment of an automatically generated
--      donation promise cancels that promise in the same transaction.
--
-- No table, column, enum, index or business rule changes: the 18 tables are untouched.
-- Promise balances already net reversals and replacements through parbon.signed_amount
-- (v_donation_promise_balances / v_sponsorship_promise_balances), so they are not redefined.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- Payment ledgers
-- One row per payment record: confirmed, pending and rejected, including the reversal and
-- replacement rows written by corrections.
--
-- Who sees which rows (the event must also be visible to the caller):
--   Treasurer          every payment
--   Volunteer          every confirmed payment + their OWN pending and rejected payments
--   Member / Auditor   confirmed payments only
--
-- Sensitive columns are NULL unless the caller is allowed them:
--   payment_reference, recorded_by_name, rejection_reason, rejected_at, rejected_by_name   Treasurer, or the person who recorded it
--   evidence_exception_reason, cash_collector_user_id, cash_collector_name   Treasurer only (cash custody)
--   correction_reason, corrected_at                                       Treasurer, Auditor, or the person who recorded it
--   attachments                                                           only files the caller may open (can_access_file)
-- Attachment rows carry ids and metadata, never a storage key.
-- ---------------------------------------------------------------------------
create or replace view parbon.v_donation_payments with (security_barrier = true) as
  select p.id as payment_id, pr.event_id, p.donation_promise_id as promise_id,
         pr.donor_contact_id as party_contact_id, ct.display_name as party_name,
         pr.promise_source::text as promise_source,
         p.amount_paise, parbon.signed_amount(p.amount_paise, p.entry_kind) as signed_amount_paise,
         p.paid_on, p.destination, p.payment_method, p.status, p.entry_kind,
         p.reverses_id, p.replaces_id, rv.id as reversed_by_id, rp.id as replaced_by_id,
         (p.status = 'posted' and p.entry_kind <> 'reversal' and rv.id is null) as is_effective,
         p.created_at as recorded_at, p.verified_at, vc.display_name as verified_by_name,
         case when own.ok then p.payment_reference end as payment_reference,
         case when own.ok then rc.display_name end as recorded_by_name,
         case when parbon.is_treasurer() then p.evidence_exception_reason end as evidence_exception_reason,
         case when parbon.is_treasurer() then p.cash_collector_user_id end as cash_collector_user_id,
         case when parbon.is_treasurer() then cc.display_name end as cash_collector_name,
         p.paid_expense_id, vend.display_name as vendor_name, pc.name as parent_category_name, cat.name as child_category_name,
         case when own.ok then rej.reason end as rejection_reason,
         case when own.ok then rej.changed_at end as rejected_at,
         case when own.ok or parbon.current_user_role() = 'member_auditor' then corr.reason end as correction_reason,
         case when own.ok or parbon.current_user_role() = 'member_auditor' then corr.changed_at end as corrected_at,
         coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'file_kind', f.file_kind, 'filename', f.original_filename,
                                                       'mime_type', f.mime_type, 'size_bytes', f.size_bytes) order by f.created_at)
                   from parbon.supporting_files f
                   where f.is_current and parbon.can_access_file(f.id)
                     and (f.donation_payment_id = p.id or f.paid_expense_id = p.paid_expense_id)), '[]'::jsonb) as attachments,
         case when own.ok then rej.by_name end as rejected_by_name
  from parbon.donation_payments p
  join parbon.donation_promises pr on pr.id = p.donation_promise_id
  join parbon.contacts ct on ct.id = pr.donor_contact_id
  join parbon.app_users ru on ru.id = p.created_by_user_id
  join parbon.contacts rc on rc.id = ru.contact_id
  left join parbon.app_users vu on vu.id = p.verified_by_user_id
  left join parbon.contacts vc on vc.id = vu.contact_id
  left join parbon.app_users cu on cu.id = p.cash_collector_user_id
  left join parbon.contacts cc on cc.id = cu.contact_id
  left join parbon.donation_payments rv on rv.reverses_id = p.id
  left join parbon.donation_payments rp on rp.replaces_id = p.id
  left join parbon.paid_expenses x on x.id = p.paid_expense_id
  left join parbon.contacts vend on vend.id = x.vendor_contact_id
  left join parbon.budget_child_categories cat on cat.id = x.budget_child_category_id
  left join parbon.budget_parent_categories pc on pc.id = cat.parent_category_id
  cross join lateral (select parbon.is_treasurer() or p.created_by_user_id = parbon.current_user_id() as ok) own
  left join lateral (select h.reason, h.changed_at,
                            (select c.display_name from parbon.app_users u join parbon.contacts c on c.id = u.contact_id where u.id = h.actor_user_id) as by_name
                     from parbon.change_history h
                     where h.entity_kind = 'donation_payment' and h.entity_id = p.id and h.action = 'donation_rejected'
                     order by h.changed_at desc limit 1) rej on p.status = 'rejected'
  left join lateral (select h.reason, h.changed_at from parbon.change_history h
                     where h.entity_kind = 'donation_payment'
                       and h.entity_id = case when p.entry_kind = 'original' then rv.id else p.id end
                       and h.action in ('correction_reversal', 'correction_replacement')
                     order by h.changed_at desc limit 1) corr on true
  where parbon.can_see_event(pr.event_id)
    and (parbon.is_treasurer() or p.status = 'posted'
         or (parbon.current_user_role() = 'volunteer' and p.created_by_user_id = parbon.current_user_id()));

create or replace view parbon.v_sponsorship_payments with (security_barrier = true) as
  select p.id as payment_id, p.event_id, p.sponsorship_promise_id as promise_id,
         p.sponsor_contact_id as party_contact_id, ct.display_name as party_name,
         null::text as promise_source,
         p.amount_paise, parbon.signed_amount(p.amount_paise, p.entry_kind) as signed_amount_paise,
         p.paid_on, p.destination, p.payment_method, p.status, p.entry_kind,
         p.reverses_id, p.replaces_id, rv.id as reversed_by_id, rp.id as replaced_by_id,
         (p.status = 'posted' and p.entry_kind <> 'reversal' and rv.id is null) as is_effective,
         p.created_at as recorded_at, p.verified_at, vc.display_name as verified_by_name,
         case when own.ok then p.payment_reference end as payment_reference,
         case when own.ok then rc.display_name end as recorded_by_name,
         case when parbon.is_treasurer() then p.evidence_exception_reason end as evidence_exception_reason,
         case when parbon.is_treasurer() then p.cash_collector_user_id end as cash_collector_user_id,
         case when parbon.is_treasurer() then cc.display_name end as cash_collector_name,
         p.paid_expense_id, vend.display_name as vendor_name, pc.name as parent_category_name, cat.name as child_category_name,
         case when own.ok then rej.reason end as rejection_reason,
         case when own.ok then rej.changed_at end as rejected_at,
         case when own.ok or parbon.current_user_role() = 'member_auditor' then corr.reason end as correction_reason,
         case when own.ok or parbon.current_user_role() = 'member_auditor' then corr.changed_at end as corrected_at,
         coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'file_kind', f.file_kind, 'filename', f.original_filename,
                                                       'mime_type', f.mime_type, 'size_bytes', f.size_bytes) order by f.created_at)
                   from parbon.supporting_files f
                   where f.is_current and parbon.can_access_file(f.id)
                     and (f.sponsorship_payment_id = p.id or f.paid_expense_id = p.paid_expense_id)), '[]'::jsonb) as attachments,
         case when own.ok then rej.by_name end as rejected_by_name
  from parbon.sponsorship_payments p
  join parbon.contacts ct on ct.id = p.sponsor_contact_id
  join parbon.app_users ru on ru.id = p.created_by_user_id
  join parbon.contacts rc on rc.id = ru.contact_id
  left join parbon.app_users vu on vu.id = p.verified_by_user_id
  left join parbon.contacts vc on vc.id = vu.contact_id
  left join parbon.app_users cu on cu.id = p.cash_collector_user_id
  left join parbon.contacts cc on cc.id = cu.contact_id
  left join parbon.sponsorship_payments rv on rv.reverses_id = p.id
  left join parbon.sponsorship_payments rp on rp.replaces_id = p.id
  left join parbon.paid_expenses x on x.id = p.paid_expense_id
  left join parbon.contacts vend on vend.id = x.vendor_contact_id
  left join parbon.budget_child_categories cat on cat.id = x.budget_child_category_id
  left join parbon.budget_parent_categories pc on pc.id = cat.parent_category_id
  cross join lateral (select parbon.is_treasurer() or p.created_by_user_id = parbon.current_user_id() as ok) own
  left join lateral (select h.reason, h.changed_at,
                            (select c.display_name from parbon.app_users u join parbon.contacts c on c.id = u.contact_id where u.id = h.actor_user_id) as by_name
                     from parbon.change_history h
                     where h.entity_kind = 'sponsorship_payment' and h.entity_id = p.id and h.action = 'sponsorship_rejected'
                     order by h.changed_at desc limit 1) rej on p.status = 'rejected'
  left join lateral (select h.reason, h.changed_at from parbon.change_history h
                     where h.entity_kind = 'sponsorship_payment'
                       and h.entity_id = case when p.entry_kind = 'original' then rv.id else p.id end
                       and h.action in ('correction_reversal', 'correction_replacement')
                     order by h.changed_at desc limit 1) corr on true
  where parbon.can_see_event(p.event_id)
    and (parbon.is_treasurer() or p.status = 'posted'
         or (parbon.current_user_role() = 'volunteer' and p.created_by_user_id = parbon.current_user_id()));

grant select on parbon.v_donation_payments, parbon.v_sponsorship_payments to parbon_app;

-- ---------------------------------------------------------------------------
-- reject_pending_record (replaces the 011 version; same signature and grants).
-- New: when the rejected donation was the ONLY payment behind an automatically generated
-- promise (promise_source = 'with_receipt') and no other effective or pending payment exists,
-- that promise is cancelled in the same transaction. Explicit (standalone) promises are kept.
-- Both actions are written to change_history under one operation.
-- ---------------------------------------------------------------------------
create or replace function parbon.reject_pending_record(p_kind text, p_id uuid, p_reason text, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_actor uuid; v_params jsonb; v_res jsonb; v_event uuid; v_expense uuid; v_status parbon.record_status;
  v_promise uuid; v_source parbon.promise_source; v_auto boolean := false;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  if p_reason is null or btrim(p_reason) = '' then raise exception 'A reason is required'; end if;
  if p_kind not in ('donation','sponsorship','expense') then raise exception 'Kind must be donation, sponsorship or expense'; end if;
  v_params := jsonb_build_object('k', p_kind, 'i', p_id, 'why', p_reason);
  v_res := parbon.begin_command('reject_pending_record', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  if p_kind = 'donation' then
    select pr.event_id, p.paid_expense_id, p.status, p.donation_promise_id into v_event, v_expense, v_status, v_promise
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

  if p_kind = 'donation' then
    select promise_source into v_source from parbon.donation_promises
      where id = v_promise and cancelled_at is null for update;
    if found and v_source = 'with_receipt' and not exists (
         select 1 from parbon.donation_payments o
         where o.donation_promise_id = v_promise and o.id <> p_id
           and (o.status = 'pending'
                or (o.status = 'posted' and o.entry_kind <> 'reversal'
                    and not exists (select 1 from parbon.donation_payments r where r.reverses_id = o.id)))) then
      update parbon.donation_promises
         set cancelled_at = now(), cancelled_by_user_id = v_actor,
             cancellation_reason = 'Automatically cancelled: its only payment was rejected - ' || btrim(p_reason)
       where id = v_promise;
      perform parbon.log_detail('donation_promise_auto_cancelled', 'donation_promise', v_promise, p_reason,
                               jsonb_build_object('cancelled', false),
                               jsonb_build_object('cancelled', true, 'rejected_payment_id', p_id));
      v_auto := true;
    end if;
  end if;

  return parbon.finish_command('reject_pending_record', p_request_key, v_params,
                              case p_kind when 'expense' then 'paid_expense' else p_kind || '_payment' end, p_id, p_reason,
                              jsonb_build_object('id', p_id, 'status', 'rejected',
                                                 'promise_id', v_promise, 'promise_cancelled', v_auto));
end $$;

-- ---------------------------------------------------------------------------
-- Concurrency: recording a payment vs rejecting/cancelling its promise.
-- record_donation / record_sponsorship_payment now take FOR SHARE on the promise row (after the
-- event lock, so the order matches close_event) and re-read cancelled_at once the lock is held.
-- reject_pending_record locks it FOR UPDATE and cancel_promise updates it; both conflict with
-- FOR SHARE, so whichever starts second waits, then sees the other's committed result:
--   payment first  -> the rejection sees it and keeps the promise;
--   cancel first   -> the payment is refused with "The promise has been cancelled".
-- Only the lock and the re-check are new; the rest is the 011 body unchanged.
-- ---------------------------------------------------------------------------
create or replace function parbon.record_donation(p_donor_contact_id uuid, p_amount_paise bigint, p_paid_on date,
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
  if p_promise_id is not null then
    -- Same row lock the rejection and cancellation take: they serialise, and the state is re-read after the wait.
    select * into pr from parbon.donation_promises where id = p_promise_id for share;
    if pr.cancelled_at is not null then raise exception 'The promise has been cancelled' using errcode = 'check_violation'; end if;
  end if;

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

create or replace function parbon.record_sponsorship_payment(p_sponsor_contact_id uuid, p_amount_paise bigint, p_paid_on date,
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
  if p_promise_id is not null then
    select * into pr from parbon.sponsorship_promises where id = p_promise_id for share;
    if pr.cancelled_at is not null then raise exception 'The promise has been cancelled' using errcode = 'check_violation'; end if;
  end if;

  v_out := parbon.insert_receipt('sponsorship', v_event, p_promise_id, p_sponsor_contact_id, p_amount_paise, p_paid_on,
      p_destination, p_payment_method, p_payment_reference, p_vendor_contact_id, p_budget_child_category_id,
      p_evidence_exception_reason, p_files, v_actor);
  return parbon.finish_command('record_sponsorship_payment', p_request_key, v_params, 'sponsorship_payment',
                              (v_out ->> 'payment_id')::uuid, null, v_out);
end $$;

commit;
