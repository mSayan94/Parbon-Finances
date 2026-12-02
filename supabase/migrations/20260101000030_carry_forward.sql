-- Carry-forward: a new year opens with the previous year's closing balance in every real account, automatically.
-- If the previous year later changes (a reopened year, a late entry), v_carry_forward shows the gap and
-- carry_forward_sync() posts the difference as new entries; nothing already posted is touched.
-- Fund positions are derived, not stored, so a fund's unspent balance carries from year to year by definition.

alter table public.ledger_entries drop constraint ledger_entries_source_type_check;
alter table public.ledger_entries add constraint ledger_entries_source_type_check check (source_type in
  ('opening', 'donation_payment', 'expense_payment', 'donor_funded_in', 'donor_funded_out',
   'sponsorship_payment', 'transfer', 'advance_issued', 'advance_settled', 'carry_forward'));

create or replace function app.journal_from_ledger(e public.ledger_entries) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_asset uuid; v_counter uuid; v_cat uuid; v_event uuid; v_fund uuid; v_lines jsonb;
begin
  v_asset := app.ledger_acct_for_account(e.organisation_id, e.account_id);
  case e.source_type
    when 'opening', 'carry_forward' then v_counter := app.ledger_acct(e.organisation_id, 'opening_equity');
    when 'donation_payment' then v_counter := app.ledger_acct(e.organisation_id, 'donation_income');
    when 'donor_funded_in' then v_counter := app.ledger_acct(e.organisation_id, 'donation_income');
    when 'sponsorship_payment' then v_counter := app.ledger_acct(e.organisation_id, 'sponsorship_income');
    when 'transfer' then v_counter := app.ledger_acct(e.organisation_id, 'transfer_clearing');
    when 'advance_issued' then v_counter := app.ledger_acct(e.organisation_id, 'advances_receivable');
    when 'advance_settled' then v_counter := app.ledger_acct(e.organisation_id, 'advances_receivable');
    when 'expense_payment', 'donor_funded_out' then
      select x.category_id, c.event_id, c.fund_id into v_cat, v_event, v_fund
        from public.expense_payments ep join public.expenses x on x.id = ep.expense_id
        left join public.expense_classification c on c.expense_id = x.id where ep.id = e.source_id;
      v_counter := app.ledger_acct_for_category(e.organisation_id, v_cat);
    else raise exception 'no journal mapping for source type %', e.source_type;
  end case;
  if e.direction = 'in' then
    v_lines := jsonb_build_array(
      jsonb_build_object('account', v_asset, 'debit', e.amount),
      jsonb_build_object('account', v_counter, 'credit', e.amount, 'category_id', v_cat, 'event_id', v_event, 'fund_id', v_fund));
  else
    v_lines := jsonb_build_array(
      jsonb_build_object('account', v_counter, 'debit', e.amount, 'category_id', v_cat, 'event_id', v_event, 'fund_id', v_fund),
      jsonb_build_object('account', v_asset, 'credit', e.amount));
  end if;
  return app.post_journal(e.organisation_id, e.entry_date, e.year_id, e.memo, e.source_type, e.source_id, e.id,
                          (select j.id from public.journal_entries j where j.ledger_entry_id = e.reverses_entry_id),
                          'ledger:' || e.id::text, v_lines);
end $$;


-- ------------------------------------------------------------------ which year came before
create function app.previous_year(p_year_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.puja_years y join public.puja_years p on p.organisation_id = y.organisation_id and p.start_date < y.start_date
  where y.id = p_year_id order by p.start_date desc limit 1;
$$;

-- ------------------------------------------------------------------ opening a year now always carries the balance forward
-- Budgets are copied only when a year to copy from is named; balances come from that year, or else the latest earlier one.
create or replace function public.open_new_year(p_label text, p_start date, p_end date, p_copy_from uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid; a public.accounts; v_bal numeric; v_prev uuid; v_org uuid := app.active_org();
begin
  perform app.require_permission('year.manage');
  perform app.audit_ctx('open_new_year', null);
  if nullif(btrim(coalesce(p_label, '')), '') is null then raise exception 'a label is required' using errcode = '22004'; end if;
  if p_copy_from is not null and not exists (select 1 from public.puja_years where id = p_copy_from and organisation_id = v_org) then
    raise exception 'unknown year to copy from';
  end if;
  insert into public.puja_years (label, start_date, end_date) values (btrim(p_label), p_start, p_end) returning id into v_id;
  v_prev := coalesce(p_copy_from, app.previous_year(v_id));
  if p_copy_from is not null then
    insert into public.budget_lines (year_id, category_id, budget_amount, notes, version, created_by, approved_by, approved_at)
    select v_id, bl.category_id, bl.budget_amount, bl.notes, 1, v_uid,
           case when not app.setting_bool('budget.requires_approval', false) then v_uid end,
           case when not app.setting_bool('budget.requires_approval', false) then now() end
    from public.budget_lines bl where bl.year_id = p_copy_from and bl.is_current;
  end if;
  if v_prev is not null then
    for a in select * from public.accounts where is_active and type <> 'pass_through' and organisation_id = v_org loop
      select coalesce(sum(case direction when 'in' then amount else -amount end), 0) into v_bal
      from public.ledger_entries where year_id = v_prev and account_id = a.id;
      if v_bal > 0 then
        perform app.post_ledger(v_id, a.id, p_start, 'in', v_bal, 'opening', null, 'carried forward');
      elsif v_bal < 0 then
        perform app.post_ledger(v_id, a.id, p_start, 'out', -v_bal, 'opening', null, 'carried forward (overdrawn)');
      end if;
    end loop;
  end if;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- ------------------------------------------------------------------ is the opening what the previous year closed with?
create view public.v_carry_forward with (security_invoker = true) as
select y.organisation_id, y.id as year_id, y.label as year_label, a.id as account_id, a.name as account_name,
       app.previous_year(y.id) as previous_year_id,
       pc.closing as previous_closing,
       oc.opening as carried,
       (pc.closing - oc.opening)::numeric(14,2) as difference,
       (pc.closing = oc.opening) as ok
from public.puja_years y
join public.accounts a on a.organisation_id = y.organisation_id and a.type <> 'pass_through'
cross join lateral (select coalesce(sum(case l.direction when 'in' then l.amount else -l.amount end), 0)::numeric(14,2) as closing
                    from public.ledger_entries l where l.year_id = app.previous_year(y.id) and l.account_id = a.id) pc
cross join lateral (select coalesce(sum(case l.direction when 'in' then l.amount else -l.amount end), 0)::numeric(14,2) as opening
                    from public.ledger_entries l where l.year_id = y.id and l.account_id = a.id
                      and l.source_type in ('opening', 'carry_forward')) oc
where app.previous_year(y.id) is not null and (a.is_active or pc.closing <> 0 or oc.opening <> 0);

create function public.carry_forward_sync(p_year_id uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare y public.puja_years; r record; n int := 0;
begin
  perform app.require_permission('year.manage');
  perform app.audit_ctx('carry_forward_sync', null);
  select * into y from public.puja_years where id = p_year_id and organisation_id = app.active_org() for update;
  if not found then raise exception 'unknown year'; end if;
  if y.status <> 'open' then raise exception 'the year is closed' using errcode = '55000'; end if;
  for r in select account_id, difference from public.v_carry_forward where year_id = y.id and not ok loop
    perform app.post_ledger(y.id, r.account_id, y.start_date, case when r.difference > 0 then 'in' else 'out' end, abs(r.difference),
                            'carry_forward', null, 'adjustment: previous year changed after carry-forward');
    n := n + 1;
  end loop;
  perform app.audit_ctx(null, null);
  return n;
end $$;

-- ------------------------------------------------------------------ funds, year by year
-- opening = everything received into the fund less everything spent from it in earlier years.
create view public.v_fund_year_position with (security_invoker = true) as
with moves as (
  select pf.fund_id, dp.year_id, dp.amount as received, 0::numeric as spent
    from public.payment_funds pf join public.donation_payments dp on pf.source_type = 'donation_payment' and dp.id = pf.source_id and dp.status = 'verified'
  union all
  select pf.fund_id, sp.year_id, sp.amount, 0
    from public.payment_funds pf join public.sponsorship_payments sp on pf.source_type = 'sponsorship_payment' and sp.id = pf.source_id and sp.status = 'verified'
  union all
  select c.fund_id, ep.year_id, 0, ep.amount
    from public.expense_classification c join public.expense_payments ep on ep.expense_id = c.expense_id and ep.status = 'posted'
   where c.fund_id is not null
)
select f.organisation_id, f.id as fund_id, f.name as fund_name, f.kind, y.id as year_id, y.label as year_label,
       coalesce((select sum(m.received - m.spent) from moves m join public.puja_years py on py.id = m.year_id
                  where m.fund_id = f.id and py.start_date < y.start_date), 0)::numeric(14,2) as opening,
       coalesce((select sum(m.received) from moves m where m.fund_id = f.id and m.year_id = y.id), 0)::numeric(14,2) as received,
       coalesce((select sum(m.spent) from moves m where m.fund_id = f.id and m.year_id = y.id), 0)::numeric(14,2) as spent,
       coalesce((select sum(m.received - m.spent) from moves m join public.puja_years py on py.id = m.year_id
                  where m.fund_id = f.id and py.start_date <= y.start_date), 0)::numeric(14,2) as closing
from public.funds f join public.puja_years y on y.organisation_id = f.organisation_id;

-- ------------------------------------------------------------------ security
revoke all on public.v_carry_forward, public.v_fund_year_position from public, anon, authenticated;
grant select on public.v_carry_forward, public.v_fund_year_position to authenticated;
revoke all on function public.carry_forward_sync(uuid), app.previous_year(uuid) from public, anon;
grant execute on function public.carry_forward_sync(uuid) to authenticated;
