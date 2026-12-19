-- =============================================================================
-- Parbon v1 / 009_views.sql
-- x_*  : internal calculation views (NOT granted to the application role)
-- v_*  : authorised projections served to the application role (see 014)
-- Role gating happens inside each v_* view via parbon.current_user_role().
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- x_ledger: the single posted-money ledger every report is derived from.
-- One row per posted effect. Amounts are signed with parbon.signed_amount().
--   contribution_paise : donations + sponsorships (incl. vendor-directed)
--   collection_paise   : committee-destined receipts only
--   expense_paise      : all expenses (incl. donor/sponsor-direct)
--   bank_delta / cash_delta : effect on committee Bank / Cash
-- ---------------------------------------------------------------------------
create view parbon.x_ledger as
  -- donations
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
  -- sponsorships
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
  -- expenses
  select parbon.category_event(x.budget_child_category_id), x.paid_on, 'expense', 'paid_expenses', x.id, x.entry_kind,
         0, 0, parbon.signed_amount(x.amount_paise, x.entry_kind),
         case when x.funding_source = 'committee_bank' then -parbon.signed_amount(x.amount_paise, x.entry_kind) else 0 end,
         case when x.funding_source in ('treasurer_cash','volunteer_cash')
              then -parbon.signed_amount(x.amount_paise, x.entry_kind) else 0 end,
         x.cash_holder_user_id
  from parbon.paid_expenses x
  where x.status = 'posted'
  union all
  -- transfers: source holder side (cash out; Bank in for UPI handover / deposit)
  select t.event_id, t.transfer_on, 'transfer_out', 'money_transfers', t.id, t.entry_kind,
         0, 0, 0,
         case when t.transfer_kind in ('upi_handover','bank_deposit') then parbon.signed_amount(t.amount_paise, t.entry_kind) else 0 end,
         -parbon.signed_amount(t.amount_paise, t.entry_kind),
         t.from_cash_holder_user_id
  from parbon.money_transfers t
  union all
  -- transfers: destination holder side of a cash handover (cash in)
  select t.event_id, t.transfer_on, 'transfer_in', 'money_transfers', t.id, t.entry_kind,
         0, 0, 0, 0, parbon.signed_amount(t.amount_paise, t.entry_kind), t.to_cash_holder_user_id
  from parbon.money_transfers t
  where t.transfer_kind = 'cash_handover'
  union all
  -- opening balances (no event: excluded from event income)
  select null::uuid, b.effective_on, 'opening', 'starting_balances', b.id, 'original'::parbon.entry_kind,
         0, 0, 0,
         case when b.balance_kind = 'bank' then b.amount_paise else 0 end,
         case when b.balance_kind = 'cash' then b.amount_paise else 0 end,
         b.cash_holder_user_id
  from parbon.starting_balances b;

-- Custody of one holder (used under lock when posting / handing over cash).
create function parbon.cash_balance(p_holder uuid) returns bigint
language sql stable as $$
  select coalesce(sum(cash_delta_paise), 0)::bigint from parbon.x_ledger where cash_holder_user_id = p_holder
$$;

-- Effective (not reversed, posted) expense rows.
create view parbon.x_effective_expenses as
  select x.* from parbon.paid_expenses x
  where x.status = 'posted' and x.entry_kind in ('original','replacement')
    and not exists (select 1 from parbon.paid_expenses r where r.reverses_id = x.id);

-- Event financial snapshot (ungated).
create view parbon.x_event_summary as
  with per_event as (
    select event_id,
           sum(contribution_paise)::bigint as contributions_paise,
           sum(collection_paise)::bigint   as collections_paise,
           sum(expense_paise)::bigint      as expenditure_paise,
           sum(bank_delta_paise + cash_delta_paise)::bigint as net_funds_paise
    from parbon.x_ledger where event_id is not null group by event_id),
  opening as (
    select coalesce(sum(bank_delta_paise + cash_delta_paise), 0)::bigint as amt from parbon.x_ledger where event_id is null)
  select e.id as event_id, e.financial_year_id, fy.year_number, e.name as event_name, e.status, e.activated_at, e.closed_at,
         (select amt from opening)
           + coalesce((select sum(p2.net_funds_paise) from per_event p2
                       join parbon.events e2 on e2.id = p2.event_id
                       where e2.activated_at < e.activated_at), 0)::bigint   as opening_funds_paise,
         coalesce(p.contributions_paise, 0) as contributions_paise,
         coalesce(p.collections_paise, 0)   as collections_paise,
         coalesce(p.expenditure_paise, 0)   as expenditure_paise,
         coalesce(p.net_funds_paise, 0)     as net_funds_paise
  from parbon.events e
  join parbon.financial_years fy on fy.id = e.financial_year_id
  left join per_event p on p.event_id = e.id
  where e.status <> 'draft';

-- ---------------------------------------------------------------------------
-- Public projections
-- ---------------------------------------------------------------------------
create view parbon.v_events_by_year with (security_barrier = true) as
  select fy.year_number, e.id as event_id, e.name as event_name, e.status,
         e.starts_on, e.activated_at, e.closed_at, e.copied_from_event_id
  from parbon.events e join parbon.financial_years fy on fy.id = e.financial_year_id
  where parbon.can_see_event(e.id);

create view parbon.v_budget_categories with (security_barrier = true) as
  select p.event_id, p.id as parent_category_id, p.name as parent_name,
         c.id as child_category_id, c.name as child_name, c.planned_amount_paise,
         case when c.planned_amount_paise is null then 'unallocated'
              when c.planned_amount_paise = 0 then 'zero' else 'allocated' end as allocation_state
  from parbon.budget_child_categories c
  join parbon.budget_parent_categories p on p.id = c.parent_category_id
  where parbon.can_see_event(p.event_id);

create view parbon.v_budget_vs_actual with (security_barrier = true) as
  select p.event_id, p.id as parent_category_id, p.name as parent_name,
         c.id as child_category_id, c.name as child_name,
         c.planned_amount_paise as allocation_paise,
         a.actual_paise,
         case when parbon.is_treasurer() then k.commitments_paise end as open_commitments_paise,
         case when parbon.is_treasurer() and c.planned_amount_paise is not null
              then c.planned_amount_paise - a.actual_paise - k.commitments_paise end as remaining_paise,
         case when parbon.is_treasurer() and c.planned_amount_paise is not null
              then greatest(a.actual_paise - c.planned_amount_paise, 0) end as overspend_paise,
         (c.planned_amount_paise is null and a.actual_paise > 0) as is_unbudgeted,
         (c.planned_amount_paise is not null and a.actual_paise > c.planned_amount_paise) as is_over_budget
  from parbon.budget_child_categories c
  join parbon.budget_parent_categories p on p.id = c.parent_category_id
  cross join lateral (
    select coalesce(sum(parbon.signed_amount(x.amount_paise, x.entry_kind)), 0)::bigint as actual_paise
    from parbon.paid_expenses x where x.budget_child_category_id = c.id and x.status = 'posted') a
  cross join lateral (
    select coalesce(sum(r.claimed_amount_paise), 0)::bigint as commitments_paise
    from parbon.reimbursement_requests r where r.budget_child_category_id = c.id and r.status = 'submitted') k
  where parbon.can_see_event(p.event_id);

create view parbon.v_donation_promise_balances with (security_barrier = true) as
  select pr.id as promise_id, pr.event_id, pr.donor_contact_id, ct.display_name as donor_name,
         pr.promised_on, pr.promise_source, pr.solicitor_user_id,
         pr.promised_amount_paise,
         f.fulfilled_paise as net_fulfilled_paise,
         f.pending_paise   as pending_verification_paise,
         case when pr.cancelled_at is not null then 0
              else greatest(pr.promised_amount_paise - f.fulfilled_paise, 0) end as open_paise,
         case when pr.cancelled_at is not null
              then greatest(pr.promised_amount_paise - f.fulfilled_paise, 0) else 0 end as cancelled_paise,
         greatest(f.fulfilled_paise - pr.promised_amount_paise, 0) as excess_paise,
         pr.cancelled_at, pr.cancellation_reason
  from parbon.donation_promises pr
  join parbon.contacts ct on ct.id = pr.donor_contact_id
  cross join lateral (
    select coalesce(sum(parbon.signed_amount(p.amount_paise, p.entry_kind)) filter (where p.status = 'posted'), 0)::bigint as fulfilled_paise,
           coalesce(sum(p.amount_paise) filter (where p.status = 'pending'), 0)::bigint as pending_paise
    from parbon.donation_payments p where p.donation_promise_id = pr.id) f
  where parbon.can_see_event(pr.event_id);

create view parbon.v_sponsorship_promise_balances with (security_barrier = true) as
  select pr.id as promise_id, pr.event_id, pr.sponsor_contact_id, ct.display_name as sponsor_name,
         pr.promised_on, pr.promised_amount_paise,
         f.fulfilled_paise as net_fulfilled_paise,
         f.pending_paise   as pending_verification_paise,
         case when pr.cancelled_at is not null then 0
              else greatest(pr.promised_amount_paise - f.fulfilled_paise, 0) end as open_paise,
         case when pr.cancelled_at is not null
              then greatest(pr.promised_amount_paise - f.fulfilled_paise, 0) else 0 end as cancelled_paise,
         greatest(f.fulfilled_paise - pr.promised_amount_paise, 0) as excess_paise,
         pr.cancelled_at, pr.cancellation_reason
  from parbon.sponsorship_promises pr
  join parbon.contacts ct on ct.id = pr.sponsor_contact_id
  cross join lateral (
    select coalesce(sum(parbon.signed_amount(p.amount_paise, p.entry_kind)) filter (where p.status = 'posted'), 0)::bigint as fulfilled_paise,
           coalesce(sum(p.amount_paise) filter (where p.status = 'pending'), 0)::bigint as pending_paise
    from parbon.sponsorship_payments p where p.sponsorship_promise_id = pr.id) f
  where parbon.can_see_event(pr.event_id);

create view parbon.v_reimbursement_requests with (security_barrier = true) as
  select r.id as claim_id, parbon.category_event(r.budget_child_category_id) as event_id,
         pc.name as parent_category_name, cc.name as child_category_name, r.budget_child_category_id,
         r.submitted_by_user_id, sc.display_name as submitted_by_name,
         r.vendor_contact_id, v.display_name as vendor_name,
         r.bill_date, r.claimed_amount_paise, r.comments,
         bill.id as bill_file_id, bill.original_filename as bill_reference,
         r.status,
         case r.status when 'submitted' then 'Submitted/Pending Approval'
                       when 'settled'   then 'Approved/Settled'
                       when 'returned'  then 'Returned'
                       else 'Rejected' end as status_group,
         d.reason as last_decision_reason, d.action as last_decision_action, d.changed_at as last_decision_at,
         d.after_data ->> 'approval_type' as approval_type,
         r.current_settlement_expense_id,
         s.amount_paise as settled_amount_paise, s.paid_on as settled_on, s.funding_source as settled_funding_source,
         s.payment_method as settled_payment_method, s.payment_reference as settled_payment_reference,
         s.verified_at as settled_at, sbc.display_name as settled_by_name,
         case when s.id is not null then coalesce((select jsonb_agg(jsonb_build_object('id', pf.id, 'file_kind', pf.file_kind,
              'filename', pf.original_filename) order by pf.created_at)
              from parbon.supporting_files pf
              join parbon.paid_expenses pe on pe.id = pf.paid_expense_id
              where pe.reimbursement_request_id = r.id and pf.is_current), '[]'::jsonb) end as settlement_attachments,
         r.created_at, r.updated_at
  from parbon.reimbursement_requests r
  join parbon.budget_child_categories cc on cc.id = r.budget_child_category_id
  join parbon.budget_parent_categories pc on pc.id = cc.parent_category_id
  join parbon.app_users su on su.id = r.submitted_by_user_id
  join parbon.contacts sc on sc.id = su.contact_id
  join parbon.contacts v on v.id = r.vendor_contact_id
  left join parbon.paid_expenses s on s.id = r.current_settlement_expense_id
  left join parbon.app_users sbu on sbu.id = s.verified_by_user_id
  left join parbon.contacts sbc on sbc.id = sbu.contact_id
  left join lateral (select f.id, f.original_filename from parbon.supporting_files f
                     where f.reimbursement_request_id = r.id and f.file_kind = 'bill' and f.is_current limit 1) bill on true
  left join lateral (select h.reason, h.action, h.changed_at, h.after_data from parbon.change_history h
                     where h.entity_kind = 'reimbursement_request' and h.entity_id = r.id
                       and h.action in ('claim_returned','claim_rejected','claim_settled')
                     order by h.changed_at desc limit 1) d on true
  where parbon.can_see_event(pc.event_id)
    and (parbon.current_user_role() in ('treasurer_admin','member_auditor')
         or r.submitted_by_user_id = parbon.current_user_id());

create view parbon.v_treasurer_action_queue with (security_barrier = true) as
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
  from parbon.paid_expenses x where x.status = 'pending' and parbon.is_treasurer()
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
    and parbon.is_treasurer() and (select status from parbon.events where id = pr.event_id) = 'active'
  union all
  select 'evidence_exception', p.id, p.event_id, p.amount_paise, p.paid_on, p.created_at,
         'Sponsorship posted without evidence: ' || p.evidence_exception_reason
  from parbon.sponsorship_payments p
  where p.evidence_exception_reason is not null and p.status = 'posted' and p.entry_kind <> 'reversal'
    and parbon.is_treasurer() and (select status from parbon.events where id = p.event_id) = 'active';

-- Report-ready posted activity. No per-person custody columns on purpose.
create view parbon.v_posted_event_activity with (security_barrier = true) as
  select pr.event_id, 'donation'::text as activity_kind, p.id as source_id, p.paid_on as occurred_on, p.entry_kind,
         parbon.signed_amount(p.amount_paise, p.entry_kind) as signed_amount_paise,
         null::text as parent_category_name, null::text as child_category_name,
         ct.display_name as counterparty_name, p.payment_method,
         case when p.destination = 'vendor' then 'donor_direct'
              when p.payment_method = 'cash' then 'committee_cash' else 'committee_bank' end as funding_class,
         (p.destination = 'committee') as is_committee_collection,
         p.paid_expense_id as paired_record_id
  from parbon.donation_payments p
  join parbon.donation_promises pr on pr.id = p.donation_promise_id
  join parbon.contacts ct on ct.id = pr.donor_contact_id
  where p.status = 'posted' and parbon.can_see_event(pr.event_id)
  union all
  select p.event_id, 'sponsorship', p.id, p.paid_on, p.entry_kind,
         parbon.signed_amount(p.amount_paise, p.entry_kind), null, null, ct.display_name, p.payment_method,
         case when p.destination = 'vendor' then 'sponsor_direct'
              when p.payment_method = 'cash' then 'committee_cash' else 'committee_bank' end,
         (p.destination = 'committee'), p.paid_expense_id
  from parbon.sponsorship_payments p
  join parbon.contacts ct on ct.id = p.sponsor_contact_id
  where p.status = 'posted' and parbon.can_see_event(p.event_id)
  union all
  select pc.event_id, 'expense', x.id, x.paid_on, x.entry_kind,
         parbon.signed_amount(x.amount_paise, x.entry_kind), pc.name, cc.name, v.display_name, x.payment_method,
         case x.funding_source when 'committee_bank' then 'committee_bank'
                               when 'treasurer_cash' then 'committee_cash'
                               when 'volunteer_cash' then 'committee_cash'
                               else x.funding_source::text end,
         false,
         coalesce((select dp.id from parbon.donation_payments dp where dp.paid_expense_id = x.id),
                  (select sp.id from parbon.sponsorship_payments sp where sp.paid_expense_id = x.id))
  from parbon.paid_expenses x
  join parbon.budget_child_categories cc on cc.id = x.budget_child_category_id
  join parbon.budget_parent_categories pc on pc.id = cc.parent_category_id
  join parbon.contacts v on v.id = x.vendor_contact_id
  where x.status = 'posted' and parbon.can_see_event(pc.event_id);

-- Committee-facing aggregate. Available to Spend = Total Committee Funds = Bank + all Cash.
create view parbon.v_committee_balances with (security_barrier = true) as
  select coalesce(sum(bank_delta_paise), 0)::bigint as bank_paise,
         coalesce(sum(cash_delta_paise), 0)::bigint as cash_paise,
         (coalesce(sum(bank_delta_paise), 0) + coalesce(sum(cash_delta_paise), 0))::bigint as available_to_spend_paise,
         (coalesce(sum(bank_delta_paise), 0) + coalesce(sum(cash_delta_paise), 0))::bigint as total_committee_funds_paise
  from parbon.x_ledger
  where parbon.current_user_role() is not null;

-- Per-person custody: Treasurer/Admin only.
create view parbon.v_cash_by_holder with (security_barrier = true) as
  select u.id as holder_user_id, c.display_name as holder_name, u.role as holder_role,
         coalesce(sum(l.cash_delta_paise) filter (where l.ledger_kind = 'opening'), 0)::bigint as opening_paise,
         coalesce(sum(l.cash_delta_paise) filter (where l.ledger_kind in ('donation','sponsorship')), 0)::bigint as receipts_paise,
         coalesce(sum(l.cash_delta_paise) filter (where l.ledger_kind = 'expense'), 0)::bigint as expenses_paise,
         coalesce(sum(l.cash_delta_paise) filter (where l.ledger_kind = 'transfer_in'), 0)::bigint as transfers_in_paise,
         coalesce(sum(l.cash_delta_paise) filter (where l.ledger_kind = 'transfer_out'), 0)::bigint as transfers_out_paise,
         coalesce(sum(l.cash_delta_paise), 0)::bigint as custody_paise
  from parbon.app_users u
  join parbon.contacts c on c.id = u.contact_id
  left join parbon.x_ledger l on l.cash_holder_user_id = u.id
  where parbon.is_treasurer()
  group by u.id, c.display_name, u.role;

create view parbon.v_event_financial_summary with (security_barrier = true) as
  select s.event_id, s.year_number, s.event_name, s.status,
         s.opening_funds_paise, s.contributions_paise, s.collections_paise, s.expenditure_paise,
         s.opening_funds_paise + s.net_funds_paise as closing_or_current_balance_paise
  from parbon.x_event_summary s
  where parbon.can_see_event(s.event_id);

-- Calendar-year totals. Carry-forward is a balance, not a flow: first opening, last closing.
create view parbon.v_financial_year_summary with (security_barrier = true) as
  select s.year_number,
         sum(s.contributions_paise)::bigint as contributions_paise,
         sum(s.collections_paise)::bigint   as collections_paise,
         sum(s.expenditure_paise)::bigint   as expenditure_paise,
         (array_agg(s.opening_funds_paise order by s.activated_at asc))[1] as opening_funds_paise,
         (array_agg(s.opening_funds_paise + s.net_funds_paise order by s.activated_at desc))[1] as closing_or_current_balance_paise
  from parbon.x_event_summary s
  where parbon.current_user_role() is not null
  group by s.year_number;

create view parbon.v_change_history with (security_barrier = true) as
  select h.id, h.operation_id, h.action, h.entity_kind, h.entity_id, h.actor_kind, h.actor_user_id,
         h.changed_at, h.reason,
         case when parbon.is_treasurer() then h.before_data end as before_data,
         case when parbon.is_treasurer() then h.after_data - 'fingerprint' end as after_data,
         coalesce(dp.reverses_id, sp.reverses_id, ex.reverses_id, mt.reverses_id) as reverses_id,
         coalesce(dp.replaces_id, sp.replaces_id, ex.replaces_id, mt.replaces_id) as replaces_id
  from parbon.change_history h
  left join parbon.donation_payments dp    on h.entity_kind = 'donation_payment'    and dp.id = h.entity_id
  left join parbon.sponsorship_payments sp on h.entity_kind = 'sponsorship_payment' and sp.id = h.entity_id
  left join parbon.paid_expenses ex        on h.entity_kind = 'paid_expense'        and ex.id = h.entity_id
  left join parbon.money_transfers mt      on h.entity_kind = 'money_transfer'      and mt.id = h.entity_id
  where case parbon.current_user_role()
          when 'treasurer_admin' then true
          when 'member_auditor'  then h.entity_kind not in ('app_user','notification_device','setting')
          when 'volunteer'       then h.actor_user_id = parbon.current_user_id()
          else false end;

-- ---------------------------------------------------------------------------
-- Lookups for the app (no secrets, no per-person custody)
-- ---------------------------------------------------------------------------
create view parbon.v_me with (security_barrier = true) as
  select u.id as user_id, u.role, u.is_main_treasurer, c.id as contact_id, c.display_name
  from parbon.app_users u join parbon.contacts c on c.id = u.contact_id
  where u.id = parbon.current_user_id();

create view parbon.v_contacts with (security_barrier = true) as
  select c.id as contact_id, c.display_name, c.contact_kind, c.is_active,
         case when parbon.is_treasurer() then c.email end as email,
         case when parbon.is_treasurer() then c.phone end as phone
  from parbon.contacts c
  where parbon.current_user_role() is not null;

-- Users: the Treasurer sees everyone; others see themselves only.
create view parbon.v_app_users with (security_barrier = true) as
  select u.id as user_id, c.display_name, u.role, u.is_active, u.is_main_treasurer, u.contact_id
  from parbon.app_users u join parbon.contacts c on c.id = u.contact_id
  where parbon.is_treasurer() or u.id = parbon.current_user_id();

-- Evidence metadata. NO storage key: the app gets attachment ids and asks the trusted file service (parbon.get_file_access, service-only),
-- which authorises against the linked record before a trusted service serves the private object.
create view parbon.v_supporting_files with (security_barrier = true) as
  select f.id, f.file_kind, f.original_filename, f.mime_type, f.size_bytes, f.is_current, f.created_at,
         f.created_by_user_id,
         f.reimbursement_request_id, f.paid_expense_id, f.donation_payment_id, f.sponsorship_payment_id, f.money_transfer_id
  from parbon.supporting_files f
  where parbon.can_access_file(f.id);

-- ---------------------------------------------------------------------------
-- Treasurer work queues (one per kind). Each row carries attachment ids for the same screen.
-- ---------------------------------------------------------------------------
-- Reimbursements awaiting settlement ONLY (settled / returned / rejected live in v_reimbursement_requests).
create view parbon.v_queue_reimbursements with (security_barrier = true) as
  select r.id as claim_id, parbon.category_event(r.budget_child_category_id) as event_id,
         r.submitted_by_user_id as volunteer_user_id, sc.display_name as volunteer_name,
         pc.name as parent_category_name, cc.name as child_category_name,
         r.claimed_amount_paise, r.vendor_contact_id, v.display_name as vendor_name,
         r.bill_date, r.comments, r.status, r.created_at as submitted_at,
         case when r.claimed_amount_paise < parbon.approval_threshold_paise()
              then 'automatic' else 'explicit_treasurer_approval' end as approval_type_required,
         coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'file_kind', f.file_kind, 'filename', f.original_filename)
                   order by f.created_at) from parbon.supporting_files f
                   where f.reimbursement_request_id = r.id and f.is_current), '[]'::jsonb) as attachments
  from parbon.reimbursement_requests r
  join parbon.budget_child_categories cc on cc.id = r.budget_child_category_id
  join parbon.budget_parent_categories pc on pc.id = cc.parent_category_id
  join parbon.app_users su on su.id = r.submitted_by_user_id
  join parbon.contacts sc on sc.id = su.contact_id
  join parbon.contacts v on v.id = r.vendor_contact_id
  where r.status = 'submitted' and parbon.is_treasurer();

create view parbon.v_queue_pending_donations with (security_barrier = true) as
  select p.id as payment_id, pr.id as promise_id, pr.event_id, pr.donor_contact_id as party_contact_id,
         ct.display_name as party_name, p.amount_paise, p.paid_on, p.destination, p.payment_method, p.payment_reference,
         p.paid_expense_id, vc.display_name as vendor_name, cc.name as category_name,
         p.created_by_user_id as declared_by_user_id, dc.display_name as declared_by_name, p.created_at as declared_at,
         coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'file_kind', f.file_kind, 'filename', f.original_filename)
                   order by f.created_at) from parbon.supporting_files f
                   where f.is_current and (f.donation_payment_id = p.id or f.paid_expense_id = p.paid_expense_id)), '[]'::jsonb) as attachments
  from parbon.donation_payments p
  join parbon.donation_promises pr on pr.id = p.donation_promise_id
  join parbon.contacts ct on ct.id = pr.donor_contact_id
  join parbon.app_users du on du.id = p.created_by_user_id
  join parbon.contacts dc on dc.id = du.contact_id
  left join parbon.paid_expenses x on x.id = p.paid_expense_id
  left join parbon.contacts vc on vc.id = x.vendor_contact_id
  left join parbon.budget_child_categories cc on cc.id = x.budget_child_category_id
  where p.status = 'pending' and parbon.is_treasurer();

create view parbon.v_queue_pending_sponsorships with (security_barrier = true) as
  select p.id as payment_id, p.sponsorship_promise_id as promise_id, p.event_id, p.sponsor_contact_id as party_contact_id,
         ct.display_name as party_name, p.amount_paise, p.paid_on, p.destination, p.payment_method, p.payment_reference,
         p.paid_expense_id, vc.display_name as vendor_name, cc.name as category_name,
         p.created_by_user_id as declared_by_user_id, dc.display_name as declared_by_name, p.created_at as declared_at,
         coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'file_kind', f.file_kind, 'filename', f.original_filename)
                   order by f.created_at) from parbon.supporting_files f
                   where f.is_current and (f.sponsorship_payment_id = p.id or f.paid_expense_id = p.paid_expense_id)), '[]'::jsonb) as attachments
  from parbon.sponsorship_payments p
  join parbon.contacts ct on ct.id = p.sponsor_contact_id
  join parbon.app_users du on du.id = p.created_by_user_id
  join parbon.contacts dc on dc.id = du.contact_id
  left join parbon.paid_expenses x on x.id = p.paid_expense_id
  left join parbon.contacts vc on vc.id = x.vendor_contact_id
  left join parbon.budget_child_categories cc on cc.id = x.budget_child_category_id
  where p.status = 'pending' and parbon.is_treasurer();

-- Volunteer-declared vendor payments from cash they hold, awaiting the Treasurer's confirmation.
create view parbon.v_queue_pending_vendor_expenses with (security_barrier = true) as
  select x.id as expense_id, parbon.category_event(x.budget_child_category_id) as event_id,
         pc.name as parent_category_name, cc.name as child_category_name,
         x.vendor_contact_id, v.display_name as vendor_name, x.amount_paise, x.paid_on, x.payment_method,
         x.payment_reference, x.comments,
         x.created_by_user_id as declared_by_user_id, dc.display_name as declared_by_name, x.created_at as declared_at,
         coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'file_kind', f.file_kind, 'filename', f.original_filename)
                   order by f.created_at) from parbon.supporting_files f
                   where f.paid_expense_id = x.id and f.is_current), '[]'::jsonb) as attachments
  from parbon.paid_expenses x
  join parbon.budget_child_categories cc on cc.id = x.budget_child_category_id
  join parbon.budget_parent_categories pc on pc.id = cc.parent_category_id
  join parbon.contacts v on v.id = x.vendor_contact_id
  join parbon.app_users du on du.id = x.created_by_user_id
  join parbon.contacts dc on dc.id = du.contact_id
  where x.status = 'pending' and x.funding_source = 'volunteer_cash' and parbon.is_treasurer();

commit;
