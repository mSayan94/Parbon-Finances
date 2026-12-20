import { ok, supabase } from '../supabase';
import { command, retryable } from './entries';
import { rows } from './home';

// One child category of v_budget_vs_actual. Commitments and remaining are Treasurer-only (null for others).
export type BudgetLine = {
  parent_category_id: string;
  child_category_id: string;
  parent_name: string;
  child_name: string;
  allocation_paise: number | null;
  actual_paise: number;
  open_commitments_paise: number | null;
  remaining_paise: number | null;
  overspend_paise: number | null;
  is_unbudgeted: boolean;
  is_over_budget: boolean;
};
// v_budget_parents (database/022): includes parents that have no child yet.
export type BudgetParent = { parent_category_id: string; parent_name: string; child_count: number };
export type BudgetHistoryRow = {
  id: string;
  event_id: string;
  action: string;
  entity_kind: string;
  entity_id: string;
  actor_user_id: string | null;
  actor_name: string | null;
  changed_at: string;
  reason: string | null;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
};

export const budgetData = {
  lines: (event_id: string) =>
    rows<BudgetLine>(
      'v_budget_vs_actual',
      'parent_category_id,child_category_id,parent_name,child_name,allocation_paise,actual_paise,open_commitments_paise,remaining_paise,overspend_paise,is_unbudgeted,is_over_budget',
      'parent_name,child_name,child_category_id',
      { event_id },
    ),
  parents: (event_id: string) =>
    rows<BudgetParent>(
      'v_budget_parents',
      'parent_category_id,parent_name,child_count',
      'created_at,parent_category_id',
      { event_id },
    ),
  // Budget audit rows from v_budget_history (database/022): old/new budget values and the actor name for Treasurer
  // and auditor, own actions only for a volunteer. The database decides visibility.
  async history() {
    return ok(
      await supabase
        .from('v_budget_history')
        .select(
          'id,event_id,action,entity_kind,entity_id,actor_user_id,actor_name,changed_at,reason,before_data,after_data',
        )
        .order('changed_at', { ascending: false })
        .limit(500),
    ) as BudgetHistoryRow[];
  },
};

// ---------------------------------------------------------------------------------------------
// Figures. integer paise throughout; Indian rupee formatting happens only where values are shown.
// ---------------------------------------------------------------------------------------------
export type Standing = 'within' | 'at_risk' | 'over' | 'unbudgeted' | 'blank' | 'zero';
const sum = (list: number[]) => list.reduce((n, v) => n + v, 0);
export const planned = (l: BudgetLine) => l.allocation_paise ?? 0;
export const commitments = (l: BudgetLine) => l.open_commitments_paise ?? 0;
/** Blank allocation has no remaining. The Treasurer's remaining also subtracts submitted claims. */
export function remaining(l: BudgetLine, treasurer: boolean): number | null {
  if (l.allocation_paise === null) return null;
  return l.allocation_paise - l.actual_paise - (treasurer ? commitments(l) : 0);
}
export function standing(l: BudgetLine, treasurer: boolean): Standing {
  if (l.allocation_paise === null) return l.actual_paise > 0 ? 'unbudgeted' : 'blank';
  if (l.actual_paise > l.allocation_paise) return 'over';
  if (treasurer && l.actual_paise + commitments(l) > l.allocation_paise) return 'at_risk';
  return l.allocation_paise === 0 ? 'zero' : 'within';
}
export const isException = (s: Standing) => s === 'over' || s === 'unbudgeted' || s === 'at_risk';

export function totalsOf(lines: BudgetLine[], treasurer: boolean) {
  const plan = sum(lines.map(planned));
  const actual = sum(lines.map((l) => l.actual_paise));
  const pending = treasurer ? sum(lines.map(commitments)) : 0;
  const stands = lines.map((l) => standing(l, treasurer));
  return {
    plan,
    actual,
    pending,
    remaining: plan - actual - pending,
    overspent: sum(
      lines
        .filter((l) => l.allocation_paise !== null)
        .map((l) => Math.max(0, l.actual_paise - (l.allocation_paise ?? 0))),
    ),
    overspentCount: stands.filter((s) => s === 'over').length,
    unbudgeted: sum(lines.filter((l) => l.allocation_paise === null).map((l) => l.actual_paise)),
    unbudgetedCount: stands.filter((s) => s === 'unbudgeted').length,
    atRiskCount: stands.filter((s) => s === 'at_risk').length,
    exceptionCount: stands.filter(isException).length,
    blank: lines.filter((l) => l.allocation_paise === null).length,
    children: lines.length,
    hasAllocation: lines.some((l) => l.allocation_paise !== null),
  };
}

/** Parses the inline amount field. '' is a blank allocation (null); undefined means invalid. Zero is valid. */
export function parseAllocation(raw: string): number | null | undefined {
  const text = raw.trim().replace(/^₹\s*/, '');
  if (text === '') return null;
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(text)) return undefined;
  const [whole = '0', part = ''] = text.split('.');
  const paise = Number((whole || '0') + part.padEnd(2, '0'));
  return Number.isSafeInteger(paise) && paise <= 99_999_999_999 ? paise : undefined;
}

// ---------------------------------------------------------------------------------------------
// Commands. Each is one controlled database command (budget write and audit commit together).
// ---------------------------------------------------------------------------------------------
export function budgetCommands() {
  const run = retryable();
  // A fresh key per user action; kept only to retry the same failed attempt without double-posting.
  const attempts = new Map<string, string>();
  const once = async <T>(signature: string, fn: (key: string) => Promise<T>) => {
    const key = attempts.get(signature) ?? crypto.randomUUID();
    attempts.set(signature, key);
    const result = await fn(key);
    attempts.delete(signature);
    return result;
  };
  return {
    setAllocation: (child: string, paise: number | null) =>
      once(`allocation:${child}:${paise}`, (key) =>
        command(
          'set_category_allocation',
          { p_child_category_id: child, p_planned_amount_paise: paise },
          key,
        ),
      ),
    addParent: (event: string, name: string) =>
      once(`parent:${event}:${name}`, (key) =>
        command('add_parent_category', { p_event_id: event, p_name: name.trim() }, key),
      ),
    addChild: (parent: string, name: string, paise: number | null) =>
      once(`child:${parent}:${name}:${paise}`, (key) =>
        command(
          'add_child_category',
          { p_parent_category_id: parent, p_name: name.trim(), p_planned_amount_paise: paise },
          key,
        ),
      ),
    renameParent: (id: string, name: string) =>
      once(`rp:${id}:${name}`, (key) =>
        command('rename_budget_parent', { p_parent_category_id: id, p_name: name.trim() }, key),
      ),
    renameChild: (id: string, name: string) =>
      once(`rc:${id}:${name}`, (key) =>
        command('rename_budget_child', { p_child_category_id: id, p_name: name.trim() }, key),
      ),
    finalise: (event: string) =>
      once(`fin:${event}`, (key) => command('finalise_budget', { p_event_id: event }, key)),
    unlock: (event: string, reason: string) =>
      once(`unlock:${event}:${reason}`, (key) =>
        command('unlock_budget', { p_event_id: event, p_reason: reason.trim() }, key),
      ),
    // One key per open copy form: a lost response retried creates no second event.
    copy: (source: string, year: number, name: string) =>
      run('copy_event', { p_source_event_id: source, p_year: year, p_name: name.trim() }),
  };
}
export type BudgetCommands = ReturnType<typeof budgetCommands>;
