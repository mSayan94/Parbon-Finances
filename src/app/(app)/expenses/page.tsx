'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { catPath, useLookup, useStatusLabel } from '@/lib/queries';
import { EntityManager } from '@/components/directory';
import { Card, Empty, ErrorBox, PageTitle, Pill, SearchBox, Skeleton, Stat, StatusPill } from '@/components/ui';
import { useShell } from '@/components/shell';

const FILTERS = [{ id: 'all', label: 'All' }, { id: 'review', label: 'Waiting for review' }, { id: 'topay', label: 'Still to pay' }, { id: 'paid', label: 'Paid' }] as const;
type Filter = (typeof FILTERS)[number]['id'];
/** Bills, reimbursement claims and direct vendor payments that someone still has to approve, verify or correct. */
const WAITING = ['submitted', 'pending_verification', 'returned'];

function ExpenseList() {
  const s = useSession(); const shell = useShell();
  const m = s.money;
  const label = useStatusLabel();
  const y = s.year!.id;
  const org = s.org!.id;
  const [filter, setFilter] = useState<Filter>('all');
  useEffect(() => { const f = new URLSearchParams(location.search).get('filter'); const hit = FILTERS.find((x) => x.id === f); if (hit) setFilter(hit.id); }, []);
  const [q, setQ] = useState('');
  const [vendorsOpen, setVendorsOpen] = useState(false);
  const vendors = useLookup('vendors');
  const cats = useLookup('expenseCategories');
  const list = useQuery({ queryKey: ['expenses', org, y], queryFn: () => data.expenses(y) });
  const pay = useQuery({ queryKey: ['payables', org, y], queryFn: () => data.payables(y) });
  const flags = useQuery({ queryKey: ['flags', org, y], queryFn: () => data.flags(y), enabled: s.can('money.read_all') });
  const dueBy = useMemo(() => new Map((pay.data ?? []).map((p) => [p.expense_id, p])), [pay.data]);
  const flagBy = useMemo(() => {
    const mp = new Map<string, string[]>();
    (flags.data ?? []).forEach((f) => mp.set(f.record_id, [...(mp.get(f.record_id) ?? []), f.flag]));
    return mp;
  }, [flags.data]);
  const needle = q.trim().toLowerCase();
  const matches = (e: { status: string; id: string }) => filter === 'all' || (filter === 'review' && WAITING.includes(e.status)) || (filter === 'paid' && e.status === 'paid') || (filter === 'topay' && e.status === 'approved' && Number(dueBy.get(e.id)?.due ?? 0) > 0);
  const rows = (list.data ?? []).filter((e) => matches(e)
    && (!needle || [e.doc_no, e.description, vendors.name(e.vendor_id), catPath(cats, e.category_id), e.invoice_no ?? ''].join(' ').toLowerCase().includes(needle)));
  const live = (list.data ?? []).filter((e) => !['rejected', 'cancelled', 'draft'].includes(e.status));
  const total = live.reduce((a, e) => a + Number(e.bill_amount), 0);
  const due = live.reduce((a, e) => a + Number(dueBy.get(e.id)?.due ?? 0), 0);

  return (
    <>
      <PageTitle title="Spending" sub={s.year?.label} right={<div className="flex gap-2">{s.can('vendor.write') && <button onClick={() => setVendorsOpen(true)} className="rounded-2xl bg-alt px-4 py-2.5 text-sm font-semibold">Vendors</button>}{s.can('expense.submit') && <button onClick={() => shell.openLog('expense')} className="rounded-2xl bg-primary px-4 py-2.5 text-sm font-semibold text-onprimary shadow-[var(--glow)]">+ Record expense</button>}</div>} />
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Stat label="Bills" value={String(live.length)} />
        <Stat label="Total billed" value={m.full(total)} />
        <Stat label="Left to pay" value={m.full(due)} tone="warn" />
      </div>
      <div className="no-scrollbar mb-3 flex gap-2 overflow-x-auto">
        {FILTERS.map((f) => (
          <button key={f.id} onClick={() => setFilter(f.id)} className={`shrink-0 rounded-ctl-sm px-3.5 py-1.5 text-sm font-medium ${filter === f.id ? 'bg-primary text-onprimary' : 'bg-alt text-muted'}`}>{f.label}</button>
        ))}
      </div>
      <div className="mb-3"><SearchBox value={q} onChange={setQ} placeholder="Search bills, vendors, categories" /></div>
      {list.error ? <ErrorBox error={list.error} /> : !list.data ? <Skeleton className="h-48" /> : rows.length === 0 ? <Empty title="No expenses here" hint="Try another filter." /> : (
        <Card className="divide-y divide-line !p-0">
          {rows.map((e) => {
            const d = dueBy.get(e.id);
            const fl = flagBy.get(e.id) ?? [];
            return (
              <Link key={e.id} href={`/expenses/view/?id=${e.id}`} className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <div className="truncate font-semibold">{e.description}</div>
                  <div className="truncate text-xs text-muted">{e.doc_no} · {vendors.name(e.vendor_id)} · {catPath(cats, e.category_id)} · {e.bill_date}</div>
                  <div className="mt-1 flex flex-wrap gap-1">{e.expense_kind === 'reimbursement' && <Pill>Reimbursement</Pill>}{e.expense_kind === 'd2v' && e.d2v_paid_on && <Pill>Paid from committee funds</Pill>}{e.paid_by_sponsor_id && <Pill>Paid by sponsor</Pill>}{e.unbudgeted && <Pill tone="warn">Not budgeted</Pill>}{fl.map((f) => <Pill key={f} tone="bad">{f.replace(/_/g, ' ')}</Pill>)}</div>
                </div>
                <div className="text-right">
                  <div className="font-bold tabular-nums">{m.full(e.bill_amount)}</div>
                  {d && Number(d.due) > 0 && !['rejected', 'cancelled'].includes(e.status) && <div className="text-xs text-warn">{Number(d.paid) > 0 ? `${m.full(d.paid)} paid · ` : ''}{m.full(d.due)} left to pay</div>}
                  <StatusPill status={e.status} label={label(e.status)} />
                </div>
              </Link>
            );
          })}
        </Card>
      )}
    {vendorsOpen && <EntityManager kind="vendor" onClose={() => setVendorsOpen(false)} />}
    </>
  );
}

/** Spending: one list of every bill, reimbursement claim and direct vendor payment. Each opens as a bill with its payments, claims and proof. */
export default function Spending() { return <ExpenseList />; }
