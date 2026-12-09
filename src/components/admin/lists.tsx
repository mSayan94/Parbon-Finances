'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup } from '@/lib/queries';
import { Card, Pill, Skeleton } from '@/components/ui';
import { Button, Field, Modal, MoneyInput, Select, TextInput, useAction } from '@/components/form';
import type { LookupTable } from '@/lib/data/lookups';

type FieldDef = { key: string; label: string; kind: 'text' | 'bool' | 'money' | 'account' | 'select'; options?: string[] };
const LISTS: { table: LookupTable; label: string; perm: string; fields: FieldDef[] }[] = [
  { table: 'payment_modes', label: 'Payment modes', perm: 'lookups.manage', fields: [{ key: 'requires_proof', label: 'Proof required', kind: 'bool' }, { key: 'requires_txn_ref', label: 'Reference required', kind: 'bool' }, { key: 'default_account_id', label: 'Goes into account', kind: 'account' }] },
  { table: 'accounts', label: 'Accounts', perm: 'lookups.manage', fields: [{ key: 'type', label: 'Type', kind: 'select', options: ['bank', 'cash', 'pass_through'] }] },
  { table: 'expense_categories', label: 'Expense categories', perm: 'lookups.manage', fields: [] },
  { table: 'donor_categories', label: 'Donor categories', perm: 'lookups.manage', fields: [{ key: 'color', label: 'Colour (e.g. #4F46E5)', kind: 'text' }] },
  { table: 'payment_stages', label: 'Payment stages', perm: 'lookups.manage', fields: [] },
  { table: 'funded_by_types', label: 'Funded by', perm: 'lookups.manage', fields: [{ key: 'is_donor_funded', label: 'Paid directly by a donor', kind: 'bool' }] },
  { table: 'proof_kinds', label: 'Proof types', perm: 'lookups.manage', fields: [] },
  { table: 'event_types', label: 'Event types', perm: 'event.manage', fields: [] },
  { table: 'sponsorship_packages', label: 'Sponsor packages', perm: 'sponsorship.record', fields: [{ key: 'default_amount', label: 'Usual amount', kind: 'money' }, { key: 'benefits', label: 'Benefits', kind: 'text' }] },
];

export function Lists() {
  const s = useSession(); const allowed = LISTS.filter((l) => s.can(l.perm)); const [sel, setSel] = useState<LookupTable>(allowed[0]?.table ?? 'payment_modes'); const [edit, setEdit] = useState<Record<string, unknown> | 'new' | null>(null);
  const def = LISTS.find((l) => l.table === sel)!; const org = s.org!.id;
  const rows = useQuery({ queryKey: ['adminlist', org, sel], queryFn: () => data.adminList(sel) });
  const accounts = useLookup('accounts'); const toggle = useAction((r: Record<string, unknown>) => sel === 'expense_categories' ? data.saveExpenseCategory({ id: String(r.id), name: String(r.name), active: !r.is_active, sort: Number(r.sort_order ?? 0) }).then(() => undefined) : data.saveLookup(sel, { id: r.id, is_active: !r.is_active }), 'Updated');
  if (allowed.length === 0) return <p className="text-sm text-muted">You cannot edit lists.</p>;
  return (
    <>
      <div className="no-scrollbar mb-3 flex gap-2 overflow-x-auto">{allowed.map((l) => <button key={l.table} onClick={() => setSel(l.table)} className={`shrink-0 rounded-ctl-sm px-3.5 py-1.5 text-sm font-medium ${sel === l.table ? 'bg-primary text-onprimary' : 'bg-alt text-muted'}`}>{l.label}</button>)}</div>
      {sel === 'accounts' ? <p className="mb-3 text-xs text-muted">One Bank and one Cash account are used for every event. Rename or switch them off here; a second Bank or Cash is not allowed.</p> : <div className="mb-3 flex justify-end"><Button onClick={() => setEdit('new')}>Add</Button></div>}
      {!rows.data ? <Skeleton className="h-40" /> : <Card className="divide-y divide-line !p-0">{rows.data.map((r) => (
        <div key={String(r.id)} className="flex items-center justify-between gap-3 p-4"><div className="min-w-0"><div className={`truncate font-medium ${r.is_active ? '' : 'text-muted line-through'}`}>{String(r.name)}</div>
          <div className="mt-0.5 flex flex-wrap gap-1">{def.fields.filter((f) => f.kind === 'bool' && r[f.key]).map((f) => <Pill key={f.key}>{f.label}</Pill>)}{r.type ? <Pill>{String(r.type).replace('_', ' ')}</Pill> : null}{r.default_account_id ? <Pill>{accounts.name(String(r.default_account_id))}</Pill> : null}</div></div>
          <div className="flex gap-3 text-sm"><button className="font-semibold text-primary" onClick={() => setEdit(r)}>Edit</button><button className="text-muted underline" onClick={() => toggle.mutate(r)}>{r.is_active ? 'Hide' : 'Show'}</button></div></div>))}</Card>}
      {edit && <ListDialog table={sel} def={def} row={edit === 'new' ? null : edit} nextOrder={(rows.data?.length ?? 0) + 1} onClose={() => setEdit(null)} />}
    </>
  );
}
function ListDialog({ table, def, row, nextOrder, onClose }: { table: LookupTable; def: (typeof LISTS)[number]; row: Record<string, unknown> | null; nextOrder: number; onClose: () => void }) {
  const accounts = useLookup('accounts'); const [v, setV] = useState<Record<string, unknown>>({ ...(row ?? { is_active: true, sort_order: nextOrder }) });
  const set = (k: string, x: unknown) => setV((o) => ({ ...o, [k]: x }));
  const act = useAction(() => table === 'expense_categories' ? data.saveExpenseCategory({ id: row ? String(row.id) : undefined, name: String(v.name ?? '').trim(), active: v.is_active !== false, sort: Number(v.sort_order ?? 0) }).then(() => undefined) : data.saveLookup(table, { ...v, name: String(v.name ?? '').trim() }), 'Saved');
  const needsType = table === 'accounts' && !v.type;
  return (
    <Modal title={row ? 'Edit' : 'Add'} onClose={onClose}>
      <div className="grid gap-3"><Field label="Name"><TextInput value={String(v.name ?? '')} onChange={(e) => set('name', e.target.value)} /></Field>
        {def.fields.map((f) => f.kind === 'bool' ? <label key={f.key} className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={!!v[f.key]} onChange={(e) => set(f.key, e.target.checked)} />{f.label}</label>
          : f.kind === 'account' ? <Field key={f.key} label={f.label}><Select value={String(v[f.key] ?? '')} onChange={(e) => set(f.key, e.target.value || null)} placeholder="None" options={accounts.rows.filter((a) => a.is_active).map((a) => ({ value: a.id, label: a.name }))} /></Field>
          : f.kind === 'select' ? <Field key={f.key} label={f.label}><Select value={String(v[f.key] ?? '')} onChange={(e) => set(f.key, e.target.value)} placeholder="Choose" options={(f.options ?? []).map((o) => ({ value: o, label: o.replace('_', ' ') }))} /></Field>
          : f.kind === 'money' ? <Field key={f.key} label={f.label}><MoneyInput value={v[f.key] == null ? '' : String(v[f.key])} onChange={(e) => set(f.key, e.target.value === '' ? null : parseAmount(e.target.value) ?? e.target.value)} /></Field>
          : <Field key={f.key} label={f.label}><TextInput value={String(v[f.key] ?? '')} onChange={(e) => set(f.key, e.target.value || null)} /></Field>)}
        <Field label="Order"><TextInput inputMode="numeric" value={String(v.sort_order ?? '')} onChange={(e) => set('sort_order', Number(e.target.value.replace(/\D/g, '')) || 0)} /></Field></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!String(v.name ?? '').trim() || needsType || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Save</Button></div>
    </Modal>
  );
}
