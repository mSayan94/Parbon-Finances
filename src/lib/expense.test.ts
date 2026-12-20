import { describe, expect, it, vi } from 'vitest';
import { type ClaimRow, type ExpenseRecord, needsApproval, summarise } from './data/expense';

vi.mock('./supabase', () => ({ supabase: {}, ok: (r: { data: unknown }) => r.data }));
const rec = (over: Partial<ExpenseRecord>) =>
  ({
    expense_id: 'x',
    claim_id: null,
    amount_paise: 1000,
    status: 'posted',
    is_effective: true,
    funding_class: 'committee_bank',
    linked_kind: null,
    ...over,
  }) as ExpenseRecord;
const claim = (status: ClaimRow['status'], paise: number, settled: number | null = null) =>
  ({ status, claimed_amount_paise: paise, settled_amount_paise: settled }) as ClaimRow;

describe('claim approval threshold', () => {
  it('needs explicit approval from Rs 2,000 and not at Rs 1,999.99', () => {
    expect(needsApproval(199999)).toBe(false);
    expect(needsApproval(200000)).toBe(true);
  });
});
describe('expense totals', () => {
  it('counts only effective expenses and splits bank, cash and direct', () => {
    const s = summarise(
      [
        rec({ amount_paise: 5000 }),
        rec({ amount_paise: 3000, funding_class: 'committee_cash' }),
        rec({ amount_paise: 2000, funding_class: 'donor_direct', linked_kind: 'donation' }),
        rec({ amount_paise: 9000, status: 'pending', is_effective: false }),
        rec({ amount_paise: 7000, status: 'rejected', is_effective: false }),
        rec({ amount_paise: 4000, is_effective: false }),
      ],
      [],
    );
    expect(s).toMatchObject({
      total: 10000,
      bank: 5000,
      cash: 3000,
      direct: 2000,
      waiting: 9000,
      waitingCount: 1,
    });
  });
  it('keeps claim metrics separate from expenditure until settled', () => {
    const s = summarise(
      [],
      [
        claim('submitted', 15000),
        claim('returned', 2000),
        claim('settled', 5000, 4500),
        claim('rejected', 900),
      ],
    );
    expect(s).toMatchObject({ total: 0, pendingClaims: 15000, returnedClaims: 2000, settledClaims: 4500 });
  });
});
