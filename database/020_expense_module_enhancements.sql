-- =============================================================================
-- Parbon v1 / 020_expense_module_enhancements.sql
-- Incremental migration for the Expense & Claims module. Apply once, after 019.
-- Safe to re-run: the view is replaced, nothing is dropped. No table, column, enum or business-rule change.
--
-- Why: the existing projections cannot serve the Expenses screens.
--   v_posted_event_activity   posted rows only; no status, claim, correction or evidence information.
--   v_queue_pending_vendor_expenses / v_treasurer_action_queue   Treasurer-only, so a Volunteer could never
--                             see the status or rejection reason of their own vendor payment.
-- v_expense_records is the expense counterpart of v_donation_payments / v_sponsorship_payments (019).
-- Claims already have v_reimbursement_requests, and every command already exists (012, 013).
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- One row per paid_expenses record: confirmed, pending and rejected, including the reversal and
-- replacement rows written by corrections.
--
-- Who sees which rows (the event must also be visible to the caller):
--   Treasurer          every expense
--   Volunteer          every confirmed expense + their OWN pending and rejected vendor payments
--   Member / Auditor   confirmed expenses only
--
-- Sensitive columns are NULL unless the caller is allowed them ("personal" = Treasurer, the person who
-- recorded the expense, or the volunteer whose reimbursement it settles):
--   payment_reference, recorded_by_name, comments, funding_source, rejection_reason/_at/_by_name   personal
--   correction_reason, corrected_at, claim_submitter_name                                       personal or Auditor
--   evidence_exception_reason, cash_holder_name                                                 Treasurer only (cash custody)
--   attachments                                                                                 only files the caller may open
-- funding_class (committee_bank | committee_cash | donor_direct | sponsor_direct) is open to every role: it never
-- says WHOSE cash was used. Attachment entries carry ids and metadata, never a storage key.
-- Evidence attached to an original expense is also listed on its reversal and replacement rows.
-- ---------------------------------------------------------------------------
create or replace view parbon.v_expense_records with (security_barrier = true) as
  select x.id as expense_id, pc.event_id, x.reimbursement_request_id as claim_id,
         x.vendor_contact_id, v.display_name as vendor_name,
         x.budget_child_category_id, pc.name as parent_category_name, cc.name as child_category_name,
         x.amount_paise, parbon.signed_amount(x.amount_paise, x.entry_kind) as signed_amount_paise,
         x.paid_on, x.payment_method, x.status, x.entry_kind,
         case x.funding_source when 'committee_bank' then 'committee_bank'
                               when 'donor_direct' then 'donor_direct'
                               when 'sponsor_direct' then 'sponsor_direct'
                               else 'committee_cash' end as funding_class,
         case when own.ok then x.funding_source::text end as funding_source,
         x.reverses_id, x.replaces_id, rv.id as reversed_by_id, rp.id as replaced_by_id,
         (x.status = 'posted' and x.entry_kind <> 'reversal' and rv.id is null) as is_effective,
         x.created_at as recorded_at, x.verified_at, vc.display_name as verified_by_name,
         case when own.ok then x.payment_reference end as payment_reference,
         case when own.ok then x.comments end as comments,
         case when own.ok then rc.display_name end as recorded_by_name,
         case when parbon.is_treasurer() then x.evidence_exception_reason end as evidence_exception_reason,
         case when parbon.is_treasurer() then hc.display_name end as cash_holder_name,
         case when own.ok or parbon.current_user_role() = 'member_auditor' then sc.display_name end as claim_submitter_name,
         case when x.status = 'posted' or own.ok then lk.kind end as linked_kind,
         case when x.status = 'posted' or own.ok then lk.payment_id end as linked_payment_id,
         case when x.status = 'posted' or own.ok then lk.promise_id end as linked_promise_id,
         case when x.status = 'posted' or own.ok then lk.party_name end as linked_party_name,
         case when own.ok then rej.reason end as rejection_reason,
         case when own.ok then rej.changed_at end as rejected_at,
         case when own.ok then rej.by_name end as rejected_by_name,
         case when own.ok or parbon.current_user_role() = 'member_auditor' then corr.reason end as correction_reason,
         case when own.ok or parbon.current_user_role() = 'member_auditor' then corr.changed_at end as corrected_at,
         coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'file_kind', f.file_kind, 'filename', f.original_filename,
                                                       'mime_type', f.mime_type, 'size_bytes', f.size_bytes) order by f.created_at)
                   from parbon.supporting_files f
                   where f.is_current and f.paid_expense_id = any (chain.ids) and parbon.can_access_file(f.id)), '[]'::jsonb) as attachments
  from parbon.paid_expenses x
  join parbon.budget_child_categories cc on cc.id = x.budget_child_category_id
  join parbon.budget_parent_categories pc on pc.id = cc.parent_category_id
  join parbon.contacts v on v.id = x.vendor_contact_id
  join parbon.app_users ru on ru.id = x.created_by_user_id
  join parbon.contacts rc on rc.id = ru.contact_id
  left join parbon.app_users vu on vu.id = x.verified_by_user_id
  left join parbon.contacts vc on vc.id = vu.contact_id
  left join parbon.app_users hu on hu.id = x.cash_holder_user_id
  left join parbon.contacts hc on hc.id = hu.contact_id
  left join parbon.reimbursement_requests cl on cl.id = x.reimbursement_request_id
  left join parbon.app_users su on su.id = cl.submitted_by_user_id
  left join parbon.contacts sc on sc.id = su.contact_id
  left join parbon.paid_expenses rv on rv.reverses_id = x.id
  left join parbon.paid_expenses rp on rp.replaces_id = x.id
  cross join lateral (select parbon.is_treasurer()
                             or x.created_by_user_id = parbon.current_user_id()
                             or cl.submitted_by_user_id = parbon.current_user_id() as ok) own
  -- every expense this row descends from, so corrections keep showing the original evidence
  cross join lateral (
    with recursive chain(id, parent) as (
      select x.id, coalesce(x.replaces_id, x.reverses_id)
      union all
      select p.id, coalesce(p.replaces_id, p.reverses_id) from parbon.paid_expenses p join chain c on p.id = c.parent)
    select array_agg(id) as ids from chain) chain
  -- the donation or sponsorship payment this expense was posted with (donor/sponsor-direct)
  left join lateral (
    select l.kind, l.payment_id, l.promise_id, l.party_name
    from (select 'donation'::text as kind, d.id as payment_id, d.donation_promise_id as promise_id, dct.display_name as party_name
          from parbon.donation_payments d
          join parbon.donation_promises dp on dp.id = d.donation_promise_id
          join parbon.contacts dct on dct.id = dp.donor_contact_id
          where d.paid_expense_id = x.id
          union all
          select 'sponsorship', s.id, s.sponsorship_promise_id, sct.display_name
          from parbon.sponsorship_payments s
          join parbon.contacts sct on sct.id = s.sponsor_contact_id
          where s.paid_expense_id = x.id) l
    limit 1) lk on true
  left join lateral (select h.reason, h.changed_at,
                            (select c2.display_name from parbon.app_users u2 join parbon.contacts c2 on c2.id = u2.contact_id
                             where u2.id = h.actor_user_id) as by_name
                     from parbon.change_history h
                     where (h.entity_kind = 'paid_expense' and h.entity_id = x.id and h.action = 'expense_rejected')
                        or (lk.payment_id is not null and h.entity_id = lk.payment_id
                            and h.action in ('donation_rejected', 'sponsorship_rejected'))
                     order by h.changed_at desc limit 1) rej on x.status = 'rejected'
  left join lateral (select h.reason, h.changed_at from parbon.change_history h
                     where h.entity_kind = 'paid_expense'
                       and h.entity_id = case when x.entry_kind = 'original' then rv.id else x.id end
                       and h.action in ('correction_reversal', 'correction_replacement')
                     order by h.changed_at desc limit 1) corr on true
  where parbon.can_see_event(pc.event_id)
    and (parbon.is_treasurer() or x.status = 'posted'
         or (parbon.current_user_role() = 'volunteer' and x.created_by_user_id = parbon.current_user_id()));

grant select on parbon.v_expense_records to parbon_app;

commit;
