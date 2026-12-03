'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useFinance } from '@/components/finance';
import { t } from '@/lib/i18n';
import { useLookup, useStatusLabel } from '@/lib/queries';
import { Chip, Icon, OField, Segmented } from '@/components/m3';
import { CategoryColumns, Donut, PALETTE } from '@/components/m3/charts';
import { useBreakpoint } from '@/lib/breakpoint';
import { StatusPill } from '@/components/ui';
import type { IconName } from '@/lib/icons';

type Mix = 'planned' | 'income'; type Kind = 'all' | 'in' | 'out' | 'unplanned';
interface Row { id: string; kind: 'in' | 'out'; title: string; party: string; event: string; category: string; date: string; amount: number; status: string; unplanned: boolean; href: string }

const Panel = ({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) => (
  <section className="min-w-0 rounded-[28px] border border-line bg-surface p-5 shadow-[var(--shadow)]"><h2 className="text-base font-medium">{title}</h2>{sub && <p className="mb-3 text-xs text-muted">{sub}</p>}<div className={sub ? '' : 'mt-3'}>{children}</div></section>
);

export default function Ledger() {
  const f = useFinance(); const s = f.s; const m = s.money; const label = useStatusLabel();
  const events = useLookup('events'); const cats = useLookup('expenseCategories'); const vendors = useLookup('vendors'); const donors = useLookup('donors'); const sponsors = useLookup('sponsors');
  const [ev, setEv] = useState(''); const [cat, setCat] = useState<string | null>(null); const [mix, setMix] = useState<Mix>('planned'); const [kind, setKind] = useState<Kind>('all'); const [q, setQ] = useState(''); const [more, setMore] = useState(1); const [allBars, setAllBars] = useState(false);
  useEffect(() => { const e = new URLSearchParams(location.search).get('event'); if (e) setEv(e); }, []);
  const bp = useBreakpoint(); const L = { phone: { top: 5, visible: 5.4, height: 190 }, tablet: { top: 6, visible: 7.4, height: 230 }, desktop: { top: 8, visible: 9.4, height: 260 }, wide: { top: 10, visible: 12.4, height: 280 } }[bp];
  const yearEvents = events.rows.filter((e) => e.year_id === s.year?.id);
  const planned = useMemo(() => new Map((f.raw.cls.data ?? []).map((c) => [c.expense_id, c])), [f.raw.cls.data]);
  const live = useMemo(() => (f.raw.exps.data ?? []).filter((e) => !['rejected', 'cancelled', 'draft'].includes(e.status)), [f.raw.exps.data]);
  const caps = useMemo(() => new Map((f.budget.data ?? []).map((b) => [b.category_id, Number(b.approved_budget)])), [f.budget.data]);

  const full = f.full;   // money.read_all; without it the database returns only the person's own entries, so the charts use the totals they may read
  const bars = useMemo(() => {
    if (!full) return (f.totals.data?.budget ?? []).map((b) => ({ id: b.category_id ?? b.category, name: b.category, a: Number(b.spent ?? b.actual ?? 0), b: 0, cap: Number(b.budget_amount ?? b.approved ?? 0) || undefined }))
      .filter((r) => r.a > 0 || (r.cap ?? 0) > 0).sort((x, y) => y.a - x.a);
    const by = new Map<string, { a: number; b: number }>();
    live.forEach((e) => { const c = planned.get(e.id); if (ev && c?.event_id !== ev) return; const x = by.get(e.category_id) ?? { a: 0, b: 0 }; if (c?.is_planned === false) x.b += Number(e.bill_amount); else x.a += Number(e.bill_amount); by.set(e.category_id, x); });
    return cats.rows.filter((c) => c.is_active || by.has(c.id)).map((c) => ({ id: c.id, name: c.name, a: by.get(c.id)?.a ?? 0, b: by.get(c.id)?.b ?? 0, cap: ev ? undefined : caps.get(c.id) })).filter((r) => r.a + r.b > 0 || (r.cap ?? 0) > 0).sort((x, y) => y.a + y.b - (x.a + x.b));
  }, [full, f.totals.data, live, planned, cats.rows, caps, ev]);
  const shownBars = allBars ? bars : bars.slice(0, L.top); const picked = cat ?? shownBars[0]?.id ?? null; const pickedBar = bars.find((b) => b.id === picked);
  const pl = bars.reduce((a, r) => a + r.a, 0), un = bars.reduce((a, r) => a + r.b, 0);
  const income = useMemo(() => {
    const rows = (f.totals.data?.by_category ?? []).filter((c) => Number(c.received) > 0).map((c) => ({ name: c.name, value: Number(c.received) }));
    const sp = (f.raw.sponsorships.data ?? []).reduce((a, x) => a + Number(x.received), 0); if (sp > 0) rows.push({ name: 'Sponsorships', value: sp });
    return rows;
  }, [f.totals.data, f.raw.sponsorships.data]);

  const rows = useMemo<Row[]>(() => {
    const spEvent = new Map((f.raw.sponsorships.data ?? []).map((x) => [x.sponsorship_id, x.event_id]));
    const spName = new Map((f.raw.sponsorships.data ?? []).map((x) => [x.sponsorship_id, x.sponsor_id]));
    const out: Row[] = live.map((e) => { const c = planned.get(e.id); return { id: `e${e.id}`, kind: 'out', title: e.description, party: vendors.name(e.vendor_id), event: events.name(c?.event_id), category: cats.name(e.category_id), date: e.bill_date, amount: Number(e.bill_amount), status: e.status, unplanned: c?.is_planned === false, href: `/expenses/view/?id=${e.id}` }; });
    (f.raw.donations.data ?? []).filter((d) => d.status !== 'void').forEach((d) => out.push({ id: `d${d.id}`, kind: 'in', title: donors.name(d.pledges?.donor_id) || d.doc_no, party: d.doc_no, event: '', category: 'Donation', date: d.received_on, amount: Number(d.amount), status: d.status, unplanned: false, href: '/receipts/' }));
    (f.raw.sponsorPays.data ?? []).filter((p) => p.status !== 'void').forEach((p) => out.push({ id: `s${p.id}`, kind: 'in', title: sponsors.name(spName.get(p.sponsorship_id)) || p.doc_no, party: p.doc_no, event: events.name(spEvent.get(p.sponsorship_id)), category: 'Sponsorship', date: p.received_on, amount: Number(p.amount), status: p.status, unplanned: false, href: '/receipts/?tab=sponsors' }));
    return out.sort((a, b) => b.date.localeCompare(a.date));
  }, [live, planned, f.raw.donations.data, f.raw.sponsorPays.data, f.raw.sponsorships.data, vendors, cats, events, donors, sponsors]);
  const evName = ev ? events.name(ev) : '';
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((r) => (!ev || r.event === evName) && (!cat || r.category === cats.name(cat)) && (kind === 'all' || (kind === 'in' && r.kind === 'in') || (kind === 'out' && r.kind === 'out') || (kind === 'unplanned' && r.unplanned))
    && (!needle || `${r.title} ${r.party} ${r.category} ${r.event}`.toLowerCase().includes(needle)));

  const showMix: Mix = full ? mix : 'income';   // planned vs unplanned needs every expense, which a limited role cannot read
  const mixRows = showMix === 'planned' ? [{ name: 'Planned', value: pl }, { name: 'Unplanned', value: un }].filter((x) => x.value > 0) : income;
  const mixColors = showMix === 'planned' ? [PALETTE[0]!, PALETTE[1]!] : PALETTE; const mixTotal = mixRows.reduce((a, x) => a + x.value, 0);

  return (
    <div className="stagger grid min-w-0 gap-6 [&>*]:min-w-0">
      <div className="grid gap-2.5">
        <div className="flex items-center justify-between"><h2 className="text-lg font-medium">Money in and out</h2>{full && <span className="text-xs text-muted">Filter by event</span>}</div>
        {!full && <p className="rounded-[20px] border border-line bg-pcont p-3 text-xs text-onpcont">{t.limitedView}</p>}
        {full && <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1"><Chip on={ev === ''} onClick={() => setEv('')}>All events</Chip>{yearEvents.map((e) => <Chip key={e.id} on={ev === e.id} onClick={() => setEv(e.id)}>{e.name}</Chip>)}</div>}
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7 2xl:col-span-8"><Panel title="Spending by category" sub={bars.length > 0 ? `Showing ${Math.min(shownBars.length, bars.length)} of ${bars.length}${bars.length > shownBars.length ? '. Swipe sideways for more' : ''}. Tap a column to see its amount and filter the ledger below.` : undefined}>
          {bars.length === 0 ? <p className="py-6 text-center text-xs text-muted">No spending {ev ? 'for this event ' : ''}yet.</p> : (
            <div className="grid gap-4">
              <div className="grid grid-cols-3 gap-2.5">{bars.slice(0, 3).map((b, i) => (
                <button key={b.id} type="button" onClick={() => setCat(cat === b.id ? null : b.id)} className={clsx('m3-state grid min-w-0 gap-1 rounded-[20px] border p-3 text-left', cat === b.id ? 'border-primary bg-pcont/50' : 'border-line bg-alt')}>
                  <span className={clsx('grid h-9 w-9 place-items-center rounded-xl', ['bg-amber text-white', 'bg-primary text-onprimary', 'bg-mauve text-white'][i])}><Icon name={(['sell', 'inventory_2', 'category'] as const)[i]!} filled size={18} /></span>
                  <span className="mt-1 truncate text-xs text-muted">{b.name}</span><span className="num text-base">{m.whole(b.a + b.b)}</span></button>))}</div>
              <CategoryColumns visible={L.visible} height={L.height} rows={shownBars.map((b) => ({ id: b.id, label: b.name, value: b.a + b.b }))} selected={picked} onPick={(id) => setCat(cat === id ? null : id)} fmt={m.whole} avg={bars.reduce((a, b) => a + b.a + b.b, 0) / bars.length} />
              {pickedBar && <p className="-mt-1 text-center text-xs text-muted"><strong className="text-ink">{pickedBar.name}</strong> · {Math.round(((pickedBar.a + pickedBar.b) / Math.max(1, bars.reduce((a, b) => a + b.a + b.b, 0))) * 100)}% of spending{full ? ` · planned ${m.whole(pickedBar.a)} · unplanned ${m.whole(pickedBar.b)}` : ''}{pickedBar.cap ? ` · budget ${m.whole(pickedBar.cap)}` : ''}</p>}
              {bars.length > L.top && <button type="button" onClick={() => setAllBars(!allBars)} className="m3-state rounded-ctl bg-pcont py-2 text-xs font-medium text-onpcont">{allBars ? `Show the top ${L.top}` : `Show all ${bars.length} categories`}</button>}
            </div>)}
        </Panel></div>
        <div className="min-w-0 lg:col-span-5 2xl:col-span-4"><Panel title="Where it comes from and goes">
          <div className="grid gap-4">{full && <Segmented block label="Breakdown" value={mix} onChange={setMix} items={[{ id: 'planned', label: 'Planned vs unplanned' }, { id: 'income', label: 'Income sources' }]} />}
            {mixRows.length === 0 ? <p className="py-8 text-center text-xs text-muted">Nothing to show yet.</p> : <>
              <Donut rows={mixRows} colors={mixColors} label={showMix === 'planned' ? 'Total spent' : 'Total income'} total={m.whole(mixTotal)} />
              <ul className="grid grid-cols-2 gap-2 text-[11px]">{mixRows.map((x, i) => <li key={x.name} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-alt p-2.5"><span className="flex min-w-0 items-center gap-1.5 font-medium"><i className="h-2 w-2 shrink-0 rounded-full" style={{ background: mixColors[i % mixColors.length] }} /><span>{x.name} ({Math.round((x.value / mixTotal) * 100)}%)</span></span><strong className="tabular-nums">{m.whole(x.value)}</strong></li>)}</ul></>}
          </div>
        </Panel></div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {[{ icon: 'savings' as IconName, tone: 'bg-scont text-onscont', t: 'Expected contributions', v: f.pledgeDue + f.sponsorDue, note: 'Promised, still to arrive', href: '/receipts/?tab=promises' }, { icon: 'receipt_long' as IconName, tone: 'bg-tcont text-ontcont', t: 'Approved unpaid bills', v: f.due, note: 'Owed to vendors', href: '/reports/?tab=payables' }].map((c) => (
          <Link key={c.t} href={c.href} className="m3-state flex items-center gap-4 rounded-[20px] border border-line bg-surface p-4 shadow-[var(--shadow)]"><span className={clsx('grid h-11 w-11 shrink-0 place-items-center rounded-full', c.tone)}><Icon name={c.icon} filled /></span>
            <div className="min-w-0"><div className="text-xs font-medium text-muted">{c.t}</div><div className="num text-xl">{m.whole(c.v)}</div><div className="text-[11px] text-muted">{c.note}</div></div></Link>))}
      </div>

      <section className="overflow-hidden rounded-[28px] border border-line bg-surface shadow-[var(--shadow)]">
        <div className="grid gap-3 border-b border-line p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-medium">Ledger ({shown.length})</h2>
            {cat && <button type="button" onClick={() => setCat(null)} className="m3-state flex h-7 items-center gap-1 rounded-lg bg-pcont px-2.5 text-xs font-medium text-onpcont">{cats.name(cat)}<Icon name="close" size={14} /></button>}</div>
          <OField label="Search donor, vendor or item" value={q} onChange={(v) => { setQ(v); setMore(1); }} />
          <div className="flex flex-wrap gap-2">{([['all', 'All'], ['in', 'Income'], ['out', 'Expenses'], ['unplanned', 'Unplanned']] as [Kind, string][]).map(([k, l]) => <Chip key={k} on={kind === k} onClick={() => { setKind(k); setMore(1); }}>{l}</Chip>)}</div>
        </div>
        {shown.length === 0 ? <p className="p-10 text-center text-xs text-muted">No matching entries.</p> : (
          <>
            <div role="row" className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_7rem_7rem_9rem] gap-4 border-b border-line bg-alt px-5 py-2 text-[11px] font-semibold tracking-wider text-muted uppercase lg:grid"><span>Entry</span><span>Category</span><span>Event</span><span>Date</span><span>Status</span><span className="text-right">Amount</span></div>
            <ul className="divide-y divide-line/70">{shown.slice(0, more * 20).map((r) => (
              <li key={r.id}><Link href={r.href} className="m3-state block px-5 py-3.5">
                <div className="flex items-center justify-between gap-3 lg:hidden"><div className="flex min-w-0 items-center gap-3.5"><span className={clsx('grid h-10 w-10 shrink-0 place-items-center rounded-full', r.kind === 'in' ? 'bg-pcont text-onpcont' : r.unplanned ? 'bg-tcont text-ontcont' : 'bg-oat text-ink')}><Icon name={r.kind === 'in' ? 'south_west' : r.unplanned ? 'warning' : 'receipt'} filled size={18} /></span>
                <div className="min-w-0"><div className="flex items-center gap-2"><span className="truncate text-sm font-medium">{r.title}</span>{r.unplanned && <span className="shrink-0 rounded-ctl-sm bg-tcont px-2 text-[10px] font-semibold text-ontcont">Unplanned</span>}</div>
                  <div className="mt-0.5 truncate text-xs text-muted">{[r.party, r.event, r.category].filter(Boolean).join(' • ')}</div></div></div>
              <div className="flex shrink-0 flex-col items-end gap-1"><span className={clsx('num text-sm', r.kind === 'in' && 'text-good')}>{r.kind === 'in' ? '+' : '−'}{m.full(r.amount)}</span><span className="flex items-center gap-1.5 text-[11px] text-muted">{r.date}<StatusPill status={r.status} label={label(r.status)} /></span></div>
            </div>
                <div className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_7rem_7rem_9rem] items-center gap-4 lg:grid">
                  <div className="flex min-w-0 items-center gap-3"><span className={clsx('grid h-9 w-9 shrink-0 place-items-center rounded-full', r.kind === 'in' ? 'bg-pcont text-onpcont' : r.unplanned ? 'bg-tcont text-ontcont' : 'bg-oat text-ink')}><Icon name={r.kind === 'in' ? 'south_west' : r.unplanned ? 'warning' : 'receipt'} filled size={16} /></span>
                    <div className="min-w-0"><div className="flex items-center gap-2"><span className="truncate text-sm font-medium">{r.title}</span>{r.unplanned && <span className="shrink-0 rounded-ctl-sm bg-tcont px-2 text-[10px] font-semibold text-ontcont">Unplanned</span>}</div><div className="truncate text-xs text-muted">{r.party}</div></div></div>
                  <span className="truncate text-sm text-muted">{r.category}</span><span className="truncate text-sm text-muted">{r.event || '–'}</span><span className="text-sm text-muted tabular-nums">{r.date}</span>
                  <span><StatusPill status={r.status} label={label(r.status)} /></span><span className={clsx('num text-right text-sm', r.kind === 'in' && 'text-good')}>{r.kind === 'in' ? '+' : '−'}{m.full(r.amount)}</span>
                </div>
              </Link></li>))}</ul>
          </>)}
        {shown.length > more * 20 && <button type="button" onClick={() => setMore(more + 1)} className="m3-state w-full border-t border-line py-3 text-xs font-semibold text-primary">Show more</button>}
      </section>
    </div>
  );
}
