import { beforeEach, describe, expect, it, vi } from 'vitest';
import { counts, filterPayments, filterPromises, paymentRows, payStatus } from '@/components/donation/model';
import {
  donationCommands,
  isDirect,
  type PaymentRecord,
  type PromiseRow,
  promiseState,
  summarise,
} from './data/donation';
import { entryWriter } from './data/entries';
import type { Activity } from './data/home';

const rpc = vi.hoisted(() => vi.fn());
const upload = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({
  supabase: { rpc, storage: { from: () => ({ upload }) } },
  ok: (r: { data: unknown }) => r.data,
}));
type Args = { p_request_key: string; p_files: { file_kind: string }[]; p_evidence_exception_reason: unknown };
const call = (n: number) => rpc.mock.calls[n] as unknown as [string, Args];
beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: { status: 'posted' } });
  upload.mockReset().mockResolvedValue({ error: null });
});
const promise = (over: Partial<PromiseRow> = {}): PromiseRow => ({
  promise_id: 'p',
  party_id: 'c',
  party: 'Amit Roy',
  promised_on: '2026-10-01',
  promised_paise: 2000000,
  fulfilled_paise: 0,
  pending_paise: 0,
  open_paise: 2000000,
  cancelled_at: null,
  cancellation_reason: null,
  source: 'standalone',
  ...over,
});
const act = (kind: string, paise: number, funding = 'committee_bank', entry = 'original') =>
  ({
    activity_kind: kind,
    signed_amount_paise: paise,
    funding_class: funding,
    entry_kind: entry,
    counterparty_name: 'Amit Roy',
    payment_method: 'upi',
    occurred_on: '2026-10-02',
    source_id: String(paise),
  }) as Activity;
describe('promise states', () => {
  it('derives status from confirmed payments, not pending ones', () => {
    expect(promiseState(promise())).toBe('Outstanding');
    expect(promiseState(promise({ fulfilled_paise: 5, pending_paise: 99 }))).toBe('Partly fulfilled');
    expect(promiseState(promise({ fulfilled_paise: 2000000, open_paise: 0 }))).toBe('Fulfilled');
    expect(promiseState(promise({ cancelled_at: '2026-10-05T00:00:00Z' }))).toBe('Cancelled');
  });
});
describe('overview figures', () => {
  const posted = [
    act('donation', 500000),
    act('donation', 300000, 'donor_direct'),
    act('donation', -500000, 'committee_bank', 'reversal'),
    act('donation', 450000, 'committee_bank', 'replacement'),
    act('sponsorship', 900000, 'sponsor_direct'),
  ];
  it('counts effective posted money once and splits direct vendor payments', () => {
    const s = summarise('donation', [], posted, []);
    expect(s.received).toBe(750000);
    expect(s.committee).toBe(450000);
    expect(s.vendor).toBe(300000);
    expect(isDirect(posted[1] as Activity)).toBe(true);
  });
  it('excludes cancelled promises and keeps pending payments out of received', () => {
    const list = [
      promise({ open_paise: 100, promised_paise: 300, fulfilled_paise: 200, pending_paise: 50 }),
      promise({ promise_id: 'q', cancelled_at: 'x', open_paise: 0 }),
    ];
    const s = summarise('donation', list, posted, null);
    expect(s).toMatchObject({ promised: 300, promises: 1, outstanding: 100, openCount: 1, pending: 50 });
    const pending = [{ amount_paise: 70 }, { amount_paise: 30 }] as never[];
    expect(summarise('donation', list, posted, pending)).toMatchObject({ pending: 100, pendingCount: 2 });
  });
});
const rec = (over: Partial<PaymentRecord>): PaymentRecord => ({
  payment_id: 'x',
  event_id: 'e',
  promise_id: 'p',
  party_contact_id: 'c',
  party_name: 'Amit Roy',
  promise_source: 'standalone',
  amount_paise: 500000,
  signed_amount_paise: 500000,
  paid_on: '2026-10-02',
  destination: 'committee',
  payment_method: 'upi',
  status: 'posted',
  entry_kind: 'original',
  reverses_id: null,
  replaces_id: null,
  reversed_by_id: null,
  replaced_by_id: null,
  is_effective: true,
  recorded_at: '2026-10-02T10:00:00Z',
  verified_at: null,
  verified_by_name: null,
  payment_reference: null,
  recorded_by_name: null,
  evidence_exception_reason: null,
  cash_collector_name: null,
  vendor_name: null,
  parent_category_name: null,
  child_category_name: null,
  rejection_reason: null,
  rejected_at: null,
  rejected_by_name: null,
  correction_reason: null,
  corrected_at: null,
  attachments: [],
  ...over,
});
describe('lists', () => {
  const rows = paymentRows([
    rec({ payment_id: 'a', reversed_by_id: 'r', is_effective: false }),
    rec({
      payment_id: 'r',
      entry_kind: 'reversal',
      reverses_id: 'a',
      signed_amount_paise: -500000,
      is_effective: false,
    }),
    rec({
      payment_id: 'n',
      entry_kind: 'replacement',
      replaces_id: 'a',
      amount_paise: 450000,
      signed_amount_paise: 450000,
    }),
    rec({
      payment_id: 'w',
      status: 'pending',
      is_effective: false,
      amount_paise: 100,
      destination: 'vendor',
      vendor_name: 'Maa Decorations',
      parent_category_name: 'Decor',
      child_category_name: 'Lights',
    }),
    rec({
      payment_id: 'j',
      status: 'rejected',
      is_effective: false,
      amount_paise: 70,
      rejection_reason: 'Not received',
    }),
  ]);
  it('labels every state, including corrected originals and rejections', () => {
    expect(rows.map(payStatus)).toEqual([
      'Corrected',
      'Reversal',
      'Correction',
      'Pending verification',
      'Rejected',
    ]);
    expect(rows[1]?.amount).toBe(-500000);
    expect(rows[3]?.amount).toBe(100);
    expect(rows[3]?.category).toBe('Decor / Lights');
    expect(rows.filter(counts).map((r) => r.id)).toEqual(['n']);
  });
  it('filters payments by status and payment type', () => {
    expect(filterPayments(rows, '', 'pending', 'all', 'newest').map((r) => r.id)).toEqual(['w']);
    expect(filterPayments(rows, '', 'rejected', 'all', 'newest').map((r) => r.id)).toEqual(['j']);
    expect(filterPayments(rows, '', 'adjustments', 'all', 'newest')).toHaveLength(2);
    expect(filterPayments(rows, '', 'confirmed', 'all', 'newest').map((r) => r.id)).toEqual(['a']);
    expect(filterPayments(rows, '', 'all', 'vendor', 'newest')).toHaveLength(1);
    expect(filterPayments(rows, 'decor', 'all', 'all', 'newest')).toHaveLength(1);
  });
  it('filters and sorts promises', () => {
    const list = [
      promise({ promise_id: 'a', party: 'Zed', promised_paise: 1 }),
      promise({ promise_id: 'b', party: 'Amit', promised_paise: 9, open_paise: 0, fulfilled_paise: 9 }),
    ];
    expect(filterPromises(list, '', 'open', 'newest').map((p) => p.promise_id)).toEqual(['a']);
    expect(filterPromises(list, 'am', 'all', 'newest')).toHaveLength(1);
    expect(filterPromises(list, '', 'all', 'highest')[0]?.promise_id).toBe('b');
  });
});
describe('contribution commands', () => {
  const form = (values: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(values)) f.set(k, v);
    return f;
  };
  const base = { party: 'c', amount: '1500', date: '2026-10-02', method: 'upi' };
  it('records a committee donation without vendor fields and with an optional exception', async () => {
    await entryWriter(
      'u',
      'treasurer_admin',
      'e',
    )('Record Donation', form({ ...base, destination: 'committee', exception: 'Screenshot lost' }));
    const args = call(0)[1];
    expect(call(0)[0]).toBe('record_donation');
    expect(args).toMatchObject({
      p_destination: 'committee',
      p_amount_paise: 150000,
      p_evidence_exception_reason: 'Screenshot lost',
    });
    expect(args).not.toHaveProperty('p_vendor_contact_id');
  });
  it('never sends an exception for cash or vendor-direct payments', async () => {
    const write = entryWriter('u', 'treasurer_admin', 'e');
    await write(
      'Record Donation',
      form({ ...base, method: 'cash', destination: 'committee', exception: 'x' }),
    );
    await write(
      'Record Sponsorship',
      form({ ...base, destination: 'vendor', vendor: 'v', category: 'k', exception: 'x' }),
    );
    expect(call(0)[1].p_evidence_exception_reason).toBeNull();
    expect(call(1)[0]).toBe('record_sponsorship_payment');
    expect(call(1)[1]).toMatchObject({
      p_destination: 'vendor',
      p_vendor_contact_id: 'v',
      p_budget_child_category_id: 'k',
      p_evidence_exception_reason: null,
    });
  });
  it('creates promises through the promise commands', async () => {
    const write = entryWriter('u', 'volunteer', 'e');
    await write('Sponsorship Promise', form({ party: 's', amount: '100', date: '2026-10-01' }));
    await write('Donation Promise', form({ party: 'd', amount: '50', date: '2026-10-01' }));
    expect(call(0)[0]).toBe('create_sponsorship_promise');
    expect(call(0)[1]).toMatchObject({ p_sponsor_contact_id: 's', p_promised_amount_paise: 10000 });
    expect(call(1)[0]).toBe('create_donation_promise');
  });
  it('blocks auditors before any command', async () => {
    await expect(entryWriter('u', 'member_auditor', 'e')('Record Donation', form(base))).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });
});
describe('treasurer commands', () => {
  it('maps verify, reject, cancel and corrections onto the existing commands', async () => {
    const c = donationCommands('u');
    const proof = new File(['x'], 'p.jpg', { type: 'image/jpeg' });
    await c.verify('sponsorship', 'id', new FormData());
    const f = new FormData();
    f.set('payment_proof', proof);
    await c.verify('donation', 'id2', f);
    await c.reject('donation', 'id', Object.assign(new FormData(), {}));
    const reason = new FormData();
    reason.set('reason', 'why');
    await c.cancel('sponsorship', 'p', reason);
    const fix = new FormData();
    fix.set('amount', '20.5');
    fix.set('date', '2026-10-01');
    fix.set('reason', 'typo');
    await c.correctPayment('donation', 'id', fix);
    await c.correctPromise('p', fix);
    const calls = rpc.mock.calls.map((x) => x[0]);
    expect(calls).toEqual([
      'verify_receipt',
      'verify_receipt',
      'reject_pending_record',
      'cancel_promise',
      'correct_posted_record',
      'correct_donation_promise',
    ]);
    expect(call(1)[1].p_files[0]).toMatchObject({ file_kind: 'payment_proof' });
    expect(call(4)[1]).toMatchObject({
      p_kind: 'donation_payment',
      p_changes: { amount_paise: 2050, paid_on: '2026-10-01' },
      p_reason: 'typo',
    });
    expect(call(5)[1]).toMatchObject({ p_new_amount_paise: 2050 });
  });
  it('reuses one retry key for an identical resubmission', async () => {
    const c = donationCommands('u');
    const f = new FormData();
    f.set('reason', 'same');
    await c.cancel('donation', 'p', f);
    await c.cancel('donation', 'p', f);
    expect(call(0)[1].p_request_key).toBe(call(1)[1].p_request_key);
  });
});
