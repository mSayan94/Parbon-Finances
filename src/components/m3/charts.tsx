'use client';
import { useEffect, useRef } from 'react';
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

/** Soft tall columns, one per category, drawn like the reference: the chosen column is indigo with a glowing dot and a bubble above it giving its
 *  amount, the rest are sand, a dashed line marks the average, labels fade with distance from the chosen one, and the first and last visible
 *  columns peek in from the edges. The strip is its own scroller and every column is sized from the strip's width (`visible` columns across),
 *  never from the content, so adding columns can never make the page wider. */
export function CategoryColumns({ rows, selected, onPick, fmt, avg, visible: want = 5.4, height = 200 }: { rows: { id: string; label: string; value: number }[]; selected: string | null; onPick: (id: string) => void; fmt: (n: number) => string; avg?: number; height?: number; visible?: number }) {
  const strip = useRef<HTMLDivElement>(null); const gap = 12; const visible = rows.length <= want ? Math.max(1, rows.length) : want;
  /* fewer columns than fit: let them fill the width */
   const max = Math.max(1, ...rows.map((r) => r.value)); const area = height; const bubbleRoom = 64; const labelRoom = 30;
  const selIndex = Math.max(0, rows.findIndex((r) => r.id === selected));
  useEffect(() => {
    const el = strip.current; const col = el?.querySelector<HTMLElement>(`[data-col="${selected}"]`); if (!el || !col) return;
    el.scrollTo({ left: col.offsetLeft - (el.clientWidth - col.clientWidth) / 2, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [selected, rows.length]);
  const h = (v: number) => Math.max(area * 0.22, (v / max) * area);
  const onKey = (e: React.KeyboardEvent) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const n = rows[Math.min(rows.length - 1, Math.max(0, selIndex + (e.key === 'ArrowRight' ? 1 : -1)))]; if (n) onPick(n.id); } };
  return (
    <div className="min-w-0 max-w-full" role="group" aria-label="Spending by category" onKeyDown={onKey}>
      <div ref={strip} data-testid="category-strip" className="no-scrollbar relative w-full min-w-0 snap-x snap-proximity overflow-x-auto scroll-smooth"
        style={{ paddingTop: bubbleRoom, WebkitMaskImage: 'linear-gradient(to right, transparent 0, #000 9%, #000 91%, transparent 100%)', maskImage: 'linear-gradient(to right, transparent 0, #000 9%, #000 91%, transparent 100%)' }}>
        {avg !== undefined && avg > 0 && <span aria-hidden className="pointer-events-none absolute right-0 left-0 z-0 border-t border-dashed border-outline/60" style={{ bottom: labelRoom + Math.min(area, (avg / max) * area) }} />}
        <div className="relative z-10 flex items-end" style={{ gap, width: '100%', height: area + labelRoom, paddingLeft: 30, paddingRight: 30 }}>
          {rows.map((r, i) => { const on = r.id === selected; const d = Math.abs(i - selIndex); return (
            <button key={r.id} data-col={r.id} type="button" onClick={() => onPick(r.id)} aria-pressed={on} aria-label={`${r.label}: ${fmt(r.value)}`}
              className="relative flex flex-none snap-center flex-col items-center justify-end outline-none" style={{ flexBasis: `calc((100% - ${(Math.ceil(visible) - 1) * gap}px) / ${visible})`, minWidth: 0 }}>
              {on && (
                <span className="pop absolute left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-2xl bg-primary px-3.5 py-1.5 text-[15px] font-medium text-onprimary shadow-[var(--glow)]" style={{ bottom: labelRoom + h(r.value) + 14 }}>
                  {fmt(r.value)}<i className="absolute -bottom-1 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 rounded-[3px] bg-primary" /></span>)}
              <span className="relative block w-full overflow-hidden transition-[height,background] duration-500 ease-[cubic-bezier(.2,0,0,1)]"
                style={{ height: h(r.value), borderRadius: 22, background: on ? 'linear-gradient(180deg, color-mix(in oklab, var(--primary) 78%, white) 0%, var(--primary) 100%)' : 'color-mix(in oklab, var(--sand) 88%, var(--bg))', boxShadow: on ? '0 14px 26px -10px color-mix(in oklab, var(--primary) 65%, transparent)' : 'none' }}>
                {on && <>
                  <span className="absolute top-4 left-1/2 h-7 w-7 -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_7px_rgba(255,255,255,.22)]" />
                  <i className="absolute top-16 left-3 h-[3px] w-[3px] rounded-full bg-white/60" /><i className="absolute top-20 right-4 h-[3px] w-[3px] rounded-full bg-white/60" /><i className="absolute bottom-8 left-5 h-[3px] w-[3px] rounded-full bg-white/50" />
                </>}
              </span>
              <span className={clsx('mt-2 block h-[22px] w-full truncate text-center text-[13px] leading-[22px]', on ? 'font-bold text-ink' : d === 1 ? 'font-medium text-ink/70' : 'text-muted')}>{r.label}</span>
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
