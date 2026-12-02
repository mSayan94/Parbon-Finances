-- Release 2: duplicate-expense detection and missing-receipt alerts. Read-only helpers; they flag, never block.

-- Two live expenses that look like the same bill: same vendor and amount with the same invoice number,
-- or the same vendor, amount and bill date.
create view public.v_duplicate_expenses with (security_invoker = true) as
select a.organisation_id, a.id as expense_id, b.id as duplicate_of, a.doc_no, b.doc_no as duplicate_doc_no,
       case when a.invoice_no is not null and a.invoice_no = b.invoice_no then 'same invoice number' else 'same vendor, amount and date' end as reason
from public.expenses a
join public.expenses b on b.organisation_id = a.organisation_id and b.doc_no < a.doc_no and b.vendor_id = a.vendor_id
     and b.bill_amount = a.bill_amount and b.status not in ('cancelled', 'rejected')
     and ((a.invoice_no is not null and a.invoice_no = b.invoice_no) or b.bill_date = a.bill_date)
where a.vendor_id is not null and a.status not in ('cancelled', 'rejected');

-- Before submitting: would this look like a duplicate?
create function public.find_duplicate_expenses(p_vendor uuid, p_amount numeric, p_bill_date date, p_invoice text default null)
returns table (expense_id uuid, doc_no text, bill_date date, status text)
language sql stable security invoker set search_path = '' as $$
  select e.id, e.doc_no, e.bill_date, e.status from public.expenses e
  where p_vendor is not null and e.vendor_id = p_vendor and e.bill_amount = p_amount and e.status not in ('cancelled', 'rejected')
    and (e.bill_date = p_bill_date or (nullif(btrim(coalesce(p_invoice, '')), '') is not null and e.invoice_no = btrim(p_invoice)));
$$;

-- Money has gone out against an expense that has no bill on file and no stated reason.
create view public.v_missing_receipts with (security_invoker = true) as
select e.organisation_id, e.id as expense_id, e.doc_no, e.year_id, e.description, e.bill_amount,
       (select coalesce(sum(ep.amount), 0) from public.expense_payments ep where ep.expense_id = e.id and ep.status = 'posted')::numeric(14,2) as paid
from public.expenses e
where e.status in ('approved', 'paid') and exists (select 1 from public.expense_payments ep where ep.expense_id = e.id and ep.status = 'posted')
  and not exists (select 1 from public.attachments a where a.expense_id = e.id and a.superseded_by is null and a.removed_at is null)
  and not exists (select 1 from public.expense_payments ep where ep.expense_id = e.id and ep.status = 'posted' and nullif(btrim(coalesce(ep.no_bill_reason, '')), '') is not null);

revoke all on public.v_duplicate_expenses, public.v_missing_receipts from public, anon, authenticated;
grant select on public.v_duplicate_expenses, public.v_missing_receipts to authenticated;
revoke all on function public.find_duplicate_expenses(uuid, numeric, date, text) from public, anon;
grant execute on function public.find_duplicate_expenses(uuid, numeric, date, text) to authenticated;
