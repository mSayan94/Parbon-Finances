import { describe, expect, it } from 'vitest';
import { moneyFormatter, monthLabel } from './format';

describe('moneyFormatter', () => {
  it('takes currency and grouping from settings, not from code', () => {
    const f = moneyFormatter({ 'currency.code': 'USD', 'number.grouping': 'en-US' });
    expect(f.full(1234.5)).toBe('$1,234.50');
  });
  it('falls back to a plain number when no currency is configured', () => {
    expect(moneyFormatter({}).full(1234.5)).toMatch(/1,?234\.5/);
  });
  it('treats null as zero', () => expect(moneyFormatter({ 'currency.code': 'EUR', 'number.grouping': 'en' }).full(null)).toContain('0.00'));
});
describe('monthLabel', () => {
  it('reads a plain YYYY-MM-DD without timezone drift', () => expect(monthLabel('2030-04-01', 'en-US')).toBe('Apr 30'));
});
