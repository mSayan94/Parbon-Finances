import {
  type BudgetHistoryRow,
  type BudgetLine,
  type BudgetParent,
  isException,
  remaining,
  type Standing,
  standing,
} from '@/lib/data/budget';
import { money } from '@/lib/finance';

export const standingLabel: Record<Standing, string> = {
  within: 'Within budget',
  at_risk: 'At risk',
  over: 'Over budget',
  unbudgeted: 'Unbudgeted expense',
  blank: 'No allocation',
  zero: 'Zero allocation',
};
export const standingTone = (s: Standing) =>
  s === 'over' || s === 'unbudgeted' ? 'red' : s === 'at_risk' ? 'amber' : s === 'within' ? 'green' : '';

export type Filter = 'all' | 'allocated' | 'blank' | 'zero' | 'over' | 'unbudgeted' | 'risk' | 'exceptions';
export type Group = { id: string; name: string; children: BudgetLine[] };

/** Parents come from v_budget_parents so a parent without children still appears. */
export function groupLines(parents: BudgetParent[], lines: BudgetLine[]): Group[] {
  return parents.map((p) => ({
    id: p.parent_category_id,
    name: p.parent_name,
    children: lines.filter((l) => l.parent_category_id === p.parent_category_id),
  }));
}

export function matchesFilter(l: BudgetLine, filter: Filter, treasurer: boolean) {
  const s = standing(l, treasurer);
  switch (filter) {
    case 'allocated':
      return (l.allocation_paise ?? 0) > 0;
    case 'blank':
      return l.allocation_paise === null;
    case 'zero':
      return l.allocation_paise === 0;
    case 'over':
      return s === 'over';
    case 'unbudgeted':
      return s === 'unbudgeted';
    case 'risk':
      return s === 'at_risk';
    case 'exceptions':
      return isException(s);
    default:
      return true;
  }
}

export function filterGroups(
  groups: Group[],
  { q, parent, filter, treasurer }: { q: string; parent: string; filter: Filter; treasurer: boolean },
) {
  const needle = q.trim().toLowerCase();
  const filtering = needle !== '' || filter !== 'all';
  return (
    groups
      .filter((g) => parent === 'all' || g.id === parent)
      .map((g) => ({
        ...g,
        children: g.children.filter(
          (c) =>
            matchesFilter(c, filter, treasurer) &&
            (!needle || `${g.name} ${c.child_name}`.toLowerCase().includes(needle)),
        ),
      }))
      // An empty parent stays visible until the user searches or filters.
      .filter((g) => g.children.length > 0 || !filtering)
  );
}

const label: Record<string, string> = {
  allocation_changed: 'Planned amount changed',
  category_renamed: 'Category renamed',
  add_parent_category: 'Parent category added',
  add_child_category: 'Category added',
  budget_finalised: 'Budget finalised',
  budget_unlocked: 'Budget unlocked',
  copy_event: 'Draft event created by copying categories',
};
const amountOf = (d: Record<string, unknown> | null) => {
  const v = d?.planned_amount_paise;
  return typeof v === 'number' ? money(v) : d && 'planned_amount_paise' in d ? 'No allocation' : null;
};
/** One readable line per audit row. Old and new values come from v_budget_history (Treasurer and auditor). */
export function changeText(h: BudgetHistoryRow) {
  if (h.action === 'allocation_changed') {
    const from = amountOf(h.before_data);
    const to = amountOf(h.after_data);
    return from && to ? `Planned amount ${from} → ${to}` : label.allocation_changed;
  }
  if (h.action === 'category_renamed') {
    const from = h.before_data?.name;
    const to = h.after_data?.name;
    return typeof from === 'string' && typeof to === 'string'
      ? `Renamed “${from}” to “${to}”`
      : label.category_renamed;
  }
  if (h.action === 'budget_finalised' && h.after_data && typeof h.after_data.total_planned_paise === 'number')
    return `Budget finalised · ${money(h.after_data.total_planned_paise)} planned`;
  return label[h.action] ?? h.action.replace(/_/g, ' ');
}

export { remaining, standing };
