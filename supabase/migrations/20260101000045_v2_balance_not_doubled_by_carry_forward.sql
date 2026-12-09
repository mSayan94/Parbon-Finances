-- Bug: opening a new Puja year posts the previous year's closing balance into the new year as 'opening'
-- entries. The all-time balance view summed every entry, so those carried amounts counted twice
-- (e.g. Bank 85,585 + Cash 21,100 showed as 171,170 + 42,200 after opening 2027).
-- A carried-forward opening only restates money already in the ledger, so it counts only for the
-- first year. The data is correct and unchanged; only the sum is fixed. Per-year views are untouched.
create or replace view public.v_account_balances with (security_invoker = true) as
select a.id as account_id, a.name, a.type, a.sort_order, a.is_active,
       coalesce(sum(case le.direction when 'in' then le.amount else -le.amount end), 0)::numeric(14,2) as balance
from public.accounts a
left join public.ledger_entries le on le.account_id = a.id
  and not (le.source_type in ('opening', 'carry_forward') and app.previous_year(le.year_id) is not null)
group by a.id;
