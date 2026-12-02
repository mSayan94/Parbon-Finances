-- Derived figures. Nothing here is stored. All views run with the caller's rights
-- (security_invoker), so RLS decides who sees what; dashboard_totals() is the
-- deliberate exception for people who may see totals but not individual rows.

create view public.v_account_balances with (security_invoker = true) as
select a.id as account_id, a.name, a.type, a.sort_order, a.is_active,
       coalesce(sum(case le.direction when 'in' then le.amount else -le.amount end), 0)::numeric(14,2) as balance
from public.accounts a
left join public.ledger_entries le on le.account_id = a.id
group by a.id;

create view public.v_account_balances_year with (security_invoker = true) as
select le.year_id, a.id as account_id, a.name, a.type,
       sum(case le.direction when 'in' then le.amount else -le.amount end)::numeric(14,2) as balance
from public.ledger_entries le join public.accounts a on a.id = le.account_id
group by le.year_id, a.id;

-- Received counts verified payments plus donor-funded expense payments. A payment still
-- awaiting verification is not received yet.
create view public.v_pledge_status with (security_invoker = true) as
select pl.id as pledge_id, pl.year_id, pl.donor_id, pl.donor_category_id, pl.committed_amount,
       r.via_accounts, r.via_donor_payment, r.received,
       (pl.committed_amount - r.received)::numeric(14,2) as balance_due,
       case
         when r.received > pl.committed_amount then 'overpaid'
         when r.received > 0 and pl.committed_amount - r.received <= 0 then 'received'
         when r.received > 0 then 'partial'
         else 'pending'
       end as status
from public.pledges pl
cross join lateral (
  select coalesce((select sum(dp.amount) from public.donation_payments dp where dp.pledge_id = pl.id and dp.status = 'verified'), 0)::numeric(14,2) as via_accounts,
         coalesce((select sum(ep.amount) from public.expense_payments ep
                   where ep.donor_id = pl.donor_id and ep.year_id = pl.year_id and ep.status = 'posted'), 0)::numeric(14,2) as via_donor_payment
) v
cross join lateral (select (v.via_accounts + v.via_donor_payment)::numeric(14,2) as received, v.via_accounts, v.via_donor_payment) r;

create view public.v_budget_vs_actual with (security_invoker = true) as
with keys as (
  select year_id, category_id from public.budget_lines where is_current
  union
  select e.year_id, e.category_id from public.expense_payments ep join public.expenses e on e.id = ep.expense_id where ep.status = 'posted'
), spent as (
  select e.year_id, e.category_id, sum(ep.amount) as amount
  from public.expense_payments ep join public.expenses e on e.id = ep.expense_id
  where ep.status = 'posted' group by e.year_id, e.category_id
)
select k.year_id, k.category_id, c.name as category, bl.id as budget_line_id,
       bl.budget_amount, bl.market_quotation, (bl.approved_by is not null) as approved, (bl.id is null) as unbudgeted,
       coalesce(s.amount, 0)::numeric(14,2) as spent,
       case when bl.budget_amount is null then null else (bl.budget_amount - coalesce(s.amount, 0)) end as variance,
       case when bl.budget_amount is null or bl.budget_amount = 0 then null else coalesce(s.amount, 0) / bl.budget_amount end as pct_utilised,
       case when bl.market_quotation is null then null else (bl.market_quotation - coalesce(s.amount, 0)) end as quotation_variance,
       case when bl.market_quotation is null or bl.market_quotation = 0 then null else coalesce(s.amount, 0) / bl.market_quotation end as quotation_pct,
       case
         when coalesce(s.amount, 0) <= 0 then 'not_started'
         when coalesce(s.amount, 0) >= coalesce(nullif(bl.market_quotation, 0), bl.budget_amount, 0)
           then case when coalesce(nullif(bl.market_quotation, 0), bl.budget_amount, 0) = 0 then 'paid_no_budget' else 'fully_paid' end
         else 'partially_paid'
       end as status
from keys k
join public.expense_categories c on c.id = k.category_id
left join public.budget_lines bl on bl.year_id = k.year_id and bl.category_id = k.category_id and bl.is_current
left join spent s on s.year_id = k.year_id and s.category_id = k.category_id;

create view public.v_fund_summary with (security_invoker = true) as
select y.id as year_id, y.label, y.status,
  o.opening,
  pl.committed,
  d.verified as collected_via_accounts,
  x.donor_funded as collected_via_donor_payment,
  (d.verified + x.donor_funded)::numeric(14,2) as collected,
  (pl.committed - d.verified - x.donor_funded)::numeric(14,2) as pending,
  b.budget_total,
  x.spent,
  (b.budget_total - x.spent)::numeric(14,2) as budget_remaining,
  l.net_movement,
  (o.opening + d.verified + x.donor_funded - x.spent)::numeric(14,2) as closing,
  l.ledger_balance
from public.puja_years y
cross join lateral (select coalesce(sum(case le.direction when 'in' then le.amount else -le.amount end), 0)::numeric(14,2) as opening
                    from public.ledger_entries le join public.accounts a on a.id = le.account_id
                    where le.year_id = y.id and le.source_type = 'opening' and a.type <> 'pass_through') o
cross join lateral (select coalesce(sum(committed_amount), 0)::numeric(14,2) as committed from public.pledges where year_id = y.id) pl
cross join lateral (select coalesce(sum(amount), 0)::numeric(14,2) as verified from public.donation_payments where year_id = y.id and status = 'verified') d
cross join lateral (select coalesce(sum(ep.amount), 0)::numeric(14,2) as spent,
                           coalesce(sum(ep.amount) filter (where f.is_donor_funded), 0)::numeric(14,2) as donor_funded
                    from public.expense_payments ep join public.funded_by_types f on f.id = ep.funded_by_id
                    where ep.year_id = y.id and ep.status = 'posted') x
cross join lateral (select coalesce(sum(budget_amount), 0)::numeric(14,2) as budget_total from public.budget_lines where year_id = y.id and is_current) b
cross join lateral (select
        coalesce(sum(case le.direction when 'in' then le.amount else -le.amount end) filter (where le.source_type <> 'opening'), 0)::numeric(14,2) as net_movement,
        coalesce(sum(case le.direction when 'in' then le.amount else -le.amount end), 0)::numeric(14,2) as ledger_balance
      from public.ledger_entries le join public.accounts a on a.id = le.account_id
      where le.year_id = y.id and a.type <> 'pass_through') l;

-- Today, in the organisation's time zone. (The app passes the device date to get_today() instead.)
create view public.v_today with (security_invoker = true) as
select 'donation'::text as kind, dp.id, dp.doc_no, dp.year_id, dp.received_on as on_date, dp.amount, dp.status,
       d.full_name as party, pm.name as mode
from public.donation_payments dp
join public.pledges pl on pl.id = dp.pledge_id join public.donors d on d.id = pl.donor_id
join public.payment_modes pm on pm.id = dp.mode_id
where dp.received_on = app.local_today() and dp.status in ('pending_verification', 'verified')
union all
select 'expense', ep.id, e.doc_no, ep.year_id, ep.paid_on, ep.amount, ep.status,
       coalesce(v.name, e.description), pm.name
from public.expense_payments ep
join public.expenses e on e.id = ep.expense_id left join public.vendors v on v.id = e.vendor_id
join public.payment_modes pm on pm.id = ep.mode_id
where ep.paid_on = app.local_today() and ep.status = 'posted';

-- Same, for a date the device supplies. Runs as the caller, so RLS still applies.
create function public.get_today(p_date date)
returns table (kind text, id uuid, doc_no text, year_id uuid, on_date date, amount numeric, status text, party text, mode text)
language sql stable security invoker set search_path = '' as $$
  select 'donation'::text, dp.id, dp.doc_no, dp.year_id, dp.received_on, dp.amount, dp.status, d.full_name, pm.name
  from public.donation_payments dp
  join public.pledges pl on pl.id = dp.pledge_id join public.donors d on d.id = pl.donor_id
  join public.payment_modes pm on pm.id = dp.mode_id
  where dp.received_on = p_date and dp.status in ('pending_verification', 'verified')
  union all
  select 'expense', ep.id, e.doc_no, ep.year_id, ep.paid_on, ep.amount, ep.status, coalesce(v.name, e.description), pm.name
  from public.expense_payments ep
  join public.expenses e on e.id = ep.expense_id left join public.vendors v on v.id = e.vendor_id
  join public.payment_modes pm on pm.id = ep.mode_id
  where ep.paid_on = p_date and ep.status = 'posted'
  order by 1, 3;
$$;

-- Every figure that must agree with another one. ok = false means something is wrong.
create view public.v_integrity_checks with (security_invoker = true) as
select 'donations_vs_ledger'::text as check_code, y.id as year_id,
       (select coalesce(sum(amount), 0) from public.donation_payments where year_id = y.id and status = 'verified')::numeric(14,2) as expected,
       (select coalesce(sum(case direction when 'in' then amount else -amount end), 0) from public.ledger_entries
         where year_id = y.id and source_type = 'donation_payment')::numeric(14,2) as actual
from public.puja_years y
union all
select 'expense_payments_vs_ledger', y.id,
       (select coalesce(sum(ep.amount), 0) from public.expense_payments ep join public.funded_by_types f on f.id = ep.funded_by_id
         where ep.year_id = y.id and ep.status = 'posted' and not f.is_donor_funded)::numeric(14,2),
       (select coalesce(-sum(case direction when 'in' then amount else -amount end), 0) from public.ledger_entries
         where year_id = y.id and source_type = 'expense_payment')::numeric(14,2)
from public.puja_years y
union all
select 'donor_funded_nets_to_zero', y.id, 0::numeric(14,2),
       (select coalesce(sum(case direction when 'in' then amount else -amount end), 0) from public.ledger_entries
         where year_id = y.id and source_type in ('donor_funded_in', 'donor_funded_out'))::numeric(14,2)
from public.puja_years y
union all
select 'fund_closing_vs_ledger', fs.year_id, fs.closing, fs.ledger_balance from public.v_fund_summary fs;

create view public.v_integrity_results with (security_invoker = true) as
select check_code, year_id, expected, actual, (expected = actual) as ok from public.v_integrity_checks;

-- Things a reviewer should look at.
create view public.v_flags with (security_invoker = true) as
select 'no_bill'::text as flag, ep.year_id, ep.id as record_id, e.doc_no, ep.no_bill_reason as detail
from public.expense_payments ep join public.expenses e on e.id = ep.expense_id
where ep.status = 'posted' and ep.no_bill_reason is not null
union all
select 'unbudgeted', e.year_id, e.id, e.doc_no, 'no budget line for this category' from public.expenses e where e.unbudgeted and e.status not in ('rejected', 'cancelled')
union all
select 'needs_review', dp.year_id, dp.id, dp.doc_no, 'imported with a guessed value' from public.donation_payments dp where dp.needs_review and dp.status <> 'rejected'
union all
select 'needs_review', ep.year_id, ep.id, e.doc_no, 'imported with a guessed value' from public.expense_payments ep join public.expenses e on e.id = ep.expense_id where ep.needs_review and ep.status = 'posted'
union all
select 'overpaid', ps.year_id, ps.pledge_id, null, 'received exceeds committed' from public.v_pledge_status ps where ps.status = 'overpaid'
union all
select 'over_budget', b.year_id, b.category_id, b.category, 'spent exceeds budget' from public.v_budget_vs_actual b where b.variance is not null and b.variance < 0;

-- Totals for people who may see the dashboard but not individual rows (volunteers).
create function public.dashboard_totals(p_year_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_permission('totals.read');
  return jsonb_build_object(
    'fund', (select to_jsonb(fs) from public.v_fund_summary fs where fs.year_id = p_year_id),
    'accounts_all_time', coalesce((select jsonb_agg(to_jsonb(ab) order by ab.sort_order, ab.name) from public.v_account_balances ab where ab.is_active), '[]'::jsonb),
    'accounts_year', coalesce((select jsonb_agg(to_jsonb(ay)) from public.v_account_balances_year ay where ay.year_id = p_year_id), '[]'::jsonb),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object(
          'category_id', dc.id, 'name', dc.name, 'color', dc.color,
          'committed', x.committed, 'received', x.received) order by dc.sort_order, dc.name)
        from public.donor_categories dc
        cross join lateral (select coalesce(sum(committed_amount), 0) as committed, coalesce(sum(received), 0) as received
                            from public.v_pledge_status where year_id = p_year_id and donor_category_id = dc.id) x
        where dc.is_active or x.committed > 0), '[]'::jsonb),
    'budget', coalesce((select jsonb_agg(to_jsonb(b) order by b.category) from public.v_budget_vs_actual b where b.year_id = p_year_id), '[]'::jsonb)
  );
end $$;
