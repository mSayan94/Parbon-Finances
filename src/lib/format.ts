import type { Settings } from './types';

/** Money is a number with two decimals from the database; the currency and digit grouping come from settings. */
export function moneyFormatter(s: Settings) {
  const code = typeof s['currency.code'] === 'string' ? (s['currency.code'] as string) : undefined;
  const locale = typeof s['number.grouping'] === 'string' ? (s['number.grouping'] as string) : undefined;
  const nf = new Intl.NumberFormat(locale, code ? { style: 'currency', currency: code, maximumFractionDigits: 2 } : { maximumFractionDigits: 2 });
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
  return { full: (n: number | null | undefined) => nf.format(Number(n ?? 0)), compact: (n: number) => compact.format(n) };
}
/** Dates are plain YYYY-MM-DD; never parse locale text. */
export const monthLabel = (iso: string, locale?: string) =>
  new Date(`${iso.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString(locale, { month: 'short', year: '2-digit', timeZone: 'UTC' });
