import { parseAmount } from '../finance';
import { ok, supabase } from '../supabase';
import { retryable, uploadProof } from './entries';
import { type Activity, rows } from './home';

export type Kind = 'donation' | 'sponsorship';
export type PromiseRow = {
  promise_id: string;
  party_id: string;
  party: string;
  promised_on: string;
  promised_paise: number;
  fulfilled_paise: number;
  pending_paise: number;
  open_paise: number;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  source: 'standalone' | 'with_receipt' | null;
};
export type Attachment = {
  id: string;
  file_kind: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
};
// One row of v_donation_payments / v_sponsorship_payments. Sensitive columns arrive as null
// unless the signed-in role is allowed to see them (see database/019).
export type PaymentRecord = {
  payment_id: string;
  event_id: string;
  promise_id: string | null;
  party_contact_id: string;
  party_name: string;
  promise_source: 'standalone' | 'with_receipt' | null;
  amount_paise: number;
  signed_amount_paise: number;
  paid_on: string;
  destination: 'committee' | 'vendor';
  payment_method: 'cash' | 'upi' | 'bank_transfer' | null;
  status: 'pending' | 'posted' | 'rejected';
  entry_kind: 'original' | 'reversal' | 'replacement';
  reverses_id: string | null;
  replaces_id: string | null;
  reversed_by_id: string | null;
  replaced_by_id: string | null;
  is_effective: boolean;
  recorded_at: string;
  verified_at: string | null;
  verified_by_name: string | null;
  payment_reference: string | null;
  recorded_by_name: string | null;
  evidence_exception_reason: string | null;
  cash_collector_name: string | null;
  vendor_name: string | null;
  parent_category_name: string | null;
  child_category_name: string | null;
  rejection_reason: string | null;
  rejected_at: string | null;
  rejected_by_name: string | null;
  correction_reason: string | null;
  corrected_at: string | null;
  attachments: Attachment[];
};
/** Commands that act on a pending payment only need these fields. */
export type PendingRow = PaymentRecord;
export type HistoryRow = { id: string; action: string; changed_at: string; reason: string | null };
export type PromiseState = 'Outstanding' | 'Partly fulfilled' | 'Fulfilled' | 'Cancelled';

export const promiseState = (p: PromiseRow): PromiseState =>
  p.cancelled_at
    ? 'Cancelled'
    : p.fulfilled_paise >= p.promised_paise
      ? 'Fulfilled'
      : p.fulfilled_paise > 0
        ? 'Partly fulfilled'
        : 'Outstanding';
export const isDirect = (a: Pick<Activity, 'funding_class'>) =>
  a.funding_class === 'donor_direct' || a.funding_class === 'sponsor_direct';

// Everything on the Overview comes from authorised views. Only posted money counts as received.
export function summarise(
  kind: Kind,
  promises: PromiseRow[],
  posted: Activity[],
  pending: PendingRow[] | null,
) {
  const mine = posted.filter((a) => a.activity_kind === kind);
  const sum = (list: Activity[]) => list.reduce((n, a) => n + a.signed_amount_paise, 0);
  const live = promises.filter((p) => !p.cancelled_at);
  const open = live.filter((p) => p.open_paise > 0);
  // Treasurers see every pending payment; others see what is pending against promises.
  const pendingPaise = pending
    ? pending.reduce((n, p) => n + p.amount_paise, 0)
    : promises.reduce((n, p) => n + p.pending_paise, 0);
  return {
    received: sum(mine),
    committee: sum(mine.filter((a) => !isDirect(a))),
    vendor: sum(mine.filter(isDirect)),
    promised: live.reduce((n, p) => n + p.promised_paise, 0),
    promises: live.length,
    outstanding: open.reduce((n, p) => n + p.open_paise, 0),
    openCount: open.length,
    pending: pendingPaise,
    pendingCount: pending ? pending.length : promises.filter((p) => p.pending_paise > 0).length,
  };
}

const view = (kind: Kind) => ({
  balances: kind === 'donation' ? 'v_donation_promise_balances' : 'v_sponsorship_promise_balances',
  payments: kind === 'donation' ? 'v_donation_payments' : 'v_sponsorship_payments',
  party: kind === 'donation' ? 'donor' : 'sponsor',
});
type RawPromise = {
  promise_id: string;
  party_id: string;
  party: string;
  promised_on: string;
  promised_amount_paise: number;
  net_fulfilled_paise: number;
  pending_verification_paise: number;
  open_paise: number;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  promise_source?: 'standalone' | 'with_receipt';
};
export const donationData = {
  async promises(event_id: string, kind: Kind): Promise<PromiseRow[]> {
    const { balances, party } = view(kind);
    const fields = [
      'promise_id',
      `party_id:${party}_contact_id`,
      `party:${party}_name`,
      'promised_on',
      'promised_amount_paise',
      'net_fulfilled_paise',
      'pending_verification_paise',
      'open_paise',
      'cancelled_at',
      'cancellation_reason',
      ...(kind === 'donation' ? ['promise_source'] : []),
    ].join(',');
    const list = await rows<RawPromise>(balances, fields, 'promised_on,promise_id', { event_id }, true);
    return list.map((r) => ({
      promise_id: r.promise_id,
      party_id: r.party_id,
      party: r.party,
      promised_on: r.promised_on,
      promised_paise: r.promised_amount_paise,
      fulfilled_paise: r.net_fulfilled_paise,
      pending_paise: r.pending_verification_paise,
      open_paise: r.open_paise,
      cancelled_at: r.cancelled_at,
      cancellation_reason: r.cancellation_reason,
      source: r.promise_source ?? null,
    }));
  },
  // Confirmed, pending and rejected payments, already filtered and redacted for the signed-in role.
  payments: (event_id: string, kind: Kind) =>
    rows<PaymentRecord>(
      view(kind).payments,
      [
        'payment_id,event_id,promise_id,party_contact_id,party_name,promise_source,amount_paise,signed_amount_paise',
        'paid_on,destination,payment_method,status,entry_kind,reverses_id,replaces_id,reversed_by_id,replaced_by_id',
        'is_effective,recorded_at,verified_at,verified_by_name,payment_reference,recorded_by_name',
        'evidence_exception_reason,cash_collector_name,vendor_name,parent_category_name,child_category_name',
        'rejection_reason,rejected_at,rejected_by_name,correction_reason,corrected_at,attachments',
      ].join(','),
      'recorded_at,payment_id',
      { event_id },
      true,
    ),
  async history(id: string) {
    return ok(
      await supabase
        .from('v_change_history')
        .select('id,action,changed_at,reason')
        .eq('entity_id', id)
        .order('changed_at', { ascending: false }),
    ) as HistoryRow[];
  },
};

// Treasurer-only commands. Retry keys and uploaded proofs are stable for one open form.
export function donationCommands(uid: string) {
  const run = retryable();
  const uploaded = new WeakMap<File, Awaited<ReturnType<typeof uploadProof>>>();
  const upload = async (file: FormDataEntryValue | null) => {
    if (!(file instanceof File) || !file.size) return null;
    const done = uploaded.get(file) ?? (await uploadProof(file, uid, 'payment_proof'));
    uploaded.set(file, done);
    return done;
  };
  const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
  return {
    async verify(kind: Kind, id: string, f: FormData) {
      const proof = await upload(f.get('payment_proof'));
      return run('verify_receipt', {
        p_kind: kind,
        p_payment_id: id,
        p_payment_reference: text(f, 'reference') || null,
        p_files: proof ? [proof] : null,
        p_evidence_exception_reason: text(f, 'exception') || null,
      });
    },
    reject: (kind: Kind, id: string, f: FormData) =>
      run('reject_pending_record', { p_kind: kind, p_id: id, p_reason: text(f, 'reason') }),
    cancel: (kind: Kind, id: string, f: FormData) =>
      run('cancel_promise', { p_kind: kind, p_promise_id: id, p_reason: text(f, 'reason') }),
    correctPayment(kind: Kind, id: string, f: FormData) {
      const reference = text(f, 'reference');
      return run('correct_posted_record', {
        p_kind: `${kind}_payment`,
        p_id: id,
        p_changes: {
          amount_paise: parseAmount(text(f, 'amount')),
          paid_on: text(f, 'date'),
          ...(reference ? { payment_reference: reference } : {}),
        },
        p_reason: text(f, 'reason'),
      });
    },
    correctPromise: (id: string, f: FormData) =>
      run('correct_donation_promise', {
        p_promise_id: id,
        p_new_amount_paise: parseAmount(text(f, 'amount')),
        p_reason: text(f, 'reason'),
      }),
  };
}
