import { supabase, ok } from '../supabase';

export interface BudgetPos { category_id: string; category: string; approved_budget: number; actual: number; committed: number; available: number; utilisation: number | null }
export interface BudgetLine { id: string; category_id: string; budget_amount: number; market_quotation: number | null; notes: string | null; version: number; approved_by: string | null; approved_at: string | null }
export interface Allocation { id: string; fund_id: string; event_id: string; amount: number; revision: number; reason: string | null; created_at: string }
export interface FundUtil { fund_id: string; name: string; kind: string; [k: string]: unknown }
export interface CarryRow { account_id: string; account_name: string; previous_closing: number | null; carried: number | null; difference: number | null; ok: boolean; previous_year_id: string | null }

export const plan = {
  async eventSummary(yearId: string) { return ok(await supabase.from('v_event_summary').select('event_id,allocated,sponsorship_received,spent,committed').eq('year_id', yearId)) as unknown as { event_id: string; allocated: number; sponsorship_received: number; spent: number; committed: number }[]; },
  async budgetPosition(yearId: string) { return ok(await supabase.from('v_budget_position').select('*').eq('year_id', yearId).order('category')) as unknown as BudgetPos[]; },
  async budgetLines(yearId: string) { return ok(await supabase.from('budget_lines').select('id,category_id,budget_amount,market_quotation,notes,version,approved_by,approved_at').eq('year_id', yearId).eq('is_current', true)) as unknown as BudgetLine[]; },
  async setBudgetLine(a: { yearId: string; categoryId: string; amount: number; quotation?: number | null; notes?: string }) {
    return ok(await supabase.rpc('set_budget_line', { p_year_id: a.yearId, p_category_id: a.categoryId, p_amount: a.amount, p_quotation: a.quotation ?? null, p_notes: a.notes || null })) as string;
  },
  async approveBudgetLine(id: string) { ok(await supabase.rpc('approve_budget_line', { p_line_id: id })); },
  async saveEvent(row: { id?: string; year_id: string; name: string; event_type_id?: string | null; description?: string | null; starts_on?: string | null; ends_on?: string | null; status?: string }) {
    const { id, ...rest } = row;
    ok(await (id ? supabase.from('events').update(rest).eq('id', id) : supabase.from('events').insert(rest)));
  },
  async allocations() { return ok(await supabase.from('fund_allocations').select('id,fund_id,event_id,amount,revision,reason,created_at').eq('is_current', true)) as unknown as Allocation[]; },
  async allocationHistory(fundId: string, eventId: string) {
    return ok(await supabase.from('fund_allocations').select('id,fund_id,event_id,amount,revision,reason,created_at').eq('fund_id', fundId).eq('event_id', eventId).order('revision')) as unknown as Allocation[];
  },
  async createFund(name: string, kind: string, eventId?: string | null) { return ok(await supabase.rpc('create_fund', { p_name: name, p_kind: kind, p_event_id: eventId || null })) as string; },
  async allocateFund(fundId: string, eventId: string, amount: number, reason?: string) {
    return ok(await supabase.rpc('allocate_fund', { p_fund_id: fundId, p_event_id: eventId, p_amount: amount, p_reason: reason || null })) as string;
  },
  async fundSummary(yearId: string) { return ok(await supabase.from('v_fund_summary').select('*').eq('year_id', yearId).maybeSingle()); },
  async carryForward(yearId: string) { return ok(await supabase.from('v_carry_forward').select('*').eq('year_id', yearId)) as unknown as CarryRow[]; },
  async carryForwardSync(yearId: string) { return ok(await supabase.rpc('carry_forward_sync', { p_year_id: yearId })) as number; },
  async openYear(a: { label: string; start: string; end: string; copyFrom?: string | null }) {
    return ok(await supabase.rpc('open_new_year', { p_label: a.label, p_start: a.start, p_end: a.end, p_copy_from: a.copyFrom || null })) as string;
  },
  async setOpening(a: { yearId: string; accountId: string; amount: number; date?: string; memo?: string }) {
    return ok(await supabase.rpc('set_opening_balance', { p_year_id: a.yearId, p_account_id: a.accountId, p_amount: a.amount, p_date: a.date || null, p_memo: a.memo || null })) as string;
  },
  async closeYear(id: string, note?: string) { ok(await supabase.rpc('close_year', { p_year_id: id, p_note: note || null })); },
  async reopenYear(id: string, reason: string) { ok(await supabase.rpc('reopen_year', { p_year_id: id, p_reason: reason })); },
};
