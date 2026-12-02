import { describe, expect, it } from 'vitest';
import { parseCsv, toAmount, toIsoDate } from './csv';

describe('csv', () => {
  it('reads quoted cells with commas and newlines', () => {
    expect(parseCsv('a,"b,c","d\ne"\n1,2,3\n')).toEqual([['a', 'b,c', 'd\ne'], ['1', '2', '3']]);
  });
  it('converts dates only with the chosen format', () => {
    expect(toIsoDate('05/04/2030', 'DMY')).toBe('2030-04-05');
    expect(toIsoDate('05/04/2030', 'MDY')).toBe('2030-05-04');
    expect(toIsoDate('2030-04-05', 'YMD')).toBe('2030-04-05');
    expect(toIsoDate('31/02/2030', 'DMY')).toBeNull();
  });
  it('reads amounts with thousands separators, brackets and signs', () => {
    expect(toAmount('1,234.50')).toBe(1234.5);
    expect(toAmount('(500.00)')).toBe(-500);
    expect(toAmount('-75')).toBe(-75);
    expect(toAmount('abc')).toBeNull();
  });
});
