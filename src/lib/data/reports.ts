import { ok, supabase } from '../supabase';
import { rows } from './home';

// One row of v_event_financial_summary (opening and closing are carry-forward balances).
export type EventSummary = {
  event_id: string;
  year_number: number;
  event_name: string;
  status: 'active' | 'closed';
  opening_funds_paise: number;
  contributions_paise: number;
  collections_paise: number;
  expenditure_paise: number;
  closing_or_current_balance_paise: number;
};
export type YearSummary = {
  year_number: number;
  contributions_paise: number;
  collections_paise: number;
  expenditure_paise: number;
  opening_funds_paise: number;
  closing_or_current_balance_paise: number;
};
// v_audit_history (database/026). Values are Treasurer-only; the actor name is hidden from volunteers.
export type AuditRow = {
  id: string;
  changed_at: string;
  action: string;
  entity_kind: string;
  entity_id: string | null;
  actor_name: string | null;
  reason: string | null;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
};

export const reportData = {
  events: () =>
    rows<EventSummary>(
      'v_event_financial_summary',
      'event_id,year_number,event_name,status,opening_funds_paise,contributions_paise,collections_paise,expenditure_paise,closing_or_current_balance_paise',
      'year_number,event_id',
    ),
  years: () =>
    rows<YearSummary>(
      'v_financial_year_summary',
      'year_number,contributions_paise,collections_paise,expenditure_paise,opening_funds_paise,closing_or_current_balance_paise',
      'year_number',
    ),
  async audit() {
    return ok(
      await supabase
        .from('v_audit_history')
        .select('id,changed_at,action,entity_kind,entity_id,actor_name,reason,before_data,after_data')
        .order('changed_at', { ascending: false })
        .limit(500),
    ) as AuditRow[];
  },
};

const words = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
export const actionLabel = words;
// Compact "field: before → after" lines. Only fields that changed are listed; the database decides who gets values.
export function changeSummary(a: Pick<AuditRow, 'before_data' | 'after_data'>) {
  const before = a.before_data ?? {};
  const after = a.after_data ?? {};
  const skip = new Set(['updated_at', 'created_at', 'operation_id', 'id', 'fingerprint']);
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !skip.has(k));
  const text = (v: unknown) =>
    v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return keys
    .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    .map((k) => `${words(k)}: ${text(before[k])} → ${text(after[k])}`);
}
