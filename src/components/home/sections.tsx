'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { Icon, Linear } from '../m3';
import type { IconName } from '@/lib/icons';
import type { Activity, Alert, Attention, Tone } from './use-home';

const dot: Record<Tone, string> = { bad: 'bg-bad', warn: 'bg-amber', info: 'bg-primary' };
const sev: Record<Tone, string> = { bad: 'Critical', warn: 'Warning', info: 'Notice' };
const sevText: Record<Tone, string> = { bad: 'text-bad', warn: 'text-warn', info: 'text-primary' };

/** A headline figure on a raised card. The whole card opens the detail behind it. */
export function KpiCard({ icon, tone, label, value, chip, chipTone = 'good', foot, bar, href }: { icon: IconName; tone: 'pcont' | 'tcont' | 'scont'; label: string; value: string; chip?: string; chipTone?: 'good' | 'bad' | 'primary'; foot?: ReactNode; bar?: { pct: number; label: string }; href: string }) {
  const bg = { pcont: 'bg-pcont text-onpcont', tcont: 'bg-tcont text-ontcont', scont: 'bg-scont text-onscont' }[tone];
  return (
    <Link href={href} className="m3-state group flex flex-col justify-between gap-3 rounded-[20px] border border-line bg-surface p-5 shadow-[var(--shadow)]">
      <div className="flex items-center justify-between">
        <span className={clsx('grid h-10 w-10 place-items-center rounded-full', bg)}><Icon name={icon} filled /></span>
        {chip && <span className={clsx('rounded-ctl-sm px-2.5 py-0.5 text-[11px] font-semibold tabular-nums', chipTone === 'good' && 'bg-goodbg text-good', chipTone === 'bad' && 'bg-tcont text-ontcont', chipTone === 'primary' && 'text-primary')}>{chip}</span>}
      </div>
      <div><div className="text-xs font-medium text-muted">{label}</div><div className="num mt-1 text-2xl sm:text-[28px]">{value}</div></div>
      {bar && <Linear pct={bar.pct} label={bar.label} />}
      {foot && <p className="text-[11px] text-muted tabular-nums">{foot}</p>}
    </Link>
  );
}

/** One of the four plain-English fund-health boxes. */
export function HealthBox({ label, value, note, tone }: { label: string; value: string; note: string; tone: string }) {
  return <div className="rounded-2xl border border-line bg-surface p-3.5"><span className="text-[11px] font-medium text-muted">{label}</span><div className={clsx('num mt-0.5 text-lg', tone)}>{value}</div><span className="mt-1 block text-[11px] text-muted">{note}</span></div>;
}

export function AttentionList({ items, fmt }: { items: Attention[]; fmt: (n: number) => string }) {
  return (
    <ul className="divide-y divide-line">{items.map((a) => (
      <li key={a.id}><Link href={a.href} className="m3-state flex items-center gap-2.5 px-1 py-2.5 text-sm"><span className={clsx('h-2 w-2 shrink-0 rounded-full', dot[a.tone])} aria-hidden />
        <span className="min-w-0 flex-1">{a.text}</span>{a.amount !== undefined && <span className="shrink-0 font-semibold tabular-nums">{fmt(a.amount)}</span>}<Icon name="expand_more" size={18} className="-rotate-90 text-muted" /></Link></li>))}</ul>
  );
}

export function AlertList({ items }: { items: Alert[] }) {
  const order: Tone[] = ['bad', 'warn', 'info'];
  return (
    <ul className="divide-y divide-line">{[...items].sort((a, b) => order.indexOf(a.tone) - order.indexOf(b.tone)).map((a) => (
      <li key={a.id}><Link href={a.href} className="m3-state flex items-start gap-2 px-1 py-2.5 text-sm"><span className={clsx('mt-0.5 w-14 shrink-0 text-[11px] font-bold uppercase', sevText[a.tone])}>{sev[a.tone]}</span><span className="min-w-0 flex-1">{a.text}</span></Link></li>))}</ul>
  );
}

/** Two-line list rows: icon, title, where and when, amount. Transfers are labelled as transfers, never income or spending. */
export function ActivityList({ rows, fmt }: { rows: Activity[]; fmt: (n: number) => string }) {
  if (rows.length === 0) return <p className="p-6 text-center text-xs text-muted">Nothing recorded yet.</p>;
  return (
    <ul className="divide-y divide-line/70">{rows.map((r) => {
      const icon: IconName = r.kind === 'in' ? 'south_west' : r.kind === 'move' ? 'swap_horiz' : 'receipt';
      const body = (
        <div className="m3-state flex items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3.5">
            <span className={clsx('grid h-10 w-10 shrink-0 place-items-center rounded-full', r.kind === 'in' ? 'bg-pcont text-onpcont' : r.kind === 'move' ? 'bg-scont text-onscont' : 'bg-oat text-ink')}><Icon name={icon} filled size={18} /></span>
            <div className="min-w-0"><div className="truncate text-sm font-medium">{r.title}</div>
              <div className="mt-0.5 truncate text-xs text-muted">{r.kind === 'move' ? 'Transfer' : r.kind === 'in' ? 'Received' : 'Paid'} · {r.date}{r.sub ? ` · ${r.sub}` : ''}{r.status && !['verified', 'posted', 'paid'].includes(r.status) ? ` · ${r.status}` : ''}</div></div>
          </div>
          <div className={clsx('num shrink-0 text-sm', r.kind === 'in' && 'text-good')}>{r.kind === 'in' ? '+' : r.kind === 'out' ? '−' : ''}{fmt(r.amount)}</div>
        </div>);
      return <li key={r.id}>{r.href ? <Link href={r.href} className="block">{body}</Link> : body}</li>;
    })}</ul>
  );
}
