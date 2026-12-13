import { supabase, ok } from '../supabase';

export interface ExpenseRow { id: string; doc_no: string; year_id: string; category_id: string; vendor_id: string; description: string; bill_amount: number; invoice_no: string | null; bill_date: string; status: string; approvals_required: number; auto_approved: boolean; unbudgeted: boolean; requested_by: string; requested_at: string; decision_reason: string | null; expense_kind?: string; created_for?: string | null; d2v_paid_on?: string | null; paid_by_sponsor_id?: string | null }
export interface Payable { expense_id: string; paid: number; due: number }
export interface Classification { expense_id: string; is_planned: boolean; unplanned_reason: string | null; is_emergency: boolean; event_id: string | null; fund_id: string | null }
export interface ExpensePayment { id: string; amount: number; paid_on: string; mode_id: string; stage_id: string; funded_by_id: string; donor_id: string | null; sponsor_id: string | null; txn_ref: string | null; status: string; no_bill_reason: string | null; void_reason: string | null; account_id: string | null }
export interface Approval { id: string; approver_id: string; decision: string; comment: string | null; decided_at: string; step_no: number }
export interface Attachment { id: string; kind_id: string; storage_path: string; file_name: string; mime: string; expense_id: string | null; expense_payment_id: string | null; uploaded_at: string; removed_at: string | null }
export interface Flag { flag: string; record_id: string; doc_no: string | null; detail: string | null }
export interface PlanStep { step_no?: number; permission_code?: string; required_count?: number }

export interface DocRow {
  id: string; kind_id: string; storage_path: string; file_name: string; mime: string; size_bytes: number; uploaded_at: string; uploaded_by: string;
  expense_id: string | null; expense_payment_id: string | null; donation_payment_id: string | null; sponsorship_payment_id: string | null;
  expenses: { doc_no: string; description: string } | null; donation_payments: { doc_no: string; amount: number } | null;
  sponsorship_payments: { doc_no: string; amount: number } | null; expense_payments: { amount: number; expenses: { id: string; doc_no: string; description: string } | null } | null;
}

export const expenses = {
  /** Every live proof in this organisation with the record it belongs to. The database decides which ones you may see. */
  async documents() {
    return ok(await supabase.from('attachments')
      .select('id,kind_id,storage_path,file_name,mime,size_bytes,uploaded_at,uploaded_by,expense_id,expense_payment_id,donation_payment_id,sponsorship_payment_id,expenses(doc_no,description),donation_payments(doc_no,amount),sponsorship_payments(doc_no,amount),expense_payments(amount,expenses(id,doc_no,description))')
      .is('removed_at', null).order('uploaded_at', { ascending: false }).limit(500)) as unknown as DocRow[];
  },
  /** Proofs for a set of receipts, so a list can show an Open link per row. */
  async receiptProofs(donationIds: string[], sponsorPaymentIds: string[]) {
    const out: { id: string; storage_path: string; file_name: string; donation_payment_id: string | null; sponsorship_payment_id: string | null }[] = [];
    if (donationIds.length) out.push(...(ok(await supabase.from('attachments').select('id,storage_path,file_name,donation_payment_id,sponsorship_payment_id').in('donation_payment_id', donationIds).is('removed_at', null)) as typeof out));
    if (sponsorPaymentIds.length) out.push(...(ok(await supabase.from('attachments').select('id,storage_path,file_name,donation_payment_id,sponsorship_payment_id').in('sponsorship_payment_id', sponsorPaymentIds).is('removed_at', null)) as typeof out));
    return out;
  },
  async expenses(yearId: string) {
    return ok(await supabase.from('expenses').select('*').eq('year_id', yearId).order('requested_at', { ascending: false })) as unknown as ExpenseRow[];
  },
  async payables(yearId: string) { return ok(await supabase.from('v_payables').select('expense_id,paid,due').eq('year_id', yearId)) as unknown as Payable[]; },
  async classifications() { return ok(await supabase.from('expense_classification').select('expense_id,is_planned,unplanned_reason,is_emergency,event_id,fund_id')) as unknown as Classification[]; },
  async flags(yearId: string) { return ok(await supabase.from('v_flags').select('*').eq('year_id', yearId)) as unknown as Flag[]; },
  async expense(id: string) {
    const [e, pay, ap, att, cl, plan] = await Promise.all([
      supabase.from('expenses').select('*').eq('id', id).single(),
      supabase.from('expense_payments').select('*').eq('expense_id', id).order('paid_on'),
      supabase.from('expense_approvals').select('*').eq('expense_id', id).order('decided_at'),
      supabase.from('attachments').select('*').or(`expense_id.eq.${id}`).order('uploaded_at'),
      supabase.from('expense_classification').select('*').eq('expense_id', id).maybeSingle(),
      supabase.from('expense_approval_plans').select('steps,sequential').eq('expense_id', id).eq('is_current', true).maybeSingle(),
    ]);
    return { expense: ok(e) as unknown as ExpenseRow, payments: ok(pay) as unknown as ExpensePayment[], approvals: ok(ap) as unknown as Approval[],
      attachments: ok(att) as unknown as Attachment[], classification: ok(cl) as unknown as Classification | null,
      plan: ok(plan) as unknown as { steps: PlanStep[]; sequential: boolean } | null };
  },
  /** The bill and proof files kept on one expense, for the person deciding on it. */
  async expenseProofs(expenseId: string) {
    return ok(await supabase.from('attachments').select('id,storage_path,file_name,mime').eq('expense_id', expenseId).is('removed_at', null).order('uploaded_at')) as unknown as { id: string; storage_path: string; file_name: string; mime: string }[];
  },
  async paymentAttachments(paymentIds: string[]) {
    if (!paymentIds.length) return [] as Attachment[];
    return ok(await supabase.from('attachments').select('*').in('expense_payment_id', paymentIds)) as unknown as Attachment[];
  },
  async findDuplicates(vendor: string, amount: number, billDate: string, invoice?: string) {
    return ok(await supabase.rpc('find_duplicate_expenses', { p_vendor: vendor, p_amount: amount, p_bill_date: billDate, p_invoice: invoice || null })) as { expense_id: string; doc_no: string; bill_date: string; status: string }[];
  },
  async submitExpense(a: { yearId: string; categoryId: string; vendorId: string; description: string; amount: number; invoiceNo: string; billDate: string; notes?: string }) {
    return ok(await supabase.rpc('submit_expense', { p_year_id: a.yearId, p_category_id: a.categoryId, p_vendor_id: a.vendorId, p_description: a.description, p_bill_amount: a.amount,
      p_invoice_no: a.invoiceNo || null, p_bill_date: a.billDate, p_notes: a.notes || null })) as string;
  },
  async classify(a: { expenseId: string; planned: boolean; reason?: string; eventId?: string | null; fundId?: string | null; emergency?: boolean }) {
    ok(await supabase.rpc('classify_expense', { p_expense_id: a.expenseId, p_planned: a.planned, p_reason: a.reason || null, p_event_id: a.eventId || null, p_fund_id: a.fundId || null, p_emergency: !!a.emergency }));
  },
  async attachProof(a: { kindId: string; path: string; fileName: string; mime: string; size: number; sha: string; expenseId?: string; paymentId?: string }) {
    return ok(await supabase.rpc('attach_proof', { p_kind_id: a.kindId, p_storage_path: a.path, p_file_name: a.fileName, p_mime: a.mime, p_size_bytes: a.size, p_sha256: a.sha,
      p_expense_id: a.expenseId ?? null, p_expense_payment_id: a.paymentId ?? null })) as string;
  },
  async removeProof(id: string, reason: string) { ok(await supabase.rpc('remove_proof', { p_attachment_id: id, p_reason: reason })); },
  async approve(id: string, comment?: string) { ok(await supabase.rpc('approve_expense', { p_expense_id: id, p_comment: comment || null })); },
  async reject(id: string, reason: string) { ok(await supabase.rpc('reject_expense', { p_expense_id: id, p_reason: reason })); },
  async cancel(id: string, reason: string) { ok(await supabase.rpc('cancel_expense', { p_expense_id: id, p_reason: reason })); },
  async pay(a: { expenseId: string; amount: number; modeId: string; stageId: string; fundedById: string; paidOn: string; donorId?: string | null; sponsorId?: string | null; txnRef?: string; noBillReason?: string }) {
    return ok(await supabase.rpc('pay_expense', { p_expense_id: a.expenseId, p_amount: a.amount, p_mode_id: a.modeId, p_stage_id: a.stageId, p_funded_by_id: a.fundedById, p_paid_on: a.paidOn,
      p_donor_id: a.donorId || null, p_txn_ref: a.txnRef || null, p_no_bill_reason: a.noBillReason || null, p_sponsor_id: a.sponsorId || null })) as string;
  },
  async voidPayment(id: string, reason: string) { ok(await supabase.rpc('void_expense_payment', { p_payment_id: id, p_reason: reason })); },
};
