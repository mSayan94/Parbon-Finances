'use client';
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { ChevronDown } from 'lucide-react';
import { Card } from '../ui';
import type { Activity, Alert, Attention, Tone } from './use-home';

const toneText: Record<Tone, string> = { bad: 'text-bad', warn: 'text-warn', info: 'text-primary' };
const toneDot: Record<Tone, string> = { bad: 'bg-bad', warn: 'bg-warn', info: 'bg-primary' };

/** A card whose body can be folded away. On a phone the lower sections start folded so the first screen stays short. */
export function Fold({ title, children, right, mobileOpen = false, delay = 0, className }: { title: string; children: ReactNode; right?: ReactNode; mobileOpen?: boolean; delay?: number; className?: string }) {
  const [open, setOpen] = useState(() => mobileOpen || typeof window === 'undefined' || window.innerWidth >= 768);
  return (
    <Card delay={delay} className={className}>
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
          <h2 className="text-[11px] font-semibold tracking-wider text-muted uppercase">{title}</h2>
          <ChevronDown size={14} className={clsx('shrink-0 text-muted transition-transform', !open && '-rotate-90')} aria-hidden />
        </button>
        {open && right}
      </div>
      {open && <div className="mt-2">{children}</div>}
    </Card>
  );
}

/** One of the six headline figures. The whole card opens the detail behind it. */
export function Kpi({ label, value, sub, href, tone }: { label: string; value: string; sub?: string; href: string; tone?: 'good' | 'bad' | 'warn' }) {
  return (
    <Link href={href} className="glass rise block min-w-0 p-3 transition active:scale-[0.98]">
      <div className="text-[11px] font-medium text-muted">{label}</div>
      <div className={clsx('mt-0.5 truncate text-lg font-extrabold tabular-nums leading-tight sm:text-xl', tone === 'good' && 'text-good', tone === 'bad' && 'text-bad', tone === 'warn' && 'text-warn')}>{value}</div>
      {sub && <div className="mt-0.5 truncate text-[11px] text-muted">{sub}</div>}
    </Link>
  );
}

export function AttentionList({ items, fmt }: { items: Attention[]; fmt: (n: number) => string }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((a) => (
        <li key={a.id}><Link href={a.href} className="flex items-center gap-2 py-2 text-sm">
          <span className={clsx('h-2 w-2 shrink-0 rounded-full', toneDot[a.tone])} aria-hidden />
          <span className="min-w-0 flex-1">{a.text}</span>
          {a.amount !== undefined && <span className="shrink-0 font-semibold tabular-nums">{fmt(a.amount)}</span>}
          <span className="shrink-0 text-muted" aria-hidden>›</span>
        </Link></li>))}
    </ul>
  );
}

const severity: Record<Tone, string> = { bad: 'Critical', warn: 'Warning', info: 'Notice' };
export function AlertList({ items }: { items: Alert[] }) {
  const order: Tone[] = ['bad', 'warn', 'info'];
  const sorted = [...items].sort((a, b) => order.indexOf(a.tone) - order.indexOf(b.tone));
  return (
    <ul className="divide-y divide-line">
      {sorted.map((a) => (
        <li key={a.id}><Link href={a.href} className="flex items-start gap-2 py-2 text-sm">
          <span className={clsx('mt-0.5 w-14 shrink-0 text-[11px] font-bold uppercase', toneText[a.tone])}>{severity[a.tone]}</span>
          <span className="min-w-0 flex-1">{a.text}</span>
        </Link></li>))}
    </ul>
  );
}

/** A thin bar for "how much of this is used". Over 100% turns amber. A zero denominator shows no percentage rather than a misleading one. */
export function UseBar({ label, value, max, right, href }: { label: string; value: number; max: number; right: string; href?: string }) {
  const pct = max > 0 ? (value / max) * 100 : null; const over = pct !== null && pct > 100;
  const inner = (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-sm"><span className="min-w-0 truncate font-medium">{label}</span><span className="shrink-0 text-xs text-muted">{right}</span></div>
      <div className="h-2 overflow-hidden rounded-full bg-alt" role="progressbar" aria-label={label} aria-valuenow={pct === null ? undefined : Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className={clsx('h-full rounded-full', over ? 'bg-warn' : 'bg-primary')} style={{ width: `${Math.min(pct ?? 0, 100)}%` }} /></div>
      <div className={clsx('mt-0.5 text-[11px]', over ? 'font-semibold text-warn' : 'text-muted')}>{pct === null ? 'No budget set' : `${Math.round(pct)}%`}</div>
    </div>
  );
  return href ? <Link href={href} className="block">{inner}</Link> : inner;
}

export function ActivityList({ rows, fmt }: { rows: Activity[]; fmt: (n: number) => string }) {
  if (rows.length === 0) return <p className="text-sm text-muted">Nothing recorded yet.</p>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => {
        const body = (
          <div className="flex items-center justify-between gap-3 py-2 text-sm">
            <div className="min-w-0"><div className="truncate font-medium">{r.title}</div>
              <div className="truncate text-[11px] text-muted">{r.kind === 'move' ? 'Transfer' : r.kind === 'in' ? 'Received' : 'Paid'} · {r.date}{r.sub ? ` · ${r.sub}` : ''}{r.status && !['verified', 'posted', 'paid'].includes(r.status) ? ` · ${r.status}` : ''}</div></div>
            <div className={clsx('shrink-0 font-bold tabular-nums', r.kind === 'in' && 'text-good', r.kind === 'out' && 'text-ink')}>{r.kind === 'in' ? '+' : r.kind === 'out' ? '−' : ''}{fmt(r.amount)}</div>
          </div>);
        return <li key={r.id}>{r.href ? <Link href={r.href} className="block">{body}</Link> : body}</li>;
      })}
    </ul>
  );
}

/** Current versus previous, with a percentage only when the previous figure is above zero. */
export function Compare({ rows, fmt, prevLabel, curLabel }: { rows: { label: string; cur: number; prev: number; goodWhenUp: boolean }[]; fmt: (n: number) => string; prevLabel: string; curLabel: string }) {
  return (
    <table className="w-full text-sm">
      <thead><tr className="text-left text-[11px] text-muted"><th className="py-1 font-medium" /><th className="py-1 text-right font-medium">{curLabel}</th><th className="py-1 text-right font-medium">{prevLabel}</th><th className="py-1 text-right font-medium">Change</th></tr></thead>
      <tbody className="divide-y divide-line">
        {rows.map((r) => {
          const ch = r.prev > 0 ? ((r.cur - r.prev) / r.prev) * 100 : null;
          const good = ch === null || ch === 0 ? null : (ch > 0) === r.goodWhenUp;
          return (
            <tr key={r.label}><td className="py-1.5 font-medium">{r.label}</td><td className="py-1.5 text-right tabular-nums">{fmt(r.cur)}</td><td className="py-1.5 text-right tabular-nums text-muted">{fmt(r.prev)}</td>
              <td className={clsx('py-1.5 text-right tabular-nums', good === true && 'text-good', good === false && 'text-warn')}>{ch === null ? '–' : `${ch > 0 ? '+' : ''}${Math.round(ch)}%`}</td></tr>);
        })}
      </tbody>
    </table>
  );
}
