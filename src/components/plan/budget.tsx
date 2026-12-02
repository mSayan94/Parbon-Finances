'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup } from '@/lib/queries';
import { Card, CardTitle, Empty, Pill, Skeleton, Stat } from '@/components/ui';
import { Bars } from '@/components/charts-lazy';
import { Button, Field, Modal, MoneyInput, Select, TextInput, useAction } from '@/components/form';

export function Budget() {
  const s = useSession(); const m = s.money; const y = s.year!.id; const org = s.org!.id; const cats = useLookup('expenseCategories');
  const pos = useQuery({ queryKey: ['budgetpos', org, y], queryFn: () => data.budgetPosition(y) });
  const lines = useQuery({ queryKey: ['budgetlines', org, y], queryFn: () => data.budgetLines(y) });
  const [dlg, setDlg] = useState<null | { category?: string }>(null);
  const approve = useAction((id: string) => data.approveBudgetLine(id), 'Budget approved');
  const lineBy = new Map((lines.data ?? []).map((l) => [l.category_id, l]));
  if (!pos.data || !lines.data) return <Skeleton className="h-48" />;
  const tot = pos.data.reduce((a, p) => ({ b: a.b + Number(p.approved_budget), act: a.act + Number(p.actual), c: a.c + Number(p.committed) }), { b: 0, act: 0, c: 0 });
  const chart = pos.data.filter((p) => Number(p.approved_budget) > 0 || Number(p.actual) > 0).map((p) => ({ label: p.category, budget: Number(p.approved_budget), spent: Number(p.actual) + Number(p.committed) }));
  const unapproved = lines.data.filter((l) => !l.approved_at);
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4"><Stat label="Approved budget" value={m.full(tot.b)} /><Stat label="Spent" value={m.full(tot.act)} /><Stat label="Committed (billed, unpaid)" value={m.full(tot.c)} tone="warn" /><Stat label="Available" value={m.full(tot.b - tot.act - tot.c)} tone={tot.b - tot.act - tot.c < 0 ? 'bad' : 'good'} /></div>
      {chart.length > 0 && <Card className="mb-4"><CardTitle>Budget and spending by category</CardTitle><Bars rows={chart} keys={[{ key: 'budget', label: 'Budget' }, { key: 'spent', label: 'Spent + committed' }]} fmt={m.full} compact={m.compact} /></Card>}
      <div className="mb-3 flex justify-between"><h2 className="font-semibold">By category</h2>{s.can('budget.manage') && <Button onClick={() => setDlg({})}>Set a budget</Button>}</div>
      {pos.data.length === 0 ? <Empty title="No budget yet" hint="Set an amount for each expense category." /> : <div className="grid gap-3 md:grid-cols-2">{pos.data.map((p) => {
        const u = Number(p.utilisation ?? 0); const l = lineBy.get(p.category_id);
        return (
          <Card key={p.category_id}><div className="flex items-start justify-between"><div className="font-semibold">{p.category}</div>{l && !l.approved_at && <Pill tone="warn">Awaiting approval</Pill>}</div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-alt"><div className={`h-full ${u > 1 ? 'bg-bad' : u > 0.75 ? 'bg-warn' : 'bg-primary'}`} style={{ width: `${Math.min(u * 100, 100)}%` }} /></div>
            <div className="mt-2 flex justify-between text-sm"><span>{m.full(Number(p.actual) + Number(p.committed))} of {m.full(p.approved_budget)}</span><span className={Number(p.available) < 0 ? 'font-semibold text-bad' : 'text-muted'}>{m.full(p.available)} left</span></div>
            <div className="mt-2 flex gap-3 text-sm">{s.can('budget.manage') && <button className="font-semibold text-primary" onClick={() => setDlg({ category: p.category_id })}>Change</button>}
              {l && !l.approved_at && s.can('budget.approve') && <button className="font-semibold text-good" onClick={() => approve.mutate(l.id)}>Approve</button>}</div></Card>);
      })}</div>}
      {unapproved.length > 0 && <p className="mt-3 text-xs text-muted">{unapproved.length} budget line(s) are waiting for approval; they count once approved.</p>}
      {dlg && <BudgetDialog category={dlg.category} cats={cats.rows.filter((c) => c.is_active)} onClose={() => setDlg(null)} />}
    </>
  );
}
function BudgetDialog({ category, cats, onClose }: { category?: string; cats: { id: string; name: string }[]; onClose: () => void }) {
  const s = useSession(); const [f, setF] = useState({ category: category ?? '', amount: '', quote: '', notes: '' });
  const act = useAction(() => data.setBudgetLine({ yearId: s.year!.id, categoryId: f.category, amount: parseAmount(f.amount)!, quotation: f.quote ? parseAmount(f.quote) : null, notes: f.notes }), 'Budget saved');
  return (
    <Modal title="Set a budget" onClose={onClose}>
      <div className="grid gap-3"><Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="Choose" options={cats.map((c) => ({ value: c.id, label: c.name }))} /></Field>
        <Field label="Budget amount"><MoneyInput value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Market quotation (optional)"><MoneyInput value={f.quote} onChange={(e) => setF({ ...f, quote: e.target.value })} /></Field>
        <Field label="Notes"><TextInput value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!f.category || parseAmount(f.amount) === null || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Save</Button></div>
    </Modal>
  );
}
