-- Reports: cash flow, event-wise, payables, restricted funds, year on year. Read-only; they run as the caller, so the
-- same row-level security (organisation and money.read_all) decides what a person can see.

-- ------------------------------------------------------------------ cash flow, month by month, real accounts only
-- Received and paid are net of corrections; moves between your own accounts and money that passed straight through a
-- donor or sponsor to a vendor are left out, so they never look like income or spending.
create function public.cash_flow(p_year_id uuid)
returns table (month date, received numeric, paid numeric, net numeric, closing numeric)
language sql stable security invoker set search_path = '' as $$
  with m as (
    select date_trunc('month', le.entry_date)::date as month,
           sum(case when le.source_type in ('donation_payment', 'sponsorship_payment') then (case le.direction when 'in' then le.amount else -le.amount end) else 0 end) as received,
           sum(case when le.source_type = 'expense_payment' then (case le.direction when 'out' then le.amount else -le.amount end) else 0 end) as paid
    from public.ledger_entries le
    join public.accounts a on a.id = le.account_id and a.type <> 'pass_through'
    where le.year_id = p_year_id and le.source_type not in ('opening', 'carry_forward', 'transfer', 'donor_funded_in', 'donor_funded_out')
    group by 1
  ), o as (
    select coalesce(sum(case le.direction when 'in' then le.amount else -le.amount end), 0) as amount
    from public.ledger_entries le join public.accounts a on a.id = le.account_id and a.type <> 'pass_through'
    where le.year_id = p_year_id and le.source_type in ('opening', 'carry_forward')
  )
  select m.month, m.received::numeric(14,2), m.paid::numeric(14,2), (m.received - m.paid)::numeric(14,2),
         (o.amount + sum(m.received - m.paid) over (order by m.month))::numeric(14,2)
  from m cross join o order by m.month;
$$;

-- ------------------------------------------------------------------ event-wise
create view public.v_event_summary with (security_invoker = true) as
select e.organisation_id, e.id as event_id, e.year_id, e.name as event_name,
       coalesce((select sum(a.amount) from public.fund_allocations a where a.event_id = e.id and a.is_current), 0)::numeric(14,2) as allocated,
       coalesce((select sum(p.amount) from public.sponsorships s join public.sponsorship_payments p on p.sponsorship_id = s.id and p.status = 'verified'
                  where s.event_id = e.id), 0)::numeric(14,2) as sponsorship_received,
       coalesce((select sum(ep.amount) from public.expense_classification c join public.expense_payments ep on ep.expense_id = c.expense_id and ep.status = 'posted'
                  where c.event_id = e.id), 0)::numeric(14,2) as spent,
       coalesce((select sum(x.bill_amount - coalesce((select sum(ep.amount) from public.expense_payments ep where ep.expense_id = x.id and ep.status = 'posted'), 0))
                   from public.expense_classification c join public.expenses x on x.id = c.expense_id and x.status = 'approved'
                  where c.event_id = e.id), 0)::numeric(14,2) as committed
from public.events e;

-- ------------------------------------------------------------------ payables: approved, not yet fully paid
create view public.v_payables with (security_invoker = true) as
select x.organisation_id, x.year_id, x.id as expense_id, x.doc_no, x.vendor_id, v.name as vendor, x.category_id, x.description,
       x.bill_date, x.bill_amount,
       p.paid::numeric(14,2) as paid,
       (x.bill_amount - p.paid)::numeric(14,2) as due
from public.expenses x
left join public.vendors v on v.id = x.vendor_id
cross join lateral (select coalesce(sum(ep.amount), 0) as paid from public.expense_payments ep where ep.expense_id = x.id and ep.status = 'posted') p
where x.status = 'approved' and x.bill_amount - p.paid > 0;

-- ------------------------------------------------------------------ restricted funds
create view public.v_restricted_funds with (security_invoker = true) as
select u.organisation_id, u.fund_id, u.name, u.restricted_event_id, u.received, u.allocated, u.spent,
       (u.received - u.spent)::numeric(14,2) as balance
from public.v_fund_utilisation u where u.kind = 'restricted';

-- ------------------------------------------------------------------ year on year
create function public.year_on_year()
returns table (year_id uuid, year_label text, start_date date, donations numeric, sponsorships numeric, income numeric, expenses numeric, surplus numeric)
language sql stable security invoker set search_path = '' as $$
  select y.id, y.label, y.start_date,
         d.donations::numeric(14,2), s.sponsorships::numeric(14,2), (d.donations + s.sponsorships)::numeric(14,2),
         x.expenses::numeric(14,2), (d.donations + s.sponsorships - x.expenses)::numeric(14,2)
  from public.puja_years y
  cross join lateral (select coalesce(sum(case le.direction when 'in' then le.amount else -le.amount end), 0) as donations
                      from public.ledger_entries le where le.year_id = y.id and le.source_type in ('donation_payment', 'donor_funded_in')
                       and not exists (select 1 from public.expense_payments ep where ep.id = le.source_id and ep.sponsor_id is not null)) d
  cross join lateral (select coalesce(sum(case le.direction when 'in' then le.amount else -le.amount end), 0) as sponsorships
                      from public.ledger_entries le where le.year_id = y.id
                       and (le.source_type = 'sponsorship_payment'
                            or (le.source_type = 'donor_funded_in' and exists (select 1 from public.expense_payments ep where ep.id = le.source_id and ep.sponsor_id is not null)))) s
  cross join lateral (select coalesce(sum(case le.direction when 'out' then le.amount else -le.amount end), 0) as expenses
                      from public.ledger_entries le where le.year_id = y.id and le.source_type in ('expense_payment', 'donor_funded_out')) x
  order by y.start_date;
$$;

-- ------------------------------------------------------------------ security
revoke all on public.v_event_summary, public.v_payables, public.v_restricted_funds from public, anon, authenticated;
grant select on public.v_event_summary, public.v_payables, public.v_restricted_funds to authenticated;
revoke all on function public.cash_flow(uuid), public.year_on_year() from public, anon;
grant execute on function public.cash_flow(uuid), public.year_on_year() to authenticated;
