'use client';
import Link from 'next/link';
import clsx from 'clsx';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useFinance } from '@/components/finance';
import { useLookup } from '@/lib/queries';
import { Icon, Linear } from '@/components/m3';
import { EventDialog } from '@/components/plan/events';

const when = (a?: string | null, b?: string | null) => (a ? (b && b !== a ? `${a} to ${b}` : a) : 'Dates not set');

export default function Events() {
  const f = useFinance(); const s = f.s; const m = s.money; const events = useLookup('events'); const [adding, setAdding] = useState(false);
  const stmts = useQuery({ queryKey: ['statements', s.org?.id], queryFn: data.statements, enabled: f.full, staleTime: 60_000 });
  const sum = new Map((f.events.data ?? []).map((e) => [e.event_id, e]));
  const list = events.rows.filter((e) => e.year_id === s.year?.id);
  const accounts = f.totals.data?.accounts_all_time ?? [];
  const lastDone = (id: string) => (stmts.data ?? []).filter((x) => x.account_id === id && x.status !== 'open' && x.status !== 'draft').sort((a, b) => b.period_end.localeCompare(a.period_end))[0];
  return (
    <div className="stagger grid min-w-0 gap-6 [&>*]:min-w-0">
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-medium">Events, budgets and accounts</h2>{s.can('event.manage') && <button type="button" onClick={() => setAdding(true)} className="m3-state flex h-10 items-center gap-1.5 rounded-ctl bg-primary px-4 text-sm font-medium text-onprimary"><Icon name="add" size={18} />New event</button>}</div>
      {adding && <EventDialog event={null} onClose={() => setAdding(false)} />}
      <div className="flex items-start gap-3 rounded-[20px] border border-line bg-scont p-4 text-onscont"><Icon name="lightbulb" filled className="mt-0.5" /><p className="text-xs leading-relaxed"><strong>Two different things.</strong> An event budget is a limit you plan to spend within. Bank and cash accounts hold the real money. A budget never adds to or takes from an account.</p></div>

      {list.length === 0 ? <div className="rounded-[28px] border border-dashed border-line p-10 text-center text-sm text-muted">No events for {s.year?.label} yet. Use New event above. Event types (in Admin) are only categories.</div> : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">{list.map((e) => {
          const x = sum.get(e.id); const alloc = Number(x?.allocated ?? 0), spent = Number(x?.spent ?? 0), com = Number(x?.committed ?? 0), raised = Number(x?.sponsorship_received ?? 0);
          const pct = alloc > 0 ? Math.round(((spent + com) / alloc) * 100) : 0; const remaining = alloc - spent - com;
          return (
            <article key={e.id} className="grid content-between gap-4 rounded-[28px] border border-line bg-surface p-5 shadow-[var(--shadow)]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><span className="inline-block rounded-ctl-sm bg-scont px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-onscont uppercase">{e.status}</span>
                  <h3 className="mt-1.5 truncate text-base font-semibold">{e.name}</h3><p className="text-xs text-muted">{when(e.starts_on, e.ends_on)}</p></div>
                <div className="shrink-0 text-right"><span className="block text-[11px] text-muted">Left to spend</span><span className={clsx('num text-lg', remaining < 0 ? 'text-bad' : 'text-primary')}>{m.whole(remaining)}</span></div>
              </div>
              <div className="grid gap-1.5">
                <div className="flex justify-between text-xs tabular-nums"><span className="text-muted">Allocated <strong className="text-ink">{m.whole(alloc)}</strong></span><span className="font-semibold">{alloc > 0 ? `${pct}% used` : 'No allocation'}</span></div>
                <Linear pct={pct} label={`${e.name} budget used`} tone={pct > 100 ? 'bad' : pct >= 85 ? 'warn' : 'primary'} />
                <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] text-muted tabular-nums"><span>Raised {m.whole(raised)}</span><span className="text-center">Spent {m.whole(spent)}</span><span className="text-right">Committed {m.whole(com)}</span></div>
              </div>
              <Link href={`/ledger/?event=${e.id}`} className="m3-state flex h-10 items-center justify-center gap-1.5 rounded-ctl bg-pcont text-xs font-medium text-onpcont"><Icon name="receipt_long" size={18} />View event ledger</Link>
            </article>);
        })}</div>)}

      <section className="grid gap-4 rounded-[28px] border border-line bg-alt p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-base font-medium">Bank and cash accounts</h3><p className="text-xs text-muted">Where the real money is</p></div>
          <div className="text-right"><span className="block text-[11px] text-muted">Total real money</span><span className="num text-xl">{m.whole(f.cash)}</span></div></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{accounts.map((a) => { const r = lastDone(a.account_id); return (
          <div key={a.account_id} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4">
            <div className="flex min-w-0 items-center gap-3"><span className={clsx('grid h-10 w-10 shrink-0 place-items-center rounded-full', a.type === 'bank' ? 'bg-pcont text-onpcont' : 'bg-scont text-onscont')}><Icon name={a.type === 'bank' ? 'account_balance' : 'payments'} filled size={18} /></span>
              <div className="min-w-0"><div className="truncate text-xs font-semibold">{a.name}</div><div className="truncate text-[11px] text-muted">{a.type.replace(/_/g, ' ')} • {f.full ? (r ? `reconciled to ${r.period_end}` : 'not reconciled yet') : 'balance'}</div></div></div>
            <span className="num shrink-0 text-sm">{m.whole(a.balance)}</span></div>); })}</div>
      </section>
    </div>
  );
}
