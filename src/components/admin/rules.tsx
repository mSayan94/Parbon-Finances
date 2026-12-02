'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import type { Rule } from '@/lib/data/admin';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup } from '@/lib/queries';
import { Card, Pill, Skeleton } from '@/components/ui';
import { Button, Field, Modal, MoneyInput, Select, TextInput, useAction } from '@/components/form';

const tri = (v: boolean | null) => (v === null ? '' : v ? 'yes' : 'no'); const unTri = (v: string) => (v === '' ? null : v === 'yes');
export function Rules() {
  const s = useSession(); const m = s.money; const org = s.org!.id; const cats = useLookup('expenseCategories');
  const rules = useQuery({ queryKey: ['rules', org], queryFn: data.rules }); const steps = useQuery({ queryKey: ['rulesteps', org], queryFn: data.ruleSteps });
  const [edit, setEdit] = useState<Rule | 'new' | null>(null);
  if (!rules.data || !steps.data) return <Skeleton className="h-40" />;
  const manage = s.can('policy.manage');
  return (
    <>
      <p className="mb-3 text-sm text-muted">The first matching rule (lowest priority number) decides who must approve. Changes apply to expenses submitted afterwards; already-submitted ones keep their plan.</p>
      <div className="mb-3 flex justify-end">{manage && <Button onClick={() => setEdit('new')}>New rule</Button>}</div>
      <div className="grid gap-3">{rules.data.map((r) => (
        <Card key={r.id}><div className="flex items-start justify-between gap-3"><div><div className="font-semibold">{r.name}</div>
          <div className="mt-1 flex flex-wrap gap-1"><Pill>priority {r.priority}</Pill>{r.min_amount !== null && <Pill>from {m.full(r.min_amount)}</Pill>}{r.max_amount !== null && <Pill>up to {m.full(r.max_amount)}</Pill>}
            {r.category_id && <Pill>{cats.name(r.category_id)}</Pill>}{r.planned !== null && <Pill>{r.planned ? 'planned' : 'not planned'}</Pill>}{r.emergency && <Pill tone="warn">emergency</Pill>}{r.over_budget && <Pill tone="warn">over budget</Pill>}{!r.is_active && <Pill tone="bad">off</Pill>}</div></div>
          {manage && <button className="text-sm font-semibold text-primary" onClick={() => setEdit(r)}>Edit</button>}</div>
          <ol className="mt-3 list-decimal pl-5 text-sm">{steps.data!.filter((x) => x.rule_id === r.id).map((x) => <li key={x.id}>{x.permission_code.replace(/\./g, ' ')}, {x.required_count} approval{x.required_count > 1 ? 's' : ''}</li>)}{r.sequential && <span className="text-xs text-muted">in order</span>}</ol></Card>))}</div>
      {edit && <RuleDialog rule={edit === 'new' ? null : edit} steps={steps.data.filter((x) => edit !== 'new' && x.rule_id === edit.id)} onClose={() => setEdit(null)} />}
    </>
  );
}
function RuleDialog({ rule, steps, onClose }: { rule: Rule | null; steps: { id: string; step_no: number; permission_code: string; required_count: number }[]; onClose: () => void }) {
  const cats = useLookup('expenseCategories'); const perms = useQuery({ queryKey: ['perms-approve'], queryFn: data.permissions });
  const [f, setF] = useState({ name: rule?.name ?? '', priority: String(rule?.priority ?? 100), min: rule?.min_amount?.toString() ?? '', max: rule?.max_amount?.toString() ?? '', category: rule?.category_id ?? '', planned: tri(rule?.planned ?? null), emergency: tri(rule?.emergency ?? null), over: tri(rule?.over_budget ?? null), sequential: rule?.sequential ?? true, active: rule?.is_active ?? true });
  const [st, setSt] = useState(steps.length ? steps.map((x) => ({ id: x.id, perm: x.permission_code, count: String(x.required_count) })) : [{ id: '', perm: 'expense.approve', count: '1' }]);
  const act = useAction(async () => {
    const saved = await data.saveRule({ id: rule?.id, name: f.name.trim(), priority: Number(f.priority) || 100, min_amount: f.min ? parseAmount(f.min) : null, max_amount: f.max ? parseAmount(f.max) : null, category_id: f.category || null,
      planned: unTri(f.planned), emergency: unTri(f.emergency), over_budget: unTri(f.over), sequential: f.sequential, is_active: f.active });
    const rid = rule?.id ?? saved!.id;
    for (let i = 0; i < st.length; i++) await data.saveRuleStep({ id: st[i]!.id || undefined, rule_id: rid, step_no: i + 1, permission_code: st[i]!.perm, required_count: Math.max(1, Number(st[i]!.count) || 1) });
  }, 'Rule saved');
  const yn = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];
  const approvePerms = (perms.data ?? []).filter((p) => p.code.startsWith('expense.approve'));
  return (
    <Modal title={rule ? 'Edit rule' : 'New rule'} onClose={onClose} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="Priority (lowest first)"><TextInput inputMode="numeric" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} /></Field>
        <Field label="Amount from"><MoneyInput value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></Field><Field label="Amount up to"><MoneyInput value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} /></Field>
        <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="Any" options={cats.rows.map((c) => ({ value: c.id, label: c.name }))} /></Field>
        <Field label="Planned?"><Select value={f.planned} onChange={(e) => setF({ ...f, planned: e.target.value })} placeholder="Either" options={yn} /></Field>
        <Field label="Emergency?"><Select value={f.emergency} onChange={(e) => setF({ ...f, emergency: e.target.value })} placeholder="Either" options={yn} /></Field>
        <Field label="Over budget?"><Select value={f.over} onChange={(e) => setF({ ...f, over: e.target.value })} placeholder="Either" options={yn} /></Field></div>
      <h3 className="mt-4 text-sm font-semibold">Who must approve</h3>
      {st.map((x, i) => <div key={i} className="mt-2 grid grid-cols-[1fr_5rem] gap-2"><Select aria-label={`Step ${i + 1} approver`} value={x.perm} onChange={(e) => setSt(st.map((y, j) => (j === i ? { ...y, perm: e.target.value } : y)))} options={approvePerms.map((p) => ({ value: p.code, label: `Step ${i + 1}: ${p.description || p.code}` }))} />
        <TextInput aria-label="How many" inputMode="numeric" value={x.count} onChange={(e) => setSt(st.map((y, j) => (j === i ? { ...y, count: e.target.value } : y)))} /></div>)}
      <button className="mt-2 text-sm font-semibold text-primary" onClick={() => setSt([...st, { id: '', perm: 'expense.approve', count: '1' }])}>+ Add a step</button>
      <div className="mt-3 flex gap-4 text-sm"><label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={f.sequential} onChange={(e) => setF({ ...f, sequential: e.target.checked })} />Steps in order</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Active</label></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!f.name.trim() || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Save</Button></div>
    </Modal>
  );
}
