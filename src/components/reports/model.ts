import type { PaymentRecord, PromiseRow } from '@/lib/data/donation';
import type { ExpenseRecord } from '@/lib/data/expense';
import type { Activity } from '@/lib/data/home';
import type { EventSummary } from '@/lib/data/reports';

export type Filters = { query: string; from: string; to: string; method: string; type: string };
export const noFilters: Filters = { query: '', from: '', to: '', method: 'all', type: 'all' };

const net = (activity: Activity[], pick: (a: Activity) => boolean) =>
  activity.filter(pick).reduce((n, a) => n + a.signed_amount_paise, 0);
const direct = (a: Activity) => a.funding_class === 'donor_direct' || a.funding_class === 'sponsor_direct';

// Every figure comes from the database summary view or the posted activity of the event, in integer paise.
export function eventFigures(summary: EventSummary | undefined, activity: Activity[]) {
  const spent = summary?.expenditure_paise ?? 0;
  const committeeSpent = net(activity, (a) => a.activity_kind === 'expense' && !direct(a));
  const contributions = summary?.contributions_paise ?? 0;
  const collected = summary?.collections_paise ?? 0;
  return {
    opening: summary?.opening_funds_paise ?? 0,
    closing: summary?.closing_or_current_balance_paise ?? 0,
    contributions,
    collected,
    direct: contributions - collected,
    spent,
    committeeSpent,
    directSpent: spent - committeeSpent,
    donations: net(activity, (a) => a.activity_kind === 'donation'),
    sponsorships: net(activity, (a) => a.activity_kind === 'sponsorship'),
  };
}

export const inRange = (date: string, f: Filters) => (!f.from || date >= f.from) && (!f.to || date <= f.to);
export const contains = (f: Filters, ...parts: (string | null | undefined)[]) =>
  !f.query || parts.filter(Boolean).join(' ').toLowerCase().includes(f.query.trim().toLowerCase());
const methodOf = (p: { payment_method: string | null; destination?: string }) =>
  p.destination === 'vendor' ? 'direct' : (p.payment_method ?? 'direct');

// Confirmed contribution payments (posted, not a reversal, not reversed) matching the filters.
export function contributionRows(
  payments: { kind: 'donation' | 'sponsorship'; row: PaymentRecord }[],
  f: Filters,
) {
  return payments
    .filter(
      ({ kind, row }) =>
        row.status === 'posted' &&
        row.is_effective &&
        (f.type === 'all' || f.type === kind) &&
        (f.method === 'all' || methodOf(row) === f.method) &&
        inRange(row.paid_on, f) &&
        contains(f, row.party_name, kind, row.child_category_name, row.vendor_name),
    )
    .sort((a, b) => b.row.paid_on.localeCompare(a.row.paid_on));
}
export function expenseRows(records: ExpenseRecord[], f: Filters) {
  return records
    .filter(
      (r) =>
        r.status === 'posted' &&
        r.is_effective &&
        (f.method === 'all' ||
          (f.method === 'direct'
            ? r.funding_class === 'donor_direct' || r.funding_class === 'sponsor_direct'
            : r.payment_method === f.method)) &&
        inRange(r.paid_on, f) &&
        contains(f, r.vendor_name, r.parent_category_name, r.child_category_name),
    )
    .sort((a, b) => b.paid_on.localeCompare(a.paid_on));
}

// Promise totals. A cancelled promise only counts what was actually received.
export function promiseTotals(promises: PromiseRow[]) {
  return {
    promised: promises.reduce((n, p) => n + (p.cancelled_at ? p.fulfilled_paise : p.promised_paise), 0),
    confirmed: promises.reduce((n, p) => n + p.fulfilled_paise, 0),
    outstanding: promises.reduce((n, p) => n + (p.cancelled_at ? 0 : p.open_paise), 0),
  };
}

export const statementKey = (kind: string, party: string) => `${kind}:${party}`;
