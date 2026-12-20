import type { BudgetLine } from '@/lib/data/budget';
import { standing } from '@/lib/data/budget';
import type { PaymentRecord } from '@/lib/data/donation';
import { APPROVAL_THRESHOLD_PAISE, type ClaimRow, type ExpenseRecord } from '@/lib/data/expense';
import type { Role, Task } from '@/lib/data/home';

export type Kind = 'claim' | 'donation' | 'sponsorship' | 'vendor';
export type Outcome = 'pending' | 'returned' | 'settled' | 'confirmed' | 'rejected';
export type Tab = 'pending' | 'exceptions' | 'history' | 'returned';
export type SortKey = 'oldest' | 'newest' | 'highest';

/** Where the existing Expense or Donation module opens the record. */
export type Target =
  | { module: 'expense'; type: 'claim' | 'expense'; id: string }
  | { module: 'donation'; kind: 'donation' | 'sponsorship'; id: string };

export type Item = {
  key: string;
  kind: Kind;
  outcome: Outcome;
  who: string;
  sub: string;
  category: string;
  amount: number;
  /** Date of the bill or payment. */
  date: string;
  /** When it was recorded, which drives "waiting" and the oldest-first order. */
  since: string;
  /** When the latest decision happened (history ordering). */
  changed: string;
  reason: string | null;
  approval: boolean;
  target: Target;
};

export const kindName: Record<Kind, [string, string]> = {
  claim: ['Reimbursement', 'Reimbursements'],
  donation: ['Donation', 'Donations'],
  sponsorship: ['Sponsorship', 'Sponsorships'],
  vendor: ['Vendor payment', 'Vendor payments'],
};

const DAY = 86_400_000;
/** Whole days between a timestamp and now, never negative. */
export const waiting = (since: string, now = Date.now()) =>
  Math.max(0, Math.floor((now - new Date(since).getTime()) / DAY));
export const waitLabel = (days: number) =>
  days === 0 ? 'Today' : `${days} ${days === 1 ? 'day' : 'days'} waiting`;

const category = (parent: string | null, child: string | null) =>
  parent && child ? `${parent} → ${child}` : (child ?? parent ?? '');

const claimOutcome: Record<ClaimRow['status'], Outcome> = {
  submitted: 'pending',
  returned: 'returned',
  settled: 'settled',
  rejected: 'rejected',
};

export function claimItems(claims: ClaimRow[]): Item[] {
  return claims.map((c) => ({
    key: `claim-${c.claim_id}`,
    kind: 'claim',
    outcome: claimOutcome[c.status],
    who: c.submitted_by_name,
    sub: c.vendor_name,
    category: category(c.parent_category_name, c.child_category_name),
    amount:
      c.status === 'settled' ? (c.settled_amount_paise ?? c.claimed_amount_paise) : c.claimed_amount_paise,
    date: c.bill_date,
    since: c.created_at,
    changed: c.settled_at ?? c.last_decision_at ?? c.created_at,
    reason: c.last_decision_reason,
    approval: c.claimed_amount_paise >= APPROVAL_THRESHOLD_PAISE,
    target: { module: 'expense', type: 'claim', id: c.claim_id },
  }));
}

/**
 * Donation and sponsorship payments. A volunteer receives only the rows they recorded (the view leaves
 * recorded_by_name empty for everyone else's), so "own" is decided by the database, not here.
 */
export function paymentItems(
  records: PaymentRecord[],
  kind: 'donation' | 'sponsorship',
  admin: boolean,
): Item[] {
  const out: Item[] = [];
  for (const r of records) {
    if (r.entry_kind === 'reversal') continue;
    if (!admin && r.recorded_by_name === null) continue;
    const outcome: Outcome | null =
      r.status === 'pending'
        ? 'pending'
        : r.status === 'rejected'
          ? 'rejected'
          : r.is_effective && (admin ? r.recorded_by_name !== r.verified_by_name : true)
            ? 'confirmed'
            : null;
    if (!outcome) continue;
    out.push({
      key: `${kind}-${r.payment_id}`,
      kind,
      outcome,
      who: r.party_name,
      sub: [
        r.destination === 'vendor' ? `Paid vendor · ${r.vendor_name ?? ''}`.replace(/ · $/, '') : null,
        admin && r.recorded_by_name ? `Recorded by ${r.recorded_by_name}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      category:
        r.destination === 'vendor'
          ? category(r.parent_category_name, r.child_category_name) || 'Vendor direct'
          : r.payment_method
            ? ({ cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer' } as const)[r.payment_method]
            : 'Committee',
      amount: r.amount_paise,
      date: r.paid_on,
      since: r.recorded_at,
      changed: r.rejected_at ?? r.verified_at ?? r.recorded_at,
      reason: r.rejection_reason,
      approval: false,
      target: { module: 'donation', kind, id: r.payment_id },
    });
  }
  return out;
}

/**
 * Vendor payments recorded outside a reimbursement claim. Donor- and sponsor-direct expenses are skipped: they are
 * reviewed through their donation or sponsorship payment, so each piece of work appears exactly once.
 */
export function vendorItems(records: ExpenseRecord[], admin: boolean): Item[] {
  const out: Item[] = [];
  for (const r of records) {
    if (r.claim_id || r.linked_kind || r.entry_kind === 'reversal') continue;
    if (r.funding_class === 'donor_direct' || r.funding_class === 'sponsor_direct') continue;
    if (!admin && r.recorded_by_name === null) continue;
    const outcome: Outcome | null =
      r.status === 'pending'
        ? 'pending'
        : r.status === 'rejected'
          ? 'rejected'
          : r.is_effective && r.verified_by_name && r.recorded_by_name !== r.verified_by_name
            ? 'confirmed'
            : null;
    if (!outcome) continue;
    out.push({
      key: `vendor-${r.expense_id}`,
      kind: 'vendor',
      outcome,
      who: r.vendor_name,
      sub: admin && r.recorded_by_name ? `Recorded by ${r.recorded_by_name}` : '',
      category: category(r.parent_category_name, r.child_category_name),
      amount: r.amount_paise,
      date: r.paid_on,
      since: r.recorded_at,
      changed: r.rejected_at ?? r.verified_at ?? r.recorded_at,
      reason: r.rejection_reason,
      approval: false,
      target: { module: 'expense', type: 'expense', id: r.expense_id },
    });
  }
  return out;
}

export type Exception =
  | { key: string; type: 'budget'; line: BudgetLine; state: 'over' | 'unbudgeted' | 'at_risk' }
  | {
      key: string;
      type: 'evidence';
      task: Task;
      target: Target | null;
      who: string;
      category: string;
      amount: number;
    };

/** Budget exceptions are recomputed from the budget lines each time; nothing is stored. */
export function budgetExceptions(lines: BudgetLine[]): Exception[] {
  const out: Exception[] = [];
  for (const line of lines) {
    const state = standing(line, true);
    if (state === 'over' || state === 'unbudgeted' || state === 'at_risk')
      out.push({ key: `budget-${line.child_category_id}`, type: 'budget', line, state });
  }
  return out;
}

export function evidenceExceptions(
  tasks: Task[],
  records: ExpenseRecord[],
  donations: PaymentRecord[],
  sponsorships: PaymentRecord[],
): Exception[] {
  return tasks
    .filter((t) => t.item_kind === 'evidence_exception')
    .map((task): Exception => {
      const x = records.find((r) => r.expense_id === task.entity_id);
      const d = donations.find((r) => r.payment_id === task.entity_id);
      const s = sponsorships.find((r) => r.payment_id === task.entity_id);
      const target: Target | null = x
        ? { module: 'expense', type: 'expense', id: x.expense_id }
        : d
          ? { module: 'donation', kind: 'donation', id: d.payment_id }
          : s
            ? { module: 'donation', kind: 'sponsorship', id: s.payment_id }
            : null;
      return {
        key: `evidence-${task.entity_id}`,
        type: 'evidence',
        task,
        target,
        who: x?.vendor_name ?? d?.party_name ?? s?.party_name ?? 'Payment',
        category: x ? 'Vendor payment' : d ? 'Donation' : s ? 'Sponsorship' : 'Payment',
        amount: task.amount_paise,
      };
    });
}

export function filterItems(
  items: Item[],
  { kind, q, sort }: { kind: Kind | 'all'; q: string; sort: SortKey },
): Item[] {
  const needle = q.trim().toLowerCase();
  return items
    .filter((i) => kind === 'all' || i.kind === kind)
    .filter(
      (i) =>
        !needle ||
        [i.who, i.sub, i.category, kindName[i.kind][0], i.reason ?? '', String(i.amount / 100)]
          .join(' ')
          .toLowerCase()
          .includes(needle),
    )
    .sort((a, b) =>
      sort === 'highest'
        ? b.amount - a.amount
        : sort === 'newest'
          ? b.changed.localeCompare(a.changed)
          : a.since.localeCompare(b.since),
    );
}

export const outcomeLabel = (i: Item, role: Role) =>
  ({
    pending:
      i.kind === 'claim'
        ? role === 'volunteer'
          ? 'Submitted'
          : 'Pending settlement'
        : 'Pending verification',
    returned: 'Returned',
    settled: 'Approved – Settled',
    confirmed: 'Confirmed',
    rejected: 'Rejected',
  })[i.outcome];
export const outcomeTone = (o: Outcome) =>
  o === 'settled' || o === 'confirmed' ? 'green' : o === 'rejected' ? 'red' : 'amber';
