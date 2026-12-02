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

/** Soft rounded columns, one per category. The chosen column is indigo with a glow dot and a bubble above it giving its amount; the others are sand.
 *  A dashed line marks the average. It scrolls sideways when there are more columns than fit, and the edges fade. */
export function ColumnChart({ rows, selected, onPick, fmt, avg, height = 190 }: { rows: { id: string; label: string; value: number }[]; selected: string | null; onPick: (id: string) => void; fmt: (n: number) => string; avg?: number; height?: number }) {
  const max = Math.max(1, ...rows.map((r) => r.value)); const area = height - 8;
  const px = (v: number) => Math.max(34, (v / max) * area);
  return (
    <div className="relative" role="group" aria-label="Spending by category">
      <div className="no-scrollbar overflow-x-auto pt-14 pb-1" style={{ WebkitMaskImage: 'linear-gradient(to right, transparent 0, #000 7%, #000 93%, transparent 100%)', maskImage: 'linear-gradient(to right, transparent 0, #000 7%, #000 93%, transparent 100%)' }}>
        <div className="relative mx-auto flex w-max min-w-full items-end justify-center gap-3 px-6" style={{ height: height + 28 }}>
          {avg !== undefined && avg > 0 && <span aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-dashed border-outline/50" style={{ bottom: 28 + Math.min(area, (avg / max) * area) }} />}
          {rows.map((r) => { const on = r.id === selected; return (
            <button key={r.id} type="button" onClick={() => onPick(r.id)} aria-pressed={on} aria-label={`${r.label}: ${fmt(r.value)}`} className="group relative flex w-[68px] flex-none flex-col items-center justify-end outline-none">
              {on && (
                <span className="pop absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-2xl bg-primary px-3.5 py-1.5 text-[15px] font-medium text-onprimary shadow-[var(--glow)]" style={{ bottom: 28 + px(r.value) + 12 }}>
                  {fmt(r.value)}<i className="absolute -bottom-1 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 rounded-[3px] bg-primary" /></span>)}
              <span className="relative block w-full overflow-hidden rounded-[20px] transition-all duration-500 ease-[cubic-bezier(.2,0,0,1)]"
                style={{ height: px(r.value), background: on ? 'linear-gradient(180deg, color-mix(in oklab, var(--primary) 82%, white) 0%, var(--primary) 100%)' : 'var(--sand)', boxShadow: on ? '0 10px 24px -8px color-mix(in oklab, var(--primary) 60%, transparent)' : 'inset 0 0 0 1px color-mix(in oklab, var(--outline) 12%, transparent)' }}>
                {on && <>
                  <span className="absolute top-3 left-1/2 h-7 w-7 -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_7px_rgba(255,255,255,.22)]" />
                  <i className="absolute top-14 left-3 h-[3px] w-[3px] rounded-full bg-white/60" /><i className="absolute top-16 right-3 h-[3px] w-[3px] rounded-full bg-white/60" /><i className="absolute bottom-6 left-5 h-[3px] w-[3px] rounded-full bg-white/50" />
                </>}
              </span>
              <span className={clsx('mt-2 block h-5 w-full truncate text-center text-[13px] leading-5', on ? 'font-semibold text-ink' : 'text-muted')}>{r.label}</span>
            </button>); })}
        </div>
      </div>
    </div>
  );
}

/** The top of the scale: the biggest value rounded up to a tidy number, so the axis reads 0 to a round figure. */
export function niceMax(v: number) {
  if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p;
  return (n <= 1 ? 1 : n <= 1.5 ? 1.5 : n <= 2 ? 2 : n <= 3 ? 3 : n <= 5 ? 5 : n <= 7.5 ? 7.5 : 10) * p;
}
