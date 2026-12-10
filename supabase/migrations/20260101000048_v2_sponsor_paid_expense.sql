-- A sponsor who pays a vendor directly is recorded on the expense itself, with no waiting for approval (treasurer's decision).
-- One call (record_sponsor_paid_expense) writes: the sponsor's promise for the event (or uses the open one), the bill as an approved and paid
-- expense with its bill on file, and the sponsor-funded payment. As with any sponsor-funded payment (migration 032) the money comes in from the
-- sponsor and goes straight out on the pass-through account: sponsorship income and spending are both on the books and bank and cash do not move.

-- A payment mode that means "not applicable": a sponsor paying a vendor directly has no payment mode of ours. It is never offered in a list.
alter table public.payment_modes add column is_not_applicable boolean not null default false;
create unique index payment_modes_one_na_uq on public.payment_modes (organisation_id) where is_not_applicable;
create function app.na_payment_mode(p_org uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from public.payment_modes where organisation_id = p_org and is_not_applicable;
  if v_id is null then
    insert into public.payment_modes (organisation_id, name, is_active, is_not_applicable, sort_order) values (p_org, 'N/A', false, true, 9999) returning id into v_id;
  end if;
  return v_id;
end $$;

-- How the vendor was paid, on an ordinary bill or reimbursement. The person who entered it (or the Treasurer) may set or change it until it is settled.
create function public.set_expense_payment_mode(p_expense_id uuid, p_mode_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.expenses;
begin
  perform app.require_permission('expense.submit');
  select * into e from public.expenses where id = p_expense_id and organisation_id = app.active_org();
  if not found then raise exception 'expense not found'; end if;
  if e.requested_by is distinct from auth.uid() and not app.has_permission('expense.pay') then raise exception 'permission denied: only the person who entered the bill or the Treasurer' using errcode = '42501'; end if;
  if e.status in ('rejected', 'cancelled', 'paid') then raise exception 'a % expense cannot be changed', e.status; end if;
  if not exists (select 1 from public.payment_modes where id = p_mode_id and is_active and not is_not_applicable and organisation_id = e.organisation_id) then raise exception 'unknown or inactive payment mode'; end if;
  perform app.audit_ctx('set_expense_payment_mode', null);
  update public.expenses set d2v_payment_mode_id = p_mode_id where id = e.id;
  perform app.audit_ctx(null, null);
end $$;
revoke all on function public.set_expense_payment_mode(uuid, uuid) from public, anon;
grant execute on function public.set_expense_payment_mode(uuid, uuid) to authenticated;

alter table public.expense_payments add column sponsorship_id uuid references public.sponsorships (id);

-- Payments tied to a promise count against that promise; older sponsor payments without one still apply oldest first (as before).
drop view public.v_sponsorship_status;
create view public.v_sponsorship_status with (security_invoker = true) as
with direct as (
  select ep.organisation_id, ep.sponsor_id, ep.year_id, sum(ep.amount) as total
  from public.expense_payments ep where ep.status = 'posted' and ep.sponsor_id is not null and ep.sponsorship_id is null
  group by 1, 2, 3
), exact_pay as (
  select ep.sponsorship_id, sum(ep.amount) as total from public.expense_payments ep
  where ep.status = 'posted' and ep.sponsorship_id is not null group by 1
), svp as (
  select v.sponsorship_id, sum(v.amount) as total from public.sponsor_vendor_payments v where v.status = 'confirmed' group by 1
), ranked as (
  select s.*, coalesce(sum(s.committed_amount) over (partition by s.sponsor_id, s.year_id order by s.created_at, s.id
                                                       rows between unbounded preceding and 1 preceding), 0) as before_me,
         row_number() over (partition by s.sponsor_id, s.year_id order by s.created_at desc, s.id desc) as from_last
  from public.sponsorships s where s.status = 'active'
), applied as (
  select r.id as sponsorship_id,
         (case when d.total is null then 0
               when r.from_last = 1 then greatest(d.total - r.before_me, 0)
               else least(r.committed_amount, greatest(d.total - r.before_me, 0)) end) + coalesce(sv.total, 0) + coalesce(ex.total, 0) as via_direct
  from ranked r left join direct d on d.sponsor_id = r.sponsor_id and d.year_id = r.year_id
  left join svp sv on sv.sponsorship_id = r.id
  left join exact_pay ex on ex.sponsorship_id = r.id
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
revoke all on public.v_sponsorship_status from public, anon, authenticated;
grant select on public.v_sponsorship_status to authenticated;

create function public.record_sponsor_paid_expense(
  p_year_id uuid, p_sponsor_id uuid, p_event_id uuid, p_category_id uuid, p_vendor_id uuid, p_description text, p_amount numeric,
  p_paid_on date, p_invoice_no text default null, p_bill_date date default null, p_txn_ref text default null,
  p_is_unplanned boolean default false, p_unplanned_reason text default null, p_bill_proof jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_org uuid := app.active_org();
  v_has_bill boolean := (p_bill_proof is not null and jsonb_typeof(p_bill_proof) = 'object' and nullif(p_bill_proof ->> 'storage_path', '') is not null);
  v_sp uuid; v_new boolean := false; v_no text; v_exp uuid; v_pay uuid; v_fb uuid; v_mode uuid; v_pass uuid; v_over boolean := false;
begin
  perform app.require_permission('sponsorship.record');
  perform app.require_permission('expense.submit');
  if p_event_id is null then raise exception 'a sponsorship must be against an event' using errcode = '22004'; end if;
  if p_year_id is null or p_category_id is null or p_vendor_id is null then raise exception 'year, category and vendor are required' using errcode = '22004'; end if;
  if nullif(btrim(coalesce(p_description, '')), '') is null then raise exception 'a description is required' using errcode = '22004'; end if;
  perform app.check_amount(p_amount);
  perform app.check_date(coalesce(p_bill_date, p_paid_on), p_year_id);
  perform app.check_date(p_paid_on, p_year_id);
  if not v_has_bill then raise exception 'attach the bill first' using errcode = '22004'; end if;
  if p_is_unplanned and nullif(btrim(coalesce(p_unplanned_reason, '')), '') is null then raise exception 'a reason is required for an unplanned expense' using errcode = '22004'; end if;
  if not exists (select 1 from public.sponsors where id = p_sponsor_id and is_active) then raise exception 'unknown or inactive sponsor'; end if;
  select id into v_fb from public.funded_by_types where organisation_id = v_org and is_donor_funded and is_active order by sort_order limit 1;
  if v_fb is null then raise exception 'no active "funded by" type for a donor or sponsor is set up'; end if;
  v_mode := app.na_payment_mode(v_org);
  select id into v_pass from public.accounts where organisation_id = v_org and type = 'pass_through' and is_active order by sort_order, name limit 1;
  if v_pass is null then raise exception 'no active pass-through account is set up'; end if;

  select st.sponsorship_id into v_sp from public.v_sponsorship_status st
   join public.sponsorships s on s.id = st.sponsorship_id
   where st.year_id = p_year_id and st.sponsor_id = p_sponsor_id and st.event_id = p_event_id and s.status = 'active' and st.outstanding > 0
   order by s.created_at, s.id limit 1;
  if v_sp is null then v_sp := public.create_sponsorship(p_year_id, p_sponsor_id, p_amount, null, p_event_id, null); v_new := true; end if;

  v_no := app.next_doc_no('expense', p_year_id);
  perform app.audit_ctx('record_sponsor_paid_expense', null);
  insert into public.expenses (doc_no, year_id, category_id, vendor_id, description, bill_amount, invoice_no, bill_date,
    status, approvals_required, auto_approved, unbudgeted, requested_by, created_for, event_id, is_unplanned, unplanned_reason, is_unallocated, is_over_budget)
  values (v_no, p_year_id, p_category_id, p_vendor_id, btrim(p_description), p_amount, nullif(btrim(coalesce(p_invoice_no, '')), ''), coalesce(p_bill_date, p_paid_on),
    'paid', 0, true, true, v_uid, v_uid, p_event_id, coalesce(p_is_unplanned, false), nullif(btrim(coalesce(p_unplanned_reason, '')), ''), true, v_over)
  returning id into v_exp;
  insert into public.expense_classification (expense_id, is_planned, unplanned_reason, is_emergency, event_id)
  values (v_exp, not coalesce(p_is_unplanned, false), nullif(btrim(coalesce(p_unplanned_reason, '')), ''), false, p_event_id) on conflict (expense_id) do nothing;
  perform public.attach_proof((p_bill_proof ->> 'kind_id')::uuid, p_bill_proof ->> 'storage_path', p_bill_proof ->> 'file_name', p_bill_proof ->> 'mime',
    (p_bill_proof ->> 'size_bytes')::int, p_bill_proof ->> 'sha256', null, v_exp, null, null, null, null);
  insert into public.expense_payments (expense_id, year_id, amount, mode_id, funded_by_id, sponsor_id, sponsorship_id, account_id, paid_on, txn_ref, paid_by, status)
  values (v_exp, p_year_id, p_amount, v_mode, v_fb, p_sponsor_id, v_sp, v_pass, p_paid_on, nullif(btrim(coalesce(p_txn_ref, '')), ''), v_uid, 'posted')
  returning id into v_pay;
  perform app.post_ledger(p_year_id, v_pass, p_paid_on, 'in',  p_amount, 'donor_funded_in',  v_pay, v_no);
  perform app.post_ledger(p_year_id, v_pass, p_paid_on, 'out', p_amount, 'donor_funded_out', v_pay, v_no);
  perform app.audit_ctx(null, null);
  return jsonb_build_object('expense_id', v_exp, 'sponsorship_id', v_sp, 'payment_id', v_pay, 'new_promise', v_new);
end $$;
revoke all on function public.record_sponsor_paid_expense(uuid, uuid, uuid, uuid, uuid, text, numeric, date, text, date, text, boolean, text, jsonb) from public, anon;
grant execute on function public.record_sponsor_paid_expense(uuid, uuid, uuid, uuid, uuid, text, numeric, date, text, date, text, boolean, text, jsonb) to authenticated;
