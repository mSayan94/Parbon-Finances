-- =============================================================================
-- Parbon v1 / 024_action_centre_enhancements.sql
-- Action Centre module. Incremental, idempotent, one transaction. Run after 001-023.
--
-- Assessment of what already exists (nothing here duplicates it):
--   queue of pending work ....... v_treasurer_action_queue (009), v_reimbursement_requests, v_expense_records (020),
--                                 v_donation_payments / v_sponsorship_payments (019)
--   verify / reject / settle .... verify_receipt, reject_pending_record, settle_claim, return_claim, reject_claim,
--                                 verify_volunteer_expense, resubmit_claim (all audited, role- and event-checked)
--   evidence access ............. attachments on the views + the trusted file service
--   budget and evidence exceptions v_treasurer_action_queue + v_budget_vs_actual
--
-- One genuine functional gap:
--   A donor- or sponsor-direct payment recorded by a volunteer is stored as TWO pending rows: the payment and the
--   expense it posts with. v_treasurer_action_queue listed both ("Donation awaiting verification" and "Expense
--   awaiting verification"), so Home, the navigation badge and the queue counted one piece of work twice. Both
--   rows are verified together by verify_receipt, so only the payment belongs in the queue.
--   -> the unverified_expense branch now skips expenses that belong to a donation or sponsorship payment.
--
--   A second gap, in the same view: "posted without evidence" listed a donation or sponsorship payment AND its
--   correction. A correction reverses the original and posts a replacement, and both carry the exception reason, so a
--   Rs 500 donation corrected to Rs 400 produced two exceptions. The payment branches now skip an original that has
--   been reversed, exactly as x_effective_expenses already does for expenses (no reversal row of its own, either).
--      Columns, order and grants are unchanged (create or replace), so nothing that reads the view changes shape.
-- =============================================================================
begin;

create or replace view parbon.v_treasurer_action_queue with (security_barrier = true) as
  select 'claim_awaiting_settlement'::text as item_kind, r.id as entity_id,
         parbon.category_event(r.budget_child_category_id) as event_id,
         r.claimed_amount_paise as amount_paise, r.bill_date as item_date, r.created_at as since,
         'Reimbursement claim awaiting settlement'::text as detail
  from parbon.reimbursement_requests r where r.status = 'submitted' and parbon.is_treasurer()
  union all
  select 'unverified_donation', p.id, pr.event_id, p.amount_paise, p.paid_on, p.created_at, 'Donation awaiting verification'
  from parbon.donation_payments p join parbon.donation_promises pr on pr.id = p.donation_promise_id
  where p.status = 'pending' and parbon.is_treasurer()
  union all
  select 'unverified_sponsorship', p.id, p.event_id, p.amount_paise, p.paid_on, p.created_at, 'Sponsorship awaiting verification'
  from parbon.sponsorship_payments p where p.status = 'pending' and parbon.is_treasurer()
  union all
  select 'unverified_expense', x.id, parbon.category_event(x.budget_child_category_id), x.amount_paise, x.paid_on, x.created_at,
         'Expense awaiting verification'
  from parbon.paid_expenses x
  where x.status = 'pending' and parbon.is_treasurer()
    -- a donor/sponsor-direct payment is verified through its donation or sponsorship record; listing the expense too would count it twice
    and not exists (select 1 from parbon.donation_payments d where d.paid_expense_id = x.id)
    and not exists (select 1 from parbon.sponsorship_payments sp where sp.paid_expense_id = x.id)
  union all
  select case when b.is_unbudgeted then 'budget_exception_unbudgeted' else 'budget_exception_over_budget' end,
         b.child_category_id, b.event_id, b.actual_paise, null::date, null::timestamptz,
         case when b.is_unbudgeted then 'Spending in an unallocated category' else 'Spending above the allocation' end
  from parbon.v_budget_vs_actual b join parbon.events e on e.id = b.event_id
  where (b.is_unbudgeted or b.is_over_budget) and e.status = 'active' and parbon.is_treasurer()
  union all
  select 'evidence_exception', x.id, parbon.category_event(x.budget_child_category_id), x.amount_paise, x.paid_on, x.created_at,
         'Posted without evidence: ' || x.evidence_exception_reason
  from parbon.x_effective_expenses x
  where x.evidence_exception_reason is not null and parbon.is_treasurer()
    and (select status from parbon.events where id = parbon.category_event(x.budget_child_category_id)) = 'active'
  union all
  select 'evidence_exception', p.id, pr.event_id, p.amount_paise, p.paid_on, p.created_at,
         'Donation posted without evidence: ' || p.evidence_exception_reason
  from parbon.donation_payments p join parbon.donation_promises pr on pr.id = p.donation_promise_id
  where p.evidence_exception_reason is not null and p.status = 'posted' and p.entry_kind <> 'reversal'
    and not exists (select 1 from parbon.donation_payments r where r.reverses_id = p.id)
    and parbon.is_treasurer() and (select status from parbon.events where id = pr.event_id) = 'active'
  union all
  select 'evidence_exception', p.id, p.event_id, p.amount_paise, p.paid_on, p.created_at,
         'Sponsorship posted without evidence: ' || p.evidence_exception_reason
  from parbon.sponsorship_payments p
  where p.evidence_exception_reason is not null and p.status = 'posted' and p.entry_kind <> 'reversal'
    and not exists (select 1 from parbon.sponsorship_payments r where r.reverses_id = p.id)
    and parbon.is_treasurer() and (select status from parbon.events where id = p.event_id) = 'active';

commit;
