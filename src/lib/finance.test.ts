import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pages } from '@/components/nav';
import { entryWriter } from './data/entries';
import { expenseCommands } from './data/expense';
import type { Activity, FinanceEvent } from './data/home';
import { money, parseAmount, selectEvent, totals } from './finance';

const rpc = vi.hoisted(() => vi.fn());
const upload = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({
  supabase: { rpc, storage: { from: () => ({ upload }) } },
  ok: (r: { data: unknown }) => r.data,
}));
beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: { status: 'posted' } });
  upload.mockReset().mockResolvedValue({ error: null });
});
describe('event reporting', () => {
  it('keeps exact paise and Indian digit grouping', () => {
    expect(parseAmount('1234567.80')).toBe(123456780);
    expect(money(123456780)).toBe('₹12,34,567.80');
    for (const bad of ['0', '-1', '1.234', '2e5', '1,001', '99999999999999999'])
      expect(() => parseAmount(bad)).toThrow();
  });
  it('counts reversals once and keeps vendor contributions and matching expenses separate', () => {
    const activity = [
      { activity_kind: 'donation', signed_amount_paise: 500 },
      { activity_kind: 'donation', signed_amount_paise: -500 },
      { activity_kind: 'donation', signed_amount_paise: 400 },
      { activity_kind: 'sponsorship', signed_amount_paise: 900 },
      { activity_kind: 'expense', signed_amount_paise: 900 },
    ] as Activity[];
    expect(totals(activity)).toEqual({ donation: 400, sponsorship: 900, expense: 900 });
  });
  it('prefers the active event until a selection is made', () => {
    const list = [
      { event_id: 'a', status: 'draft' },
      { event_id: 'b', status: 'active' },
    ] as FinanceEvent[];
    expect(selectEvent(list)).toBe(list[1]);
    expect(selectEvent(list, 'a')).toBe(list[0]);
    expect(selectEvent([])).toBeUndefined();
  });
});
const bill = new File(['fixture'], 'bill.pdf', { type: 'application/pdf' });
function inputs() {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    vendor: 'vendor-id',
    amount: '2500',
    date: '2026-10-13',
    method: 'cash',
    funding: 'treasurer_cash',
    category: 'c',
    paidOn: '2026-10-16',
  }))
    f.set(k, v);
  f.set('bill', bill);
  f.set('payment_proof', new File(['proof'], 'proof.jpg', { type: 'image/jpeg' }));
  return f;
}
describe('role-specific commands', () => {
  it('blocks restricted menus and submissions before uploading', async () => {
    expect(pages('member_auditor')).not.toContain('Action Centre');
    expect(pages('volunteer')).not.toContain('Administration');
    expect(pages('treasurer_admin')).not.toContain('Fund Management');
    await expect(entryWriter('u', 'member_auditor', 'e')('Record Donation', inputs())).rejects.toThrow();
    await expect(entryWriter('u', 'volunteer', 'e')('Create event', inputs())).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });
  it('records the treasurer reimbursement with bill and settlement proof', async () => {
    await expenseCommands('u').ownReimbursement(inputs());
    expect(rpc).toHaveBeenCalledWith(
      'record_own_reimbursement',
      expect.objectContaining({
        p_amount_paise: 250000,
        p_funding_source: 'treasurer_cash',
        p_paid_on: '2026-10-16',
        p_bill_date: '2026-10-13',
        p_bill: expect.objectContaining({ file_kind: 'bill' }),
        p_payment_proof: expect.objectContaining({ file_kind: 'payment_proof' }),
      }),
    );
  });
  it('keeps retry keys and uploads stable for volunteer vendor expenses', async () => {
    const write = expenseCommands('u');
    const f = inputs();
    await write.vendorPayment(false, f);
    await write.vendorPayment(false, f);
    expect(rpc).toHaveBeenCalledWith(
      'record_expense',
      expect.objectContaining({ p_funding_source: 'volunteer_cash', p_amount_paise: 250000 }),
    );
    expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1]);
    expect(upload).toHaveBeenCalledTimes(1);
  });
  it('links a direct sponsorship to vendor, promise and budget', async () => {
    const f = inputs();
    f.set('party', 's');
    f.set('destination', 'vendor');
    f.set('promise', 'promise-id');
    await entryWriter('u', 'volunteer', 'e')('Record Sponsorship', f);
    expect(rpc).toHaveBeenCalledWith(
      'record_sponsorship_payment',
      expect.objectContaining({
        p_sponsor_contact_id: 's',
        p_promise_id: 'promise-id',
        p_destination: 'vendor',
        p_vendor_contact_id: 'vendor-id',
        p_budget_child_category_id: 'c',
      }),
    );
  });
});
