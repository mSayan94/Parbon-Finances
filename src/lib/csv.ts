/** Minimal CSV reader (quotes, commas, newlines). No locale guessing: dates and amounts are converted only by an explicit mapping. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((x) => x.trim() !== '')) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}
export type DateFormat = 'YMD' | 'DMY' | 'MDY';
/** Convert a statement date to YYYY-MM-DD using the format the user chose. Returns null when it does not fit. */
export function toIsoDate(v: string, fmt: DateFormat): string | null {
  const p = v.trim().split(/[-/.\s]+/).filter(Boolean); if (p.length < 3) return null;
  let [y, m, d] = fmt === 'YMD' ? [p[0], p[1], p[2]] : fmt === 'DMY' ? [p[2], p[1], p[0]] : [p[2], p[0], p[1]];
  if (!y || !m || !d) return null;
  if (y.length === 2) y = `20${y}`;
  if (!/^\d{4}$/.test(y) || !/^\d{1,2}$/.test(m) || !/^\d{1,2}$/.test(d)) return null;
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  return dt.getUTCFullYear() === Number(y) && dt.getUTCMonth() + 1 === Number(m) && dt.getUTCDate() === Number(d) ? iso : null;
}
/** "1,234.50", "(500.00)" or "-500" to a number. Commas are thousands separators; the decimal point is a dot. */
export function toAmount(v: string): number | null {
  let t = v.trim(); if (!t) return null; let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  if (t.startsWith('-')) { neg = !neg; t = t.slice(1); }
  t = t.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Math.round(Number(t) * 100) / 100; return neg ? -n : n;
}

/** Download rows as a CSV file (quoted, with a header). Used by every report. */
export function downloadCsv(filename: string, header: string[], rows: (string | number | null)[][]) {
  const q = (v: string | number | null) => { const t = v === null ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const text = [header, ...rows].map((r) => r.map(q).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = filename; a.click(); URL.revokeObjectURL(a.href);
}
