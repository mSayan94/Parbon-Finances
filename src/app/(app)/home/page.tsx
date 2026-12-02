'use client';
import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Share2 } from 'lucide-react';
import { data } from '@/lib/data';
import { monthLabel } from '@/lib/format';
import { shareNodeAsImage } from '@/lib/share';
import { SERIES } from '@/lib/chart-colors';
import { useToday } from '@/lib/queries';
import { Card, CardTitle, ErrorBox, Skeleton, Tabs } from '@/components/ui';
import { Bars, Donut } from '@/components/charts-lazy';
import { useToast } from '@/components/form';
import { useHome } from '@/components/home/use-home';
import { ActivityList, AlertList, AttentionList, Compare, Fold, Kpi, UseBar } from '@/components/home/sections';

type Grain = 'month' | 'quarter' | 'year';
type Split = 'category' | 'planned' | 'event';

function greeting(h: number) { return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }

export default function Home() {
  const h = useHome(); const { s } = h; const y = s.year!; const m = s.money; const today = useToday(); const toast = useToast();
  const cap = useRef<HTMLDivElement>(null); const [busy, setBusy] = useState(false);
  const [grain, setGrain] = useState<Grain>('month'); const [split, setSplit] = useState<Split>('category');
  const me = useQuery({ queryKey: ['profile', s.session?.user.id], queryFn: () => data.profile(s.session!.user.id), enabled: !!s.session, staleTime: 5 * 60_000 });
  const first = (me.data?.full_name ?? '').trim().split(/\s+/)[0] ?? '';

  const series = useMemo(() => {
    const rows = h.flow.data ?? [];
    const keyOf = (iso: string) => grain === 'month' ? iso.slice(0, 7) : grain === 'quarter' ? `${iso.slice(0, 4)}-Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1}` : y.label;
    const out = new Map<string, { label: string; received: number; paid: number }>();
    rows.forEach((r) => {
      const k = keyOf(r.month); const cur = out.get(k) ?? { label: grain === 'month' ? monthLabel(r.month) : k, received: 0, paid: 0 };
      cur.received += Number(r.received); cur.paid += Number(r.paid); out.set(k, cur);
    });
    return [...out.values()];
  }, [h.flow.data, grain, y.label]);

  if (!s.can('totals.read')) return <div><h1 className="text-xl font-bold">{s.orgName}</h1><p className="text-sm text-muted">Welcome. Use the menu to record and review your entries.</p></div>;
  if (h.totals.error) return <ErrorBox error={h.totals.error} />;
  if (!h.totals.data) return <div className="grid gap-2"><Skeleton className="h-20" /><Skeleton className="h-28" /><Skeleton className="h-48" /></div>;

  const f = h.f; const budget = Number(f?.budget_total ?? 0); const committed = Number(f?.committed ?? 0);
  const typeText = [...h.byType.entries()].map(([t, v]) => `${t} ${m.full(v)}`).join(' · ');
  const share = async () => {
    if (!cap.current) return; setBusy(true);
    try {
      const r = await shareNodeAsImage(cap.current, `${s.orgName || 'dashboard'}-${y.label}-${today}.png`.replace(/\s+/g, '-'), `${s.orgName} · ${y.label}`);
      if (r === 'downloaded') toast('Picture saved to your downloads');
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not share', 'bad'); }
    setBusy(false);
  };

  const cats = (h.budget.data ?? []).filter((b) => Number(b.actual) > 0).sort((a, b) => Number(b.actual) - Number(a.actual));
  const splitRows = split === 'category' ? cats.map((c) => ({ name: c.category, value: Number(c.actual) }))
    : split === 'planned' ? [{ name: 'Planned', value: h.plannedSum }, { name: 'Not planned', value: h.unplannedSum }].filter((r) => r.value > 0)
    : (h.events.data ?? []).filter((e) => Number(e.spent) > 0).map((e) => ({ name: e.event_name, value: Number(e.spent) }));
  const splitTotal = splitRows.reduce((a, r) => a + r.value, 0);
  const evs = (h.events.data ?? []);
  const expected = h.expected;
  const compare = h.cur && h.prev ? [
    { label: 'Income', cur: Number(h.cur.income), prev: Number(h.prev.income), goodWhenUp: true },
    { label: 'Donations', cur: Number(h.cur.donations), prev: Number(h.prev.donations), goodWhenUp: true },
    { label: 'Sponsorships', cur: Number(h.cur.sponsorships), prev: Number(h.prev.sponsorships), goodWhenUp: true },
    { label: 'Spending', cur: Number(h.cur.expenses), prev: Number(h.prev.expenses), goodWhenUp: false },
    { label: 'Net', cur: Number(h.cur.surplus), prev: Number(h.prev.surplus), goodWhenUp: true },
  ] : null;

  const links = [
    s.can('donation.record') && { href: '/receipts/new/', label: 'Donation' },
    s.can('sponsorship.record') && { href: '/receipts/sponsor-payment/', label: 'Sponsor payment' },
    s.can('expense.submit') && { href: '/expenses/new/', label: 'Expense' },
    s.can('account.transfer') && { href: '/money/', label: 'Transfer' },
    s.can('money.read_all') && { href: '/money/?tab=advances', label: 'Advances' },
    s.can('report.read') && { href: '/reports/', label: 'Reports' },
  ].filter(Boolean) as { href: string; label: string }[];

  return (
    <div ref={cap} className="grid gap-2.5 bg-bg pb-1">
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0"><h1 className="truncate text-lg font-bold leading-tight sm:text-2xl">{greeting(new Date().getHours())}{first ? `, ${first}` : ''}</h1>
          <p className="truncate text-xs text-muted">{s.orgName} · {y.label}{y.status === 'closed' ? ' (closed)' : ''} · {today}</p></div>
        <button data-no-capture onClick={share} disabled={busy} className="flex shrink-0 items-center gap-1.5 rounded-xl bg-alt px-3 py-1.5 text-sm font-semibold"><Share2 size={15} />{busy ? '…' : 'Share'}</button>
      </div>

      {h.attention.length > 0 && <Card delay={0} className="!p-2.5 sm:!p-3"><CardTitle>Needs your attention</CardTitle><AttentionList items={h.attention} fmt={m.full} /></Card>}

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3" aria-label="Key figures">
        <Kpi label="Income received" value={m.full(h.collected)} sub="Donations and sponsorships" href="/receipts/" tone="good" />
        <Kpi label="Spent" value={m.full(h.spent)} sub={h.due > 0 ? `${m.full(h.due)} billed, not paid` : 'Paid out'} href="/expenses/" />
        <Kpi label="Net" value={m.full(h.net)} sub="Received minus spent" href="/reports/?tab=ie" tone={h.net < 0 ? 'bad' : undefined} />
        <Kpi label="Cash & bank" value={m.full(h.cash)} sub={typeText || 'All accounts'} href="/money/" />
        <Kpi label="Still to collect" value={m.full(f?.pending)} sub={`Promises ${m.full(h.pledgeDue)} · Sponsors ${m.full(h.sponsorDue)}`} href="/receipts/?tab=promises" tone="warn" />
        <Kpi label="Bills to pay" value={m.full(h.due)} sub="Approved, unpaid" href="/reports/?tab=payables" tone={h.due > 0 ? 'warn' : undefined} />
      </div>

      {h.alerts.length > 0 && <Fold title={`Alerts (${h.alerts.length})`} mobileOpen delay={20}><AlertList items={h.alerts} /></Fold>}

      <Card delay={40} className="grid gap-3 sm:grid-cols-2">
        <UseBar label="Budget used" value={h.spent} max={budget} right={`${m.full(h.spent)} of ${m.full(budget)}`} href="/plan/?tab=budget" />
        <UseBar label="Promised vs received" value={h.collected} max={committed} right={`${m.full(h.collected)} of ${m.full(committed)}`} href="/receipts/?tab=promises" />
      </Card>

      {links.length > 0 && (
        <div data-no-capture className="no-scrollbar flex gap-2 overflow-x-auto" aria-label="Quick actions">
          {links.map((l) => <Link key={l.href + l.label} href={l.href} className="shrink-0 rounded-xl bg-alt px-3 py-1.5 text-sm font-semibold">{l.label}</Link>)}
        </div>)}

      {s.can('report.read') && (
        <Fold title="Received and paid" mobileOpen delay={60}
          right={<div className="flex gap-1 text-xs">{(['month', 'quarter', 'year'] as Grain[]).map((g) => <button key={g} onClick={() => setGrain(g)} aria-pressed={grain === g} className={`rounded-lg px-2 py-0.5 font-semibold ${grain === g ? 'bg-primary text-onprimary' : 'bg-alt text-muted'}`}>{g === 'month' ? 'Months' : g === 'quarter' ? 'Quarters' : 'Year'}</button>)}</div>}>
          {h.flow.data ? <Bars height={170} rows={series} keys={[{ key: 'received', label: 'Received' }, { key: 'paid', label: 'Paid' }]} fmt={m.full} compact={m.compact} /> : <Skeleton className="h-40" />}
          <p className="mt-1 text-[11px] text-muted">Money that actually moved. Promises are not counted until paid.</p>
        </Fold>)}

      {evs.length > 0 && (
        <Fold title="Events and funds" delay={80} right={<Link href="/reports/?tab=events" className="text-xs font-semibold text-primary">Details</Link>}>
          <div className="grid gap-3 sm:grid-cols-2">
            {evs.map((e) => (
              <UseBar key={e.event_id} href="/reports/?tab=events" label={e.event_name} value={Number(e.spent) + Number(e.committed)} max={Number(e.allocated)}
                right={`${m.full(Number(e.spent) + Number(e.committed))} of ${m.full(e.allocated)}`} />))}
          </div>
          <p className="mt-2 text-[11px] text-muted">An allocation is a plan for spending. It is not money held in an account.</p>
        </Fold>)}

      {(h.full || s.can('report.read')) && (
        <Fold title="Where the money goes" delay={100} mobileOpen={false}>
          <Tabs value={split} onChange={setSplit} items={[{ id: 'category', label: 'Category' }, { id: 'planned', label: 'Planned' }, { id: 'event', label: 'Event' }]} />
          {splitRows.length === 0 ? <p className="text-sm text-muted">Nothing spent yet.</p> : (
            <div className="grid grid-cols-[112px_1fr] items-center gap-3">
              <Donut height={112} legend={false} rows={splitRows} fmt={m.full} />
              <ul className="grid gap-1 text-sm">{splitRows.slice(0, 6).map((r, i) => (
                <li key={r.name} className="flex items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: SERIES[i % SERIES.length] }} />
                  <span className="min-w-0 flex-1 truncate">{r.name}</span><span className="shrink-0 text-xs tabular-nums text-muted">{m.compact(r.value)} · {splitTotal > 0 ? Math.round((r.value / splitTotal) * 100) : 0}%</span></li>))}</ul>
            </div>)}
        </Fold>)}

      <div className="grid gap-2.5 lg:grid-cols-2">
        <Fold title="Accounts" delay={120} mobileOpen right={<Link href="/money/" className="text-xs font-semibold text-primary">All</Link>}>
          <ul className="divide-y divide-line">{h.totals.data.accounts_all_time.map((a) => (
            <li key={a.account_id} className="flex justify-between py-1.5 text-sm"><span className="min-w-0 truncate">{a.name} <span className="text-[11px] text-muted">{a.type}</span></span><span className="font-semibold tabular-nums">{m.full(a.balance)}</span></li>))}</ul>
          {h.full && <p className="mt-1 text-[11px] text-muted">{h.unreconciledCount > 0 ? `${h.unreconciledCount} entries not yet matched to a bank statement.` : 'Everything is matched to a bank statement.'}</p>}
        </Fold>

        {h.full && (
          <Fold title="Still to come in" delay={140} right={<Link href="/receipts/?tab=promises" className="text-xs font-semibold text-primary">All</Link>}>
            {expected.length === 0 ? <p className="text-sm text-muted">Nothing outstanding.</p> : (
              <ul className="divide-y divide-line">{expected.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-2 py-1.5 text-sm"><div className="min-w-0"><div className="truncate font-medium">{e.name}</div>
                  <div className="text-[11px] text-muted">{e.kind} · {m.compact(e.received)} of {m.compact(e.committed)}</div></div><div className="shrink-0 font-bold tabular-nums text-warn">{m.full(e.outstanding)}</div></li>))}</ul>)}
          </Fold>)}
      </div>

      {h.full && <Fold title="Recent activity" delay={160} mobileOpen right={<Link href="/receipts/" className="text-xs font-semibold text-primary">All</Link>}><ActivityList rows={h.feed} fmt={m.full} /></Fold>}

      {compare && <Fold title={`Compared with ${h.prev?.year_label}`} delay={180}><Compare rows={compare} fmt={m.full} curLabel={y.label} prevLabel={h.prev?.year_label ?? ''} />
        <p className="mt-1 text-[11px] text-muted">{y.status === 'open' ? `${h.prev?.year_label} is a full year; ${y.label} is still running.` : ''}</p></Fold>}

      <p className="px-1 text-center text-[11px] text-muted">{s.orgName} · {y.label} · Data as of {today}{s.can('report.read') && <> · <Link href="/reports/" className="underline">Reports</Link></>}</p>
    </div>
  );
}
