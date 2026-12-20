import { describe, expect, it } from 'vitest';
import type { PromiseRow } from '@/lib/data/donation';
import type { Activity } from '@/lib/data/home';
import type { EventSummary } from '@/lib/data/reports';
import { contributionRows, eventFigures, expenseRows, noFilters, promiseTotals } from './model';

const act = (activity_kind: string, signed_amount_paise: number, funding_class: string) =>
  ({ activity_kind, signed_amount_paise, funding_class }) as Activity;
const summary = {
  opening_funds_paise: 500000,
  contributions_paise: 3000,
  collections_paise: 2000,
  expenditure_paise: 2500,
  closing_or_current_balance_paise: 500000 + 2000 - 1500,
} as EventSummary;

describe('event figures', () => {
  it('separates committee funds from direct vendor money and counts a reversal once', () => {
    const f = eventFigures(summary, [
      act('donation', 2000, 'committee_bank'),
      act('donation', -500, 'committee_bank'),
      act('donation', 500, 'committee_bank'),
      act('sponsorship', 1000, 'sponsor_direct'),
      act('expense', 1500, 'committee_bank'),
      act('expense', 1000, 'sponsor_direct'),
    ]);
    expect(f.direct).toBe(1000);
    expect(f.committeeSpent).toBe(1500);
    expect(f.directSpent).toBe(1000);
    expect(f.donations).toBe(2000);
    expect(f.closing - f.opening).toBe(f.collected - f.committeeSpent);
  });
});
describe('report rows', () => {
  const pay = (over: Record<string, unknown>) =>
    ({
      status: 'posted',
      is_effective: true,
      paid_on: '2026-10-05',
      destination: 'committee',
      payment_method: 'upi',
      party_name: 'Asha',
      ...over,
    }) as never;
  it('lists only confirmed, effective payments and applies filters', () => {
    const rows = [
      { kind: 'donation' as const, row: pay({}) },
      { kind: 'donation' as const, row: pay({ status: 'pending' }) },
      { kind: 'donation' as const, row: pay({ is_effective: false }) },
      { kind: 'sponsorship' as const, row: pay({ party_name: 'Bose', payment_method: 'cash' }) },
    ];
    expect(contributionRows(rows, noFilters)).toHaveLength(2);
    expect(contributionRows(rows, { ...noFilters, type: 'sponsorship' })).toHaveLength(1);
    expect(contributionRows(rows, { ...noFilters, method: 'cash' })).toHaveLength(1);
    expect(contributionRows(rows, { ...noFilters, query: 'bos' })).toHaveLength(1);
    expect(contributionRows(rows, { ...noFilters, from: '2026-10-06' })).toHaveLength(0);
  });
  it('lists effective posted expenses and filters direct vendor payments', () => {
    const x = (over: Record<string, unknown>) =>
      ({
        status: 'posted',
        is_effective: true,
        paid_on: '2026-10-05',
        vendor_name: 'V',
        funding_class: 'committee_bank',
        payment_method: 'upi',
        parent_category_name: 'P',
        child_category_name: 'C',
        ...over,
      }) as never;
    const rows = [
      x({}),
      x({ funding_class: 'donor_direct', payment_method: null }),
      x({ status: 'pending' }),
    ];
    expect(expenseRows(rows, noFilters)).toHaveLength(2);
    expect(expenseRows(rows, { ...noFilters, method: 'direct' })).toHaveLength(1);
  });
});
describe('promise totals', () => {
  it('counts only the received part of a cancelled promise', () => {
    const p = (
      promised_paise: number,
      fulfilled_paise: number,
      open_paise: number,
      cancelled_at: string | null,
    ) => ({ promised_paise, fulfilled_paise, open_paise, cancelled_at }) as PromiseRow;
    expect(promiseTotals([p(1000, 400, 600, null), p(800, 300, 0, '2026-12-01')])).toEqual({
      promised: 1300,
      confirmed: 700,
      outstanding: 600,
    });
  });
});
