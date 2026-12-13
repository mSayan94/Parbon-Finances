import { supabase, ok } from '../supabase';

export interface BudgetPos { category_id: string; category: string; approved_budget: number; actual: number; committed: number; available: number; utilisation: number | null }
export interface EventBudgetLine { group_id: string; group_name: string; group_sort: number; category_id: string; category: string; is_misc: boolean; is_active: boolean; sort_order: number; planned: number; finalised: boolean; paid: number | null; committed: number | null; pending: number | null; available: number | null }
export interface MoveRow { expense_id: string; doc_no: string; description: string; bill_amount: number; bill_date: string; old_category: string; has_event: boolean; suggested_category_id: string | null; suggested_group: string | null; suggested_category: string | null; score: number | null; confidence: 'high' | 'medium' | 'ambiguous' | 'none' }
export interface Allocation { id: string; fund_id: string; event_id: string; amount: number; revision: number; reason: string | null; created_at: string }
export interface FundUtil { fund_id: string; name: string; kind: string; [k: string]: unknown }
export interface CarryRow { account_id: string; account_name: string; previous_closing: number | null; carried: number | null; difference: number | null; ok: boolean; previous_year_id: string | null }

export const plan = {
  async eventSummary(yearId: string) { return ok(await supabase.from('v_event_summary').select('event_id,allocated,sponsorship_received,spent,committed').eq('year_id', yearId)) as unknown as { event_id: string; allocated: number; sponsorship_received: number; spent: number; committed: number }[]; },
  /** What each event's budget plans in total (the sum of its categories' planned amounts). */
  async eventPlanned(yearId: string) { const rows = ok(await supabase.from('v_event_budget').select('event_id,planned').eq('year_id', yearId)) as unknown as { event_id: string; planned: number }[]; const m = new Map<string, number>(); (rows ?? []).forEach((r) => m.set(r.event_id, (m.get(r.event_id) ?? 0) + Number(r.planned))); return Object.fromEntries(m) as Record<string, number>; },
  async budgetPosition(yearId: string) { return ok(await supabase.from('v_budget_position').select('*').eq('year_id', yearId).order('category')) as unknown as BudgetPos[]; },
  /** One event's budget: its groups (parents) and one row per child category or miscellaneous line, with the numbers from expenses. */
  async eventBudget(eventId: string) {
    const [groups, lines] = await Promise.all([
      supabase.from('expense_categories').select('id,name,sort_order,is_active,event_id,parent_id,is_misc').eq('event_id', eventId).order('sort_order'),
      supabase.from('v_event_budget').select('finalised,group_id,group_name,group_sort,category_id,category,is_misc,is_active,sort_order,planned,paid,committed,pending,available').eq('event_id', eventId).order('sort_order'),
    ]);
    return { groups: (ok(groups) as unknown as { id: string; name: string; sort_order: number; is_active: boolean; event_id: string | null; parent_id: string | null; is_misc: boolean }[]).filter((g) => g.event_id === eventId && !g.parent_id && !g.is_misc), lines: ok(lines) as unknown as EventBudgetLine[] };
  },
  async saveBudgetGroup(a: { eventId: string; name: string; groupId?: string | null; active?: boolean }) { return ok(await supabase.rpc('budget_save_group', { p_event_id: a.eventId, p_name: a.name, p_group_id: a.groupId ?? null, p_active: a.active ?? true })) as string; },
  async saveBudgetLine(a: { groupId: string; name: string; amount: number; lineId?: string | null; active?: boolean }) { return ok(await supabase.rpc('budget_save_line', { p_group_id: a.groupId, p_name: a.name, p_amount: a.amount, p_line_id: a.lineId ?? null, p_active: a.active ?? true })) as string; },
  async deleteBudgetLine(id: string) { ok(await supabase.rpc('budget_delete_line', { p_line_id: id })); },
  async deleteBudgetGroup(id: string) { ok(await supabase.rpc('budget_delete_group', { p_group_id: id })); },
  async finaliseBudget(eventId: string) { ok(await supabase.rpc('budget_finalise', { p_event_id: eventId })); },
  /** Old expenses still on a year-wide category, each with the best new category of its own event and how sure we are. */
  async reclassifyPreview(yearId: string, eventId: string) { return ok(await supabase.rpc('budget_reclassify_preview', { p_year_id: yearId, p_event_id: eventId })) as unknown as MoveRow[]; },
  async reclassifyApply(eventId: string, moves: { expense_id: string; category_id: string }[], reason: string) { return ok(await supabase.rpc('budget_reclassify_expenses', { p_event_id: eventId, p_moves: moves, p_reason: reason })) as number; },
  async saveBudgetMisc(eventId: string, amount: number) { return ok(await supabase.rpc('budget_save_misc', { p_event_id: eventId, p_amount: amount })) as string; },
  async saveEvent(row: { id?: string; year_id: string; name: string; description?: string | null; starts_on?: string | null; ends_on?: string | null; status?: string }) {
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
