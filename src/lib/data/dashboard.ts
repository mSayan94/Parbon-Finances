import { supabase, ok } from '../supabase';

export interface MissingReceipt { expense_id: string; doc_no: string; description: string; bill_amount: number; paid: number }
export interface ExpensePay { id: string; expense_id: string; amount: number; paid_on: string; status: string; mode_id: string; created_at: string }

/** Read-only queries behind the Home dashboard. */
export const dashboard = {
  async missingReceipts(yearId: string) { return ok(await supabase.from('v_missing_receipts').select('expense_id,doc_no,description,bill_amount,paid').eq('year_id', yearId)) as unknown as MissingReceipt[]; },
  async recentExpensePayments(yearId: string) {
    return ok(await supabase.from('expense_payments').select('id,expense_id,amount,paid_on,status,mode_id,created_at').eq('year_id', yearId).order('paid_on', { ascending: false }).limit(15)) as unknown as ExpensePay[];
  },
};
