import {
  type ClaimRow,
  type ClaimStatus,
  type ExpenseRecord,
  type FundingClass,
  isDirectClass,
} from '@/lib/data/expense';
import type { Role } from '@/lib/data/home';

export const claimLabel = (status: ClaimStatus, role: Role) =>
  ({
    submitted: role === 'volunteer' ? 'Submitted' : 'Pending settlement',
    settled: 'Approved – Settled',
    returned: 'Returned',
    rejected: 'Rejected',
  })[status];
export const expenseLabel = (r: ExpenseRecord) =>
  r.status === 'pending'
    ? 'Pending verification'
    : r.status === 'rejected'
      ? 'Rejected'
      : r.entry_kind === 'reversal'
        ? 'Reversal'
        : r.entry_kind === 'replacement'
          ? 'Correction'
          : r.reversed_by_id
            ? 'Corrected'
            : 'Confirmed';
export const fundingLabel = (c: FundingClass, source: string | null, admin: boolean) =>
  c === 'donor_direct'
    ? 'Donor direct'
    : c === 'sponsor_direct'
      ? 'Sponsor direct'
      : !admin && !source
        ? 'Committee funds'
        : source === 'treasurer_cash'
          ? 'Treasurer cash'
          : source === 'volunteer_cash'
            ? 'Volunteer-held cash'
            : c === 'committee_bank'
              ? 'Committee bank'
              : 'Committee cash';
export const methodLabel = (m: string | null) =>
  m === 'upi' ? 'UPI' : m === 'bank_transfer' ? 'Bank transfer' : m === 'cash' ? 'Cash' : '';
export const claimTone = (s: ClaimStatus) => (s === 'settled' ? 'green' : s === 'rejected' ? 'red' : 'amber');
/** A pending expense recorded with a donation or sponsorship is verified in the Donation module. */
export const verifiedElsewhere = (r: ExpenseRecord) => r.status === 'pending' && r.linked_kind !== null;

export type ClaimFilter = 'all' | 'open' | ClaimStatus;
export type ExpenseFilter =
  'all' | 'posted' | 'pending' | 'rejected' | 'corrections' | 'reimbursement' | 'committee' | 'direct';
type Query = { q: string; category: string; order: string };
const matches = (text: string[], q: string) => {
  const needle = q.trim().toLowerCase();
  return !needle || text.some((t) => t.toLowerCase().includes(needle));
};
const sorter =
  <T>(amount: (r: T) => number, date: (r: T) => string, order: string) =>
  (a: T, b: T) =>
    order === 'highest' ? amount(b) - amount(a) : date(b).localeCompare(date(a));

export function filterClaims(list: ClaimRow[], filter: ClaimFilter, { q, category, order }: Query) {
  return list
    .filter((c) =>
      filter === 'all'
        ? true
        : filter === 'open'
          ? ['submitted', 'returned'].includes(c.status)
          : c.status === filter,
    )
    .filter((c) => category === 'all' || c.budget_child_category_id === category)
    .filter((c) =>
      matches([c.submitted_by_name, c.vendor_name, c.child_category_name, c.parent_category_name], q),
    )
    .sort(
      sorter(
        (c) => c.claimed_amount_paise,
        (c) => c.bill_date,
        order,
      ),
    );
}
export function filterExpenses(
  list: ExpenseRecord[],
  filter: ExpenseFilter,
  role: Role,
  { q, category, order }: Query,
) {
  return list
    .filter((r) => {
      if (role === 'member_auditor' && filter !== 'corrections' && !r.is_effective) return false;
      switch (filter) {
        case 'all':
          return r.is_effective || r.status !== 'posted';
        case 'posted':
          return r.is_effective;
        case 'pending':
        case 'rejected':
          return r.status === filter;
        case 'corrections':
          return r.status === 'posted' && (r.entry_kind !== 'original' || r.reversed_by_id !== null);
        case 'reimbursement':
          return r.is_effective && r.claim_id !== null;
        case 'committee':
          return r.is_effective && r.claim_id === null && !isDirectClass(r.funding_class);
        case 'direct':
          return r.is_effective && isDirectClass(r.funding_class);
        default:
          return true;
      }
    })
    .filter((r) => category === 'all' || r.budget_child_category_id === category)
    .filter((r) =>
      matches(
        [r.vendor_name, r.child_category_name, r.parent_category_name, r.claim_submitter_name ?? ''],
        q,
      ),
    )
    .sort(
      sorter(
        (r) => r.amount_paise,
        (r) => r.paid_on,
        order,
      ),
    );
}
