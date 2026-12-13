-- 1. A controlled summary for the expense form: for a category, its approved budget, what has been paid and what is still waiting.
--    Totals only. No names, no claims, no proof, so a volunteer sees nothing they could not already see.
create or replace function public.category_budget_summary(p_year_id uuid, p_category_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := app.active_org();
  v_budget numeric;
  v_paid numeric := 0;
  v_pending numeric := 0;
begin
  if not (app.has_permission('expense.submit') or app.has_permission('expense.approve')) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select bl.budget_amount into v_budget from public.budget_lines bl
   where bl.organisation_id = v_org and bl.year_id = p_year_id and bl.category_id = p_category_id and bl.is_current and bl.approved_by is not null;
  select coalesce(sum(p.amount), 0) into v_paid
    from public.expense_payments p join public.expenses e on e.id = p.expense_id
   where e.organisation_id = v_org and e.year_id = p_year_id and e.category_id = p_category_id and p.status = 'posted';
  -- own-money claims not yet settled
  select coalesce(sum(c.amount), 0) into v_pending
    from public.expense_reimbursements c join public.expenses e on e.id = c.expense_id
   where e.organisation_id = v_org and e.year_id = p_year_id and e.category_id = p_category_id and c.status in ('pending_approval', 'pending_disbursement');
  -- other bills (committee funds waiting for verification, sponsor-paid waiting for approval, approved but unpaid)
  select v_pending + coalesce(sum(greatest(e.bill_amount - coalesce((select sum(p.amount) from public.expense_payments p where p.expense_id = e.id and p.status = 'posted'), 0), 0)), 0) into v_pending
    from public.expenses e
   where e.organisation_id = v_org and e.year_id = p_year_id and e.category_id = p_category_id and e.expense_kind <> 'reimbursement'
     and e.status in ('submitted', 'pending_verification', 'approved', 'pending_disbursement');
  return jsonb_build_object('budget', v_budget, 'paid', v_paid, 'pending', v_pending);
end $$;
revoke all on function public.category_budget_summary(uuid, uuid) from public, anon;
grant execute on function public.category_budget_summary(uuid, uuid) to authenticated;

-- 2. "Approve and settle" is the only step. A claim the rules already approved (small amount) is settled the same way, without a second approval.
create or replace function public.approve_reimbursement_and_pay(p_claim_id uuid, p_mode_id uuid, p_comment text default null, p_txn_ref text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  perform app.require_permission('expense.approve');
  perform app.require_permission('expense.pay');
  select status into v_status from public.expense_reimbursements where id = p_claim_id and organisation_id = app.active_org() for update;
  if v_status is null then raise exception 'reimbursement request not found'; end if;
  if v_status = 'pending_approval' then perform public.approve_reimbursement(p_claim_id, p_comment); end if;
  return public.mark_reimbursement_paid(p_claim_id, p_mode_id, p_txn_ref);
end $$;
