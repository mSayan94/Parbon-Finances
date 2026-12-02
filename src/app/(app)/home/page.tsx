'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { monthLabel } from '@/lib/format';
import { Card, CardTitle, ErrorBox, PageTitle, Skeleton } from '@/components/ui';
import { Donut, Gauge, TrendArea } from '@/components/charts-lazy';

export default function Home() {
  const s = useSession(); const y = s.year!; const m = s.money;
  const totals = useQuery({ queryKey: ['totals', s.org?.id, y.id], queryFn: () => data.dashboardTotals(y.id), enabled: s.can('totals.read') });
  const flow = useQuery({ queryKey: ['cashflow', s.org?.id, y.id], queryFn: () => data.cashFlow(y.id), enabled: s.can('report.read') });

  if (!s.can('totals.read')) return <PageTitle title={s.orgName} sub="Welcome. Use the menu to record and review your entries." />;
  if (totals.error) return <ErrorBox error={totals.error} />;
  if (!totals.data) return <div className="grid gap-3"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>;

  const f = totals.data.fund;
  const spent = Number(f?.spent ?? 0), budget = Number(f?.budget_total ?? 0);
  const budgetPct = budget > 0 ? (spent / budget) * 100 : 0;
  const collectedPct = f && Number(f.committed) > 0 ? (Number(f.collected) / Number(f.committed)) * 100 : 0;
  const waiting = s.pending.length;

  return (
    <>
      <PageTitle title={s.orgName} sub={`${y.label}${y.status === 'closed' ? ' · closed' : ''}`} />
      <div className="hero rise p-5 sm:p-7">
        <div className="text-sm opacity-80">Closing balance</div>
        <div className="text-4xl font-extrabold tracking-tight sm:text-5xl">{m.full(f?.closing)}</div>
        <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
          <Kpi label="Collected" v={m.full(f?.collected)} /><Kpi label="Spent" v={m.full(f?.spent)} /><Kpi label="Still to collect" v={m.full(f?.pending)} />
        </div>
      </div>

      {waiting > 0 && s.can('expense.approve') && (
        <Link href="/approvals/" className="glass rise mt-4 flex items-center justify-between p-4 font-medium"><span>{waiting} waiting for your approval</span><span className="text-primary">Review →</span></Link>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" delay={60}>
          <CardTitle>Money in and out</CardTitle>
          {flow.data ? <TrendArea rows={flow.data.map((r) => ({ label: monthLabel(r.month), received: Number(r.received), paid: Number(r.paid), closing: Number(r.closing) }))}
            keys={[{ key: 'received', label: 'Received', color: 'var(--success)' }, { key: 'paid', label: 'Paid', color: 'var(--accent)' }, { key: 'closing', label: 'Balance', color: 'var(--primary)' }]}
            fmt={m.full} compact={m.compact} /> : s.can('report.read') ? <Skeleton className="h-64" /> : <p className="text-sm text-muted">Reports are not available to your role.</p>}
        </Card>
        <Card delay={120}><CardTitle>Budget used</CardTitle>
          <Gauge pct={budgetPct} label={`${m.compact(spent)} of ${m.compact(budget)}`} tone={budgetPct > 100 ? 'warn' : 'primary'} />
        </Card>
        <Card delay={180}><CardTitle>Promised vs received</CardTitle>
          <Gauge pct={collectedPct} label="collected" tone="good" />
        </Card>
        <Card delay={240}><CardTitle>Received by category</CardTitle>
          <Donut rows={totals.data.by_category.filter((c) => Number(c.received) > 0).map((c) => ({ name: c.name, value: Number(c.received) }))} fmt={m.full} />
        </Card>
        <Card delay={300}><CardTitle>Accounts</CardTitle>
          <ul className="divide-y divide-line">{totals.data.accounts_all_time.map((a) => (
            <li key={a.account_id} className="flex justify-between py-2.5 text-sm"><span>{a.name}</span><span className="font-semibold tabular-nums">{m.full(a.balance)}</span></li>))}</ul>
        </Card>
      </div>
    </>
  );
}
const Kpi = ({ label, v }: { label: string; v: string }) => <div className="rounded-2xl bg-white/15 p-3"><div className="text-xs opacity-80">{label}</div><div className="font-bold tabular-nums">{v}</div></div>;
