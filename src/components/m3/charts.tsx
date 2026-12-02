'use client';
import clsx from 'clsx';

export const PALETTE = ['var(--primary)', 'var(--amber)', 'var(--success)', 'var(--accent)', 'var(--outline)', '#7C6FB5', '#C9893B'];

/** A donut of rounded segments with the total in the middle. Pure SVG, drawn the moment it appears. */
export function Donut({ rows, colors = PALETTE, label, total, size = 192 }: { rows: { name: string; value: number }[]; colors?: string[]; label: string; total: string; size?: number }) {
  const r = 46, c = 2 * Math.PI * r, sum = rows.reduce((a, x) => a + x.value, 0); const gap = rows.length > 1 ? 6 : 0; let at = 0;
  return (
    <div className="relative mx-auto" style={{ width: size, height: size }} role="img" aria-label={`${label}: ${total}`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--oat)" strokeWidth="13" />
        {sum > 0 && rows.map((x, i) => { const len = (x.value / sum) * c; const seg = Math.max(0, len - gap); const o = at; at += len;
          return <circle key={x.name} cx="60" cy="60" r={r} fill="none" stroke={colors[i % colors.length]} strokeWidth="13" strokeLinecap="round" strokeDasharray={`${seg} ${c}`} strokeDashoffset={-(o + gap / 2)} style={{ transition: 'stroke-dasharray .6s cubic-bezier(.2,0,0,1), stroke-dashoffset .6s cubic-bezier(.2,0,0,1)' }} />; })}
      </svg>
      <div className="absolute inset-0 grid place-content-center px-3 text-center"><span className="text-[11px] font-medium text-muted">{label}</span><span className="num text-xl">{total}</span></div>
    </div>
  );
}

/** Horizontal bars on a shared scale, with dashed reference lines and an axis from zero to the top. Each bar is two stacked parts. */
export function HBars({ rows, axis, fmtAxis, fmt, a, b, selected, onPick }: { rows: { id: string; name: string; a: number; b: number; cap?: number }[]; axis: number; fmtAxis: (n: number) => string; fmt: (n: number) => string; a: { label: string; color: string }; b: { label: string; color: string }; selected?: string | null; onPick?: (id: string) => void }) {
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div>
      <div className="mb-3 flex items-center gap-3 text-[11px] font-medium"><span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: a.color }} />{a.label}</span><span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: b.color }} />{b.label}</span></div>
      <div className="relative">
        <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 left-0 sm:left-[9.5rem]">{ticks.map((t) => <span key={t} className="absolute inset-y-0 border-l border-dashed border-line" style={{ left: `${t * 100}%` }} />)}</div>
        <ul className="relative grid gap-1.5">
          {rows.map((r) => { const total = r.a + r.b; const sel = selected === r.id; return (
            <li key={r.id}>
              <button type="button" onClick={() => onPick?.(r.id)} aria-pressed={sel} className={clsx('m3-state grid w-full gap-1 rounded-2xl border p-2 text-left sm:grid-cols-[9.5rem_1fr] sm:items-center sm:gap-0', sel ? 'border-primary bg-pcont/50' : 'border-transparent')}>
                <div className="flex min-w-0 items-baseline justify-between gap-2 pr-3 sm:block"><span className="block truncate text-xs font-medium">{r.name}</span><span className="text-[11px] text-muted tabular-nums">{fmt(total)}{r.cap ? ` / ${fmt(r.cap)}` : ''}</span></div>
                <div className="h-3 rounded-full bg-track/60"><div className="flex h-full overflow-hidden rounded-full transition-all duration-500 ease-[cubic-bezier(.2,0,0,1)]" style={{ width: `${axis > 0 ? Math.max(total > 0 ? 2 : 0, (total / axis) * 100) : 0}%` }}>
                  <span className="h-full" style={{ width: total > 0 ? `${(r.a / total) * 100}%` : 0, background: a.color }} /><span className="h-full" style={{ width: total > 0 ? `${(r.b / total) * 100}%` : 0, background: b.color }} /></div></div>
              </button>
            </li>); })}
        </ul>
      </div>
      <div className="mt-2 flex justify-between pl-0 text-[11px] text-muted tabular-nums sm:pl-[9.5rem]" aria-hidden>{ticks.map((t) => <span key={t}>{fmtAxis(axis * t)}</span>)}</div>
    </div>
  );
}

/** The top of the scale: the biggest value rounded up to a tidy number, so the axis reads 0 to a round figure. */
export function niceMax(v: number) {
  if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p;
  return (n <= 1 ? 1 : n <= 1.5 ? 1.5 : n <= 2 ? 2 : n <= 3 ? 3 : n <= 5 ? 5 : n <= 7.5 ? 7.5 : 10) * p;
}
