-- A sponsor can pay a vendor directly, exactly as a donor can: the amount counts against what the sponsor promised.
-- The expense still has to be approved and have its bill; the payment is posted like any donor-funded one
-- (money in and out of the pass-through account, net zero) and is shown as sponsorship income in the books.
-- A sponsor with several sponsorships in a year has direct payments applied to the oldest first; any excess lands on the last.

alter table public.expense_payments add column sponsor_id uuid references public.sponsors (id);
alter table public.expense_payments add constraint expense_payments_one_supporter check (num_nonnulls(donor_id, sponsor_id) <= 1);
drop trigger expense_payments_same_org on public.expense_payments;
create trigger expense_payments_same_org before insert or update on public.expense_payments for each row execute function
  app.check_same_org('expense_id:expenses', 'year_id:puja_years', 'stage_id:payment_stages', 'mode_id:payment_modes', 'funded_by_id:funded_by_types', 'donor_id:donors', 'sponsor_id:sponsors', 'account_id:accounts');

create or replace function app.guard_expense_payment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.expense_id, new.year_id, new.stage_id, new.amount, new.mode_id, new.funded_by_id, new.donor_id, new.sponsor_id,
      new.account_id, new.paid_on, new.txn_ref, new.no_bill_reason, new.paid_by, new.created_at, new.source)
     is distinct from
     (old.expense_id, old.year_id, old.stage_id, old.amount, old.mode_id, old.funded_by_id, old.donor_id, old.sponsor_id,
      old.account_id, old.paid_on, old.txn_ref, old.no_bill_reason, old.paid_by, old.created_at, old.source)
  then
    raise exception 'a posted expense payment cannot be edited: void it and enter a new one' using errcode = '42501';
  end if;
  if not (old.status = 'posted' and new.status = 'void') and new is distinct from old then
    raise exception 'a voided expense payment cannot be changed' using errcode = '42501';
  end if;
  return new;
end $$;

drop function public.pay_expense(uuid, numeric, uuid, uuid, uuid, date, uuid, text, text);
create function public.pay_expense(
  p_expense_id uuid, p_amount numeric, p_mode_id uuid, p_stage_id uuid, p_funded_by_id uuid, p_paid_on date,
  p_donor_id uuid default null, p_txn_ref text default null, p_no_bill_reason text default null,
  p_sponsor_id uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); e public.expenses; m public.payment_modes; f public.funded_by_types;
  v_acct uuid; v_pass uuid; v_paid numeric; v_id uuid; v_no_bill text := nullif(btrim(coalesce(p_no_bill_reason, '')), '');
begin
  perform app.require_permission('expense.pay');
  perform app.audit_ctx('pay_expense', v_no_bill);
  select * into e from public.expenses where id = p_expense_id for update;
  if not found then raise exception 'expense not found'; end if;
  if e.status <> 'approved' then raise exception 'only an approved expense can be paid (it is %)', e.status; end if;
  perform app.check_amount(p_amount);
  perform app.check_date(p_paid_on, e.year_id);

  select coalesce(sum(amount), 0) into v_paid from public.expense_payments where expense_id = e.id and status = 'posted';
  if v_paid + p_amount > e.bill_amount then
    raise exception 'payments would be % but the bill is %', v_paid + p_amount, e.bill_amount using errcode = '22003';
  end if;

  select * into m from public.payment_modes where id = p_mode_id and is_active;
  if not found then raise exception 'unknown or inactive payment mode'; end if;
  select * into f from public.funded_by_types where id = p_funded_by_id and is_active;
  if not found then raise exception 'unknown or inactive "funded by" type'; end if;
  if p_stage_id is not null and not exists (select 1 from public.payment_stages where id = p_stage_id and is_active) then
    raise exception 'unknown or inactive payment stage';
  end if;
  if m.requires_txn_ref and nullif(btrim(coalesce(p_txn_ref, '')), '') is null then
    raise exception 'a transaction reference is required for %', m.name using errcode = '22004';
  end if;
  -- A bill must be on file unless the payer says there is none (and why).
  if v_no_bill is null and not (app.has_active_proof('expense', e.id) or exists (
        select 1 from public.expense_payments ep where ep.expense_id = e.id and app.has_active_proof('expense_payment', ep.id))) then
    raise exception 'attach the bill or receipt first, or give a reason there is none' using errcode = '22004';
  end if;

  if f.is_donor_funded then
    if num_nonnulls(p_donor_id, p_sponsor_id) <> 1 then
      raise exception 'a donor is required when a donor paid the vendor directly (or a sponsor, not both)' using errcode = '22004';
    end if;
    if p_donor_id is not null and not exists (select 1 from public.donors where id = p_donor_id) then raise exception 'unknown donor'; end if;
    if p_sponsor_id is not null and not exists (select 1 from public.sponsors where id = p_sponsor_id and is_active) then raise exception 'unknown or inactive sponsor'; end if;
    select id into v_pass from public.accounts where type = 'pass_through' and is_active order by sort_order, name limit 1;
    if v_pass is null then raise exception 'no active pass-through account is set up'; end if;
    v_acct := v_pass;
  else
    if p_donor_id is not null or p_sponsor_id is not null then raise exception 'a donor or sponsor may only be given for a payment made directly by one'; end if;
    select id into v_acct from public.accounts where id = m.default_account_id and is_active and type <> 'pass_through';
    if v_acct is null then raise exception 'payment mode % has no active account to pay from', m.name; end if;
  end if;

  insert into public.expense_payments (expense_id, year_id, stage_id, amount, mode_id, funded_by_id, donor_id, account_id,
                                       paid_on, txn_ref, no_bill_reason, paid_by, sponsor_id)
  values (e.id, e.year_id, p_stage_id, p_amount, p_mode_id, f.id, case when f.is_donor_funded then p_donor_id end, v_acct,
          p_paid_on, nullif(btrim(coalesce(p_txn_ref, '')), ''), v_no_bill, v_uid, case when f.is_donor_funded then p_sponsor_id end)
  returning id into v_id;

  if f.is_donor_funded then
    -- Money comes in from the donor and goes straight out: net zero, touches neither bank nor cash.
    perform app.post_ledger(e.year_id, v_acct, p_paid_on, 'in',  p_amount, 'donor_funded_in',  v_id, e.doc_no);
    perform app.post_ledger(e.year_id, v_acct, p_paid_on, 'out', p_amount, 'donor_funded_out', v_id, e.doc_no);
  else
    perform app.post_ledger(e.year_id, v_acct, p_paid_on, 'out', p_amount, 'expense_payment', v_id, e.doc_no);
  end if;

  if v_paid + p_amount = e.bill_amount then update public.expenses set status = 'paid' where id = e.id; end if;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create or replace function app.journal_from_ledger(e public.ledger_entries) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_asset uuid; v_counter uuid; v_cat uuid; v_event uuid; v_fund uuid; v_lines jsonb;
begin
  v_asset := app.ledger_acct_for_account(e.organisation_id, e.account_id);
  case e.source_type
    when 'opening', 'carry_forward' then v_counter := app.ledger_acct(e.organisation_id, 'opening_equity');
    when 'donation_payment' then v_counter := app.ledger_acct(e.organisation_id, 'donation_income');
    when 'donor_funded_in' then
      v_counter := app.ledger_acct(e.organisation_id,
        case when exists (select 1 from public.expense_payments ep where ep.id = e.source_id and ep.sponsor_id is not null)
             then 'sponsorship_income' else 'donation_income' end);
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

-- ------------------------------------------------------------------ sponsorship status now includes direct payments
drop view public.v_sponsorship_status;
create view public.v_sponsorship_status with (security_invoker = true) as
with direct as (
  select ep.organisation_id, ep.sponsor_id, ep.year_id, sum(ep.amount) as total
  from public.expense_payments ep where ep.status = 'posted' and ep.sponsor_id is not null
  group by 1, 2, 3
), ranked as (
  select s.*, coalesce(sum(s.committed_amount) over (partition by s.sponsor_id, s.year_id order by s.created_at, s.id
                                                       rows between unbounded preceding and 1 preceding), 0) as before_me,
         row_number() over (partition by s.sponsor_id, s.year_id order by s.created_at desc, s.id desc) as from_last
  from public.sponsorships s where s.status = 'active'
), applied as (
  select r.id as sponsorship_id,
         case when d.total is null then 0
              when r.from_last = 1 then greatest(d.total - r.before_me, 0)
              else least(r.committed_amount, greatest(d.total - r.before_me, 0)) end as via_direct
  from ranked r left join direct d on d.sponsor_id = r.sponsor_id and d.year_id = r.year_id
), cash as (
  select s.id as sponsorship_id,
         coalesce(sum(p.amount) filter (where p.status = 'verified'), 0) as paid_to_us
  from public.sponsorships s left join public.sponsorship_payments p on p.sponsorship_id = s.id group by s.id
)
select s.id as sponsorship_id, s.organisation_id, s.year_id, s.sponsor_id, s.event_id, s.committed_amount,
       (c.paid_to_us + coalesce(a.via_direct, 0))::numeric(14,2) as received,
       c.paid_to_us::numeric(14,2) as paid_to_us,
       coalesce(a.via_direct, 0)::numeric(14,2) as paid_to_vendors,
       greatest(s.committed_amount - c.paid_to_us - coalesce(a.via_direct, 0), 0)::numeric(14,2) as outstanding,
       case when s.status = 'cancelled' then 'cancelled'
            when c.paid_to_us + coalesce(a.via_direct, 0) = 0 then 'pending'
            when c.paid_to_us + coalesce(a.via_direct, 0) < s.committed_amount then 'partial'
            when c.paid_to_us + coalesce(a.via_direct, 0) = s.committed_amount then 'received'
            else 'overpaid' end as status
from public.sponsorships s
join cash c on c.sponsorship_id = s.id
left join applied a on a.sponsorship_id = s.id;

-- ------------------------------------------------------------------ security
revoke all on public.v_sponsorship_status from public, anon, authenticated;
grant select on public.v_sponsorship_status to authenticated;
revoke all on function public.pay_expense(uuid, numeric, uuid, uuid, uuid, date, uuid, text, text, uuid) from public, anon;
grant execute on function public.pay_expense(uuid, numeric, uuid, uuid, uuid, date, uuid, text, text, uuid) to authenticated;
