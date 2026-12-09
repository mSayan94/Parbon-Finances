'use client';
import { t } from '@/lib/i18n';
import { type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { monthLabel } from '@/lib/format';
import { downloadCsv } from '@/lib/csv';
import { useLookup, useTab, useToday } from '@/lib/queries';
import { Card, CardTitle, Empty, ErrorBox, PageTitle, Pill, Skeleton, Stat } from '@/components/ui';
import { Bars, Donut, TrendArea } from '@/components/charts-lazy';
import { DateInput } from '@/components/form';
import { useState } from 'react';

// Balance sheet and trial balance are accounting views; the treasurer chose to hide them from the menu (the data stays).
// The ten agreed reports come first; the rest stay available under More.
const AGREED = ['ie', 'donations', 'sponsorships', 'expenses', 'budget', 'bank', 'donors', 'volunteers', 'outstanding', 'reimb'] as const;
const MORE = ['cash', 'events', 'payables', 'restricted', 'yoy', 'flags', 'integrity'] as const;
const TABS = [...AGREED, ...MORE] as const;
type Tab = (typeof TABS)[number] | 'bs' | 'tb' | 'liability';
/** Report tabs that read one database function; the value is its report code. */
const CODES: Partial<Record<Tab, string>> = { donations: 'donations', sponsorships: 'sponsorships', expenses: 'expenses', budget: 'activity_budget', bank: 'bank_cash', donors: 'donors', outstanding: 'outstanding', reimb: 'reimbursements' };
const NAMES: Record<Tab, string> = { donations: 'Donation collection', sponsorships: 'Sponsorships', expenses: 'Expenses', budget: 'Budget vs actual', bank: 'Bank & Cash', donors: 'Donor-wise', outstanding: 'Outstanding commitments', reimb: 'Reimbursements & payments due', cash: 'Cash flow', ie: 'Income & expenditure statement', bs: 'Balance sheet', events: 'By event', payables: 'Payables', restricted: 'Restricted funds', yoy: 'Year on year', liability: 'Reimbursements owed', flags: 'Exceptions', volunteers: 'Volunteer activity', tb: 'Trial balance', integrity: 'Books check' };

function Table({ head, rows, foot, right = [] }: { head: string[]; rows: ReactNode[][]; foot?: ReactNode[]; right?: number[] }) {
  const al = (i: number) => (right.includes(i) ? 'text-right tabular-nums' : 'text-left');
  return (
    <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-line text-xs text-muted">{head.map((h, i) => <th key={`${h}-${i}`} className={`py-2 pr-3 font-medium ${al(i)}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-line/60">{r.map((c, j) => <td key={j} className={`py-2 pr-3 ${al(j)}`}>{c}</td>)}</tr>)}</tbody>
      {foot && <tfoot><tr className="font-bold">{foot.map((c, j) => <td key={j} className={`py-2 pr-3 ${al(j)}`}>{c}</td>)}</tr></tfoot>}</table></div>
  );
}
// MVP: reports leave as PDF through the print dialog. CSV is deferred (the callers still pass onCsv; it is ignored).
// Saving as PDF is for the Treasurer and Auditors who hold report.download.
const Actions = (_props: { onCsv?: () => void }) => { const s = useSession(); return !s.can('report.download') ? null : (
  <div className="no-print flex gap-2">
    <button onClick={() => window.print()} className="flex items-center gap-1 rounded-xl bg-alt px-3 py-1.5 text-sm font-medium"><Printer size={14} />Save as PDF</button></div>
); };

/** One of the agreed reports: columns come from the rows; numbers are money, with a total row. */
function CodedReport({ code, title }: { code: string; title: string }) {
  const s = useSession(); const m = s.money; const y = s.year!;
  const q = useQuery({ queryKey: ['rep-coded', s.org?.id, code, y.id], queryFn: () => data.reportData(code, y.id) });
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Skeleton className="h-40" />;
  const rows = q.data; const cols = rows.length ? Object.keys(rows[0]!) : [];
  const num = cols.filter((c) => rows.some((r) => typeof r[c] === 'number'));
  const total = (c: string) => rows.reduce((a, r) => a + Number(r[c] ?? 0), 0);
  return (
    <Card><CardTitle right={<Actions />}>{title}</CardTitle>
      {rows.length === 0 ? <p className="text-sm text-muted">Nothing to show.</p> :
        <Table head={cols.map((c) => c.replace(/_/g, ' '))} right={cols.flatMap((c, i) => (num.includes(c) ? [i] : []))}
          rows={rows.map((r) => cols.map((c) => (num.includes(c) ? m.full(Number(r[c] ?? 0)) : c === 'kind' ? String(r[c] ?? '').replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase()) : String(r[c] ?? '—'))))}
          foot={rows.length > 1 && num.length ? cols.map((c, i) => (i === 0 ? 'Total' : num.includes(c) ? m.full(total(c)) : '')) : undefined} />}</Card>
  );
}

/** The exceptions list grouped by type, ten rows each until opened up. Labels are wording; the rows come from the database. */
function FlagGroups({ rows }: { rows: Record<string, unknown>[] }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const groups = new Map<string, Record<string, unknown>[]>(); rows.forEach((r) => { const k = String(r.flag ?? ''); groups.set(k, [...(groups.get(k) ?? []), r]); });
  return (
    <div className="grid gap-5">{[...groups.entries()].map(([flag, list]) => (
      <section key={flag}><h3 className="mb-1 flex items-center justify-between text-sm font-semibold">{t.flags.labels[flag] ?? flag.replace(/_/g, ' ')}<span className="num text-xs text-muted">{list.length}</span></h3>
        <ul className="divide-y divide-line/60 text-sm">{(open[flag] ? list : list.slice(0, 10)).map((r, i) => <li key={i} className="flex justify-between gap-3 py-1.5"><span className="truncate">{String(r.doc_no ?? '') || String(r.detail ?? '')}</span>{r.doc_no ? <span className="truncate text-xs text-muted">{String(r.detail ?? '')}</span> : null}</li>)}</ul>
        {list.length > 10 && <button type="button" className="mt-1 text-xs font-semibold text-primary" onClick={() => setOpen({ ...open, [flag]: !open[flag] })}>{open[flag] ? t.flags.showLess : t.flags.showAll}</button>}</section>))}</div>
  );
}

export default function Reports() {
  const s = useSession(); const [tab, setTab] = useTab<Tab>('ie', TABS); const m = s.money; const y = s.year!; const org = s.org!.id; const today = useToday(); const members = useLookup('members'); const [asOf, setAsOf] = useState(today);
  const run = <T,>(key: string, fn: () => Promise<T>, enabled = true) => useQuery({ queryKey: ['rep', org, key, y.id], queryFn: fn, enabled: enabled && tab === (key as Tab) }); // eslint-disable-line react-hooks/rules-of-hooks
  const cash = run('cash', () => data.cashFlow(y.id)); const ie = run('ie', () => data.incomeExpenditure(y.id)); const bs = useQuery({ queryKey: ['rep', org, 'bs', asOf], queryFn: () => data.balanceSheet(asOf), enabled: tab === 'bs' });
  const ev = run('events', () => data.eventSummary(y.id)); const pay = run('payables', () => data.payablesReport(y.id)); const rf = run('restricted', data.restricted);
  const liab = run('liability', data.reimbursementLiability); const flg = run('flags', () => data.flagsAll(y.id)); const vol = run('volunteers', () => data.volunteerActivity(y.id)); const yoy = run('yoy', data.yearOnYear); const tb = run('tb', data.trialBalance); const ig = run('integrity', data.booksIntegrity);
  if (!s.can('report.read')) return <PageTitle title="Reports" sub="You do not have permission to view reports." />;
  const err = [cash, ie, bs, ev, pay, rf, yoy, tb, ig, liab, flg, vol].find((q) => q.error)?.error;

  return (
    <>
      <PageTitle title="Reports" sub={tab === 'bs' ? undefined : y.label} right={tab === 'bs' ? <DateInput aria-label="As of" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="!w-auto" /> : undefined} />
      <div role="tablist" className="no-scrollbar no-print mb-1 flex gap-2 overflow-x-auto">{AGREED.map((t) => (
        <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`shrink-0 rounded-ctl-sm px-3.5 py-1.5 text-sm font-medium ${tab === t ? 'bg-primary text-onprimary' : 'bg-alt text-muted'}`}>{NAMES[t]}</button>))}</div>
      <div role="tablist" aria-label="More reports" className="no-scrollbar no-print mb-4 flex items-center gap-2 overflow-x-auto"><span className="shrink-0 text-xs text-muted">More</span>{MORE.map((t) => (
        <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`shrink-0 rounded-ctl-sm px-3 py-1 text-xs font-medium ${tab === t ? 'bg-primary text-onprimary' : 'bg-alt text-muted'}`}>{NAMES[t]}</button>))}</div>
      {CODES[tab] && <CodedReport code={CODES[tab]!} title={NAMES[tab]} />}
      {err ? <ErrorBox error={err} /> : null}

      {tab === 'cash' && (!cash.data ? <Skeleton className="h-64" /> : cash.data.length === 0 ? <Empty title="No cash movements yet" /> : <>
        <Card className="mb-4"><CardTitle right={<Actions onCsv={() => downloadCsv('cash-flow.csv', ['Month', 'Received', 'Paid', 'Net', 'Closing'], cash.data!.map((r) => [r.month.slice(0, 7), r.received, r.paid, r.net, r.closing]))} />}>Cash flow</CardTitle>
          <TrendArea rows={cash.data.map((r) => ({ label: monthLabel(r.month), received: Number(r.received), paid: Number(r.paid), closing: Number(r.closing) }))} keys={[{ key: 'received', label: 'Received', color: 'var(--success)' }, { key: 'paid', label: 'Paid', color: 'var(--accent)' }, { key: 'closing', label: 'Balance', color: 'var(--primary)' }]} fmt={m.full} compact={m.compact} /></Card>
        <Card><Table head={['Month', 'Received', 'Paid', 'Net', 'Closing']} right={[1, 2, 3, 4]} rows={cash.data.map((r) => [monthLabel(r.month), m.full(r.received), m.full(r.paid), m.full(r.net), m.full(r.closing)])} /></Card></>)}

      {tab === 'ie' && (!ie.data ? <Skeleton className="h-64" /> : (() => {
        const inc = ie.data.filter((r) => r.type === 'income'); const exp = ie.data.filter((r) => r.type === 'expense'); const ti = inc.reduce((a, r) => a + Number(r.amount), 0); const te = exp.reduce((a, r) => a + Number(r.amount), 0);
        return <><div className="mb-4 grid grid-cols-3 gap-3"><Stat label="Income" value={m.full(ti)} tone="good" /><Stat label="Expenditure" value={m.full(te)} /><Stat label={ti - te >= 0 ? 'Surplus' : 'Deficit'} value={m.full(Math.abs(ti - te))} tone={ti - te >= 0 ? 'good' : 'bad'} /></div>
          <div className="grid gap-4 lg:grid-cols-2"><Card><CardTitle right={<Actions onCsv={() => downloadCsv('income-expenditure.csv', ['Type', 'Code', 'Name', 'Amount'], ie.data!.map((r) => [r.type, r.code, r.name, r.amount]))} />}>Spending by head</CardTitle><Donut rows={exp.filter((r) => Number(r.amount) > 0).map((r) => ({ name: r.name, value: Number(r.amount) }))} fmt={m.full} /></Card>
            <Card><Table head={['Income', '']} right={[1]} rows={inc.map((r) => [r.name, m.full(r.amount)])} foot={['Total income', m.full(ti)]} /><div className="h-4" /><Table head={['Expenditure', '']} right={[1]} rows={exp.map((r) => [r.name, m.full(r.amount)])} foot={['Total expenditure', m.full(te)]} /></Card></div></>;
      })())}

      {tab === 'bs' && (!bs.data ? <Skeleton className="h-64" /> : <Card><CardTitle right={<Actions onCsv={() => downloadCsv('balance-sheet.csv', ['Section', 'Code', 'Name', 'Amount'], bs.data!.map((r) => [r.section, r.code, r.name, r.amount]))} />}>As of {asOf}</CardTitle>
        {[...new Set(bs.data.map((r) => r.section))].map((sec) => <div key={sec} className="mb-4"><Table head={[sec.replace(/_/g, ' '), '']} right={[1]} rows={bs.data!.filter((r) => r.section === sec).map((r) => [r.name, m.full(r.amount)])} foot={['Total', m.full(bs.data!.filter((r) => r.section === sec).reduce((a, r) => a + Number(r.amount), 0))]} /></div>)}</Card>)}

      {tab === 'events' && (!ev.data ? <Skeleton className="h-64" /> : ev.data.length === 0 ? <Empty title="No events this year" /> : <>
        <Card className="mb-4"><CardTitle right={<Actions onCsv={() => downloadCsv('by-event.csv', ['Event', 'Allocated', 'Sponsorship received', 'Spent', 'Committed'], ev.data!.map((r) => [r.event_name, r.allocated, r.sponsorship_received, r.spent, r.committed]))} />}>Allocated and spent</CardTitle>
          <Bars rows={ev.data.map((r) => ({ label: r.event_name, allocated: Number(r.allocated), spent: Number(r.spent), sponsorship: Number(r.sponsorship_received) }))} keys={[{ key: 'allocated', label: 'Allocated' }, { key: 'spent', label: 'Spent' }, { key: 'sponsorship', label: 'Sponsorship received' }]} fmt={m.full} compact={m.compact} /></Card>
        <Card><Table head={['Event', 'Allocated', 'Sponsors paid', 'Spent', 'Billed, unpaid']} right={[1, 2, 3, 4]} rows={ev.data.map((r) => [r.event_name, m.full(r.allocated), m.full(r.sponsorship_received), m.full(r.spent), m.full(r.committed)])} /></Card></>)}

      {tab === 'payables' && (!pay.data ? <Skeleton className="h-64" /> : pay.data.length === 0 ? <Empty title="Nothing is owed" hint="Every approved bill is paid." /> :
        <Card><CardTitle right={<Actions onCsv={() => downloadCsv('payables.csv', ['Bill', 'Vendor', 'Description', 'Bill date', 'Amount', 'Paid', 'Due'], pay.data!.map((r) => [r.doc_no, r.vendor, r.description, r.bill_date, r.bill_amount, r.paid, r.due]))} />}>Owed to vendors</CardTitle>
          <Table head={['Bill', 'Vendor', 'Date', 'Amount', 'Paid', 'Due']} right={[3, 4, 5]} rows={pay.data.map((r) => [r.doc_no, r.vendor, r.bill_date, m.full(r.bill_amount), m.full(r.paid), m.full(r.due)])} foot={['Total', '', '', '', '', m.full(pay.data.reduce((a, r) => a + Number(r.due), 0))]} /></Card>)}

      {tab === 'restricted' && (!rf.data ? <Skeleton className="h-64" /> : rf.data.length === 0 ? <Empty title="No restricted funds" /> :
        <Card><CardTitle right={<Actions onCsv={() => downloadCsv('restricted-funds.csv', ['Fund', 'Received', 'Allocated', 'Spent', 'Balance'], rf.data!.map((r) => [r.name, r.received, r.allocated, r.spent, r.balance]))} />}>Restricted funds</CardTitle>
          <Table head={['Fund', 'Received', 'Allocated', 'Spent', 'Balance']} right={[1, 2, 3, 4]} rows={rf.data.map((r) => [r.name, m.full(r.received), m.full(r.allocated), m.full(r.spent), <span key="b" className={Number(r.balance) < 0 ? 'text-bad' : ''}>{m.full(r.balance)}</span>])} /></Card>)}

      {tab === 'yoy' && (!yoy.data ? <Skeleton className="h-64" /> : yoy.data.length === 0 ? <Empty title="No years to compare" /> : <>
        <Card className="mb-4"><CardTitle right={<Actions onCsv={() => downloadCsv('year-on-year.csv', ['Year', 'Donations', 'Sponsorships', 'Income', 'Expenses', 'Surplus'], yoy.data!.map((r) => [r.year_label, r.donations, r.sponsorships, r.income, r.expenses, r.surplus]))} />}>Year on year</CardTitle>
          <Bars rows={[...yoy.data].sort((a, b) => a.start_date.localeCompare(b.start_date)).map((r) => ({ label: r.year_label, income: Number(r.income), expenses: Number(r.expenses), surplus: Number(r.surplus) }))} keys={[{ key: 'income', label: 'Income' }, { key: 'expenses', label: 'Expenses' }, { key: 'surplus', label: 'Surplus' }]} fmt={m.full} compact={m.compact} /></Card>
        <Card><Table head={['Year', 'Donations', 'Sponsorships', 'Income', 'Expenses', 'Surplus']} right={[1, 2, 3, 4, 5]} rows={yoy.data.map((r) => [r.year_label, m.full(r.donations), m.full(r.sponsorships), m.full(r.income), m.full(r.expenses), m.full(r.surplus)])} /></Card></>)}

      {tab === 'tb' && (!tb.data ? <Skeleton className="h-64" /> : <Card><CardTitle right={<Actions onCsv={() => downloadCsv('trial-balance.csv', ['Code', 'Name', 'Type', 'Debit', 'Credit'], tb.data!.map((r) => [r.code, r.name, r.type, r.debit_total, r.credit_total]))} />}>Trial balance</CardTitle>
        <Table head={['Code', 'Account', 'Debit', 'Credit']} right={[2, 3]} rows={tb.data.map((r) => [r.code, r.name, m.full(r.debit_total), m.full(r.credit_total)])}
          foot={['', 'Total', m.full(tb.data.reduce((a, r) => a + Number(r.debit_total), 0)), m.full(tb.data.reduce((a, r) => a + Number(r.credit_total), 0))]} /></Card>)}

      {(tab === 'liability' || tab === 'flags') && (() => { const q = tab === 'liability' ? liab : flg; const rows = (q.data ?? []) as Record<string, unknown>[];
        if (!q.data) return <Skeleton className="h-40" />; const cols = rows[0] ? Object.keys(rows[0]!).filter((k) => !k.endsWith('_id') && k !== 'organisation_id') : [];
        return <Card><CardTitle right={<Actions onCsv={() => downloadCsv(`${tab}.csv`, cols, rows.map((r) => cols.map((c) => String(r[c] ?? ''))))} />}>{NAMES[tab]}</CardTitle>
          {rows.length === 0 ? <p className="text-sm text-muted">Nothing to show.</p> : tab === 'flags' ? <FlagGroups rows={rows} /> : <Table head={cols.map((c) => c.replace(/_/g, ' '))} rows={rows.map((r) => cols.map((c) => (typeof r[c] === 'number' ? m.full(r[c] as number) : String(r[c] ?? ''))))} />}</Card>; })()}
      {tab === 'volunteers' && (!vol.data ? <Skeleton className="h-40" /> : <Card><CardTitle right={<Actions onCsv={() => downloadCsv('volunteer-activity.csv', ['Person', 'Donations', 'Donations amount', 'Validated', 'Pending', 'Expenses', 'Expenses amount'], vol.data!.map((r) => [members.name(r.user_id), r.donations, r.donations_amount, r.validated, r.pending, r.expenses, r.expenses_amount]))} />}>{NAMES.volunteers}</CardTitle>
        <Table head={['Person', 'Donations', 'Amount', 'Validated', 'Pending', 'Expenses', 'Amount']} right={[1, 2, 3, 4, 5, 6]} rows={vol.data.map((r) => [members.name(r.user_id), r.donations, m.full(r.donations_amount), r.validated, r.pending, r.expenses, m.full(r.expenses_amount)])} /></Card>)}

      {tab === 'integrity' && (!ig.data ? <Skeleton className="h-40" /> : <Card><CardTitle>Do the books add up?</CardTitle><p className="mb-3 text-sm text-muted">Checks that the ledger agrees with the cash book. All should pass.</p>
        <ul className="divide-y divide-line">{ig.data.map((r, i) => <li key={i} className="flex items-center justify-between py-2 text-sm"><span>{r.check_code.replace(/_/g, ' ')}{r.subject ? ` · ${r.subject}` : ''}</span><Pill tone={r.ok ? 'good' : 'bad'}>{r.ok ? 'OK' : 'Check'}</Pill></li>)}</ul></Card>)}
    </>
  );
}
