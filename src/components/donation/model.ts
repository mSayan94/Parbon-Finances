import { type PaymentRecord, type PromiseRow, type PromiseState, promiseState } from '@/lib/data/donation';

export type PayRow = {
  id: string;
  date: string;
  /** Signed for confirmed rows (reversals are negative); face value while pending or rejected. */
  amount: number;
  party: string;
  method: string | null;
  direct: boolean;
  pending: boolean;
  rejected: boolean;
  /** An original that a later correction has reversed. */
  superseded: boolean;
  entry: 'original' | 'reversal' | 'replacement';
  promise: string | null;
  vendor: string | null;
  category: string | null;
  record: PaymentRecord;
};
export const methodLabel = (m: string | null) =>
  m === 'upi' ? 'UPI' : m === 'bank_transfer' ? 'Bank transfer' : m === 'cash' ? 'Cash' : '';
export const payLabel = (r: PayRow) => (r.direct ? 'Direct to vendor' : methodLabel(r.method));

export function paymentRows(records: PaymentRecord[]): PayRow[] {
  return records.map(
    (p): PayRow => ({
      id: p.payment_id,
      date: p.paid_on,
      amount: p.status === 'posted' ? p.signed_amount_paise : p.amount_paise,
      party: p.party_name,
      method: p.payment_method,
      direct: p.destination === 'vendor',
      pending: p.status === 'pending',
      rejected: p.status === 'rejected',
      superseded: p.status === 'posted' && p.entry_kind === 'original' && p.reversed_by_id !== null,
      entry: p.entry_kind,
      promise: p.promise_id,
      vendor: p.vendor_name,
      category: p.child_category_name ? [p.parent_category_name, p.child_category_name].filter(Boolean).join(' / ') : null,
      record: p,
    }),
  );
}
export const payStatus = (r: PayRow) =>
  r.pending
    ? 'Pending verification'
    : r.rejected
      ? 'Rejected'
      : r.entry === 'reversal'
        ? 'Reversal'
        : r.entry === 'replacement'
          ? 'Correction'
          : r.superseded
            ? 'Corrected'
            : 'Confirmed';
/** Confirmed money that still counts: posted, not a reversal, not already reversed. */
export const counts = (r: PayRow) => r.record.is_effective;
export const tone = (status: string) =>
  ['Confirmed', 'Fulfilled', 'Correction'].includes(status)
    ? 'green'
    : ['Pending verification', 'Partly fulfilled', 'Outstanding'].includes(status)
      ? 'amber'
      : ['Reversal', 'Cancelled', 'Rejected'].includes(status)
        ? 'red'
        : '';
export type PromiseFilter = 'all' | 'open' | 'pending' | PromiseState;
export function filterPromises(list: PromiseRow[], q: string, filter: PromiseFilter, order: string) {
  const text = q.trim().toLowerCase();
  return list
    .filter((p) => !text || p.party.toLowerCase().includes(text))
    .filter((p) =>
      filter === 'all'
        ? true
        : filter === 'open'
          ? !p.cancelled_at && p.open_paise > 0
          : filter === 'pending'
            ? p.pending_paise > 0
            : promiseState(p) === filter,
    )
    .sort((a, b) =>
      order === 'highest'
        ? b.promised_paise - a.promised_paise
        : b.promised_on.localeCompare(a.promised_on),
    );
}
export type PayFilter = 'all' | 'confirmed' | 'pending' | 'rejected' | 'adjustments';
export function filterPayments(list: PayRow[], q: string, filter: PayFilter, type: string, order: string) {
  const text = q.trim().toLowerCase();
  return list
    .filter((r) => !text || `${r.party} ${r.vendor ?? ''}`.toLowerCase().includes(text))
    .filter((r) =>
      filter === 'all'
        ? true
        : filter === 'pending'
          ? r.pending
          : filter === 'rejected'
            ? r.rejected
            : filter === 'confirmed'
              ? !r.pending && !r.rejected && r.entry === 'original'
              : !r.pending && !r.rejected && r.entry !== 'original',
    )
    .filter((r) => (type === 'all' ? true : type === 'vendor' ? r.direct : !r.direct && r.method === type))
    .sort((a, b) =>
      order === 'highest' ? b.amount - a.amount : b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
    );
}
