'use client';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Check, ChevronDown, ChevronRight, Edit3, Layers, Lock, Plus, Trash2, Unlock, X } from 'lucide-react';
import { data } from '@/lib/data';
import type { EventBudgetLine, MoveRow } from '@/lib/data/plan';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup } from '@/lib/queries';
import { Empty, Skeleton } from '@/components/ui';
import { Button, Field, Modal, Select, TextInput, useAction } from '@/components/form';

type Edit = { kind: 'group' | 'name' | 'planned' | 'misc'; id: string; groupId?: string; value: string };
const inputCls = 'rounded-xl border border-primary bg-surface px-3 py-1.5 text-sm text-ink focus:outline-none';
const iconBtn = 'rounded-xl p-1.5 text-muted transition-colors hover:bg-alt hover:text-primary';

/** Budget: pick an event; its groups and categories are laid out as cards. Numbers come from the expenses filed on each line; only the plan itself is edited here, in place. */
export function Budget() {
  const s = useSession(); const m = s.money; const org = s.org!.id; const events = useLookup('events');
  const list = useMemo(() => events.rows.filter((e) => e.year_id === s.year?.id && e.status !== 'cancelled'), [events.rows, s.year?.id]);
  const [eventId, setEventId] = useState('');
  useEffect(() => { if (!list.some((e) => e.id === eventId)) setEventId((list.find((e) => e.status === 'active') ?? list[0])?.id ?? ''); }, [list, eventId]);
  const ev = list.find((e) => e.id === eventId);
  const q = useQuery({ queryKey: ['eventbudget', org, eventId], queryFn: () => data.eventBudget(eventId), enabled: !!eventId });
  const closed = !!ev && ['completed', 'cancelled'].includes(ev.status);
  const finalised = !!ev?.budget_finalised_at;
  const canEdit = s.can('budget.manage') && !!ev && !closed;
  const canStructure = canEdit && !finalised;
  const miscName = typeof s.settings['budget.misc_name'] === 'string' ? (s.settings['budget.misc_name'] as string) : '';
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [edit, setEdit] = useState<Edit | null>(null);
  const [ask, setAsk] = useState<null | { kind: 'group' | 'line' | 'finalise'; id: string; name: string }>(null);
  const [addGroup, setAddGroup] = useState(false); const [groupName, setGroupName] = useState('');
  const [addTo, setAddTo] = useState<string | null>(null); const [nn, setNn] = useState(''); const [na, setNa] = useState('');
  const run = useAction((fn: () => Promise<unknown>) => fn(), 'Budget saved');
  const done = { onSuccess: () => setEdit(null) };
  useEffect(() => { setEdit(null); setAddGroup(false); setAddTo(null); }, [eventId]);
  if (list.length === 0) return <Empty title="No event yet" hint="Create an event in the Events tab, then plan its budget here." />;
  const lines = q.data?.lines ?? []; const misc = lines.find((l) => l.is_misc); const children = lines.filter((l) => !l.is_misc);
  const sumOf = (rows: EventBudgetLine[], k: 'planned' | 'paid' | 'committed' | 'pending') => rows.reduce((a, r) => a + Number(r[k] ?? 0), 0);
  const planned = sumOf(lines, 'planned'), paid = sumOf(lines, 'paid');
  const left = planned - paid; const over = left < 0; const base = Math.max(planned, 1);
  const spentPct = Math.min(100, (paid / base) * 100);
  
  const editor = (type: Edit['kind'], id: string, numeric: boolean, save: (v: string) => void) => edit?.kind === type && edit.id === id && (
    <div className="flex items-center gap-1.5">
      <input autoFocus type={numeric ? 'number' : 'text'} inputMode={numeric ? 'decimal' : undefined} aria-label={numeric ? 'Planned amount' : 'Name'} value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Enter') save(edit.value); if (e.key === 'Escape') setEdit(null); }} className={clsx(inputCls, numeric ? 'w-28 sm:w-32' : 'w-40 sm:w-48')} />
      <button aria-label="Save" disabled={run.isPending} onClick={() => save(edit.value)} className="rounded-xl bg-primary p-1.5 text-onprimary"><Check className="h-4 w-4" /></button>
      <button aria-label="Cancel" onClick={() => setEdit(null)} className="rounded-xl bg-alt p-1.5 text-muted"><X className="h-4 w-4" /></button>
    </div>
  );
  const saveLine = (l: EventBudgetLine, patch: { name?: string; amount?: number; active?: boolean }) =>
    run.mutate(() => data.saveBudgetLine({ groupId: l.group_id, name: patch.name ?? l.category, amount: patch.amount ?? Number(l.planned), lineId: l.category_id, active: patch.active ?? l.is_active }), done);
  const amountOf = (v: string) => { const a = parseAmount(v); if (a === null || a < 0) return null; return a; };
  const planChip = (id: string, value: number, onSave: (v: number) => void) => editor('planned', id, true, (v) => { const a = amountOf(v); if (a !== null) onSave(a); }) || (
    canEdit ? <button title="Edit planned amount" onClick={() => setEdit({ kind: 'planned', id, value: String(value) })} className="inline-flex items-center gap-1.5 rounded-xl bg-pcont px-2.5 py-1 text-xs font-semibold text-onpcont transition-colors hover:opacity-90 sm:px-3 sm:text-sm"><span className="num">{m.full(value)}</span><Edit3 className="h-3 w-3 opacity-70" /></button>
      : <span className="rounded-xl bg-pcont px-2.5 py-1 text-xs font-semibold text-onpcont sm:px-3 sm:text-sm"><span className="num">{m.full(value)}</span></span>
  );
  const pill = (label: string, v: number, tone?: string) => <div className="inline-flex items-center gap-1.5 rounded-xl bg-alt px-2.5 py-1 text-xs font-semibold sm:px-3 sm:text-sm"><span className="text-xs font-normal text-muted">{label}:</span><span className={clsx('num', tone)}>{m.full(v)}</span></div>;
  const kpi = (label: string, v: number | null, cls: string, tone: string) => <div className={clsx('min-w-0 rounded-2xl px-2.5 py-3 sm:px-4', cls)}><p className="text-[11px] font-medium leading-tight text-muted sm:text-xs">{label}</p><p className={clsx('num mt-0.5 break-words text-[13px] font-bold leading-tight sm:text-lg', tone)}>{v === null ? '—' : m.full(v)}</p></div>;

  return (
    <div className="space-y-4 sm:space-y-6">
      <section className="flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:gap-2.5 sm:overflow-visible sm:pb-0" role="group" aria-label="Event">
          {list.map((e) => { const on = e.id === eventId; return (
            <button key={e.id} onClick={() => setEventId(e.id)} aria-pressed={on} className={clsx('inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-medium transition-all sm:px-4 sm:py-2 sm:text-sm', on ? 'border-primary/30 bg-pcont text-onpcont' : 'border-line bg-surface text-muted hover:bg-alt')}>
              {on && <Check className="h-4 w-4 text-primary" />}<span>{e.name}</span><span className={clsx('rounded-full px-2 py-0.5 text-[10px] font-semibold', e.budget_finalised_at ? 'bg-goodbg text-good' : 'bg-scont text-onscont')}>{e.budget_finalised_at ? 'Finalised' : 'Draft'}</span>
            </button>); })}
        </div>
        {closed ? <div className="inline-flex items-center justify-center gap-2 rounded-xl bg-goodbg px-4 py-2.5 text-xs font-semibold text-good sm:text-sm"><Lock className="h-4 w-4 shrink-0" /><span>This event is closed, so its budget is read-only.</span></div>
          : finalised ? <div className="inline-flex items-center justify-center gap-2 rounded-xl bg-goodbg px-4 py-2.5 text-xs font-semibold text-good sm:text-sm"><Lock className="h-4 w-4 shrink-0" /><span>Budget finalised (deletions locked)</span></div>
          : canEdit && <button onClick={() => setAsk({ kind: 'finalise', id: eventId, name: ev?.name ?? '' })} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-onprimary shadow-sm hover:bg-[var(--primary-hover)] sm:text-sm"><Unlock className="h-4 w-4" /><span>Finalise budget</span></button>}
      </section>

      <section className="space-y-4 rounded-[28px] border border-line bg-surface p-4 shadow-[var(--shadow)] sm:space-y-6 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Event budget</p><h2 className="mt-0.5 text-lg font-bold text-ink sm:mt-1 sm:text-2xl">{ev?.name}</h2></div>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {kpi('Total Pledged', planned, 'bg-pcont/50', 'text-primary')}
          {kpi('Actual Spent', finalised ? paid : null, 'bg-scont', 'text-onscont')}
          {kpi('Remaining (vs Spent)', finalised ? left : null, !finalised ? 'bg-alt' : over ? 'bg-badbg' : 'bg-goodbg', !finalised ? 'text-muted' : over ? 'text-bad' : 'text-good')}
        </div>
        <div className="space-y-2 border-t border-line/70 pt-4">
          {finalised ? (<>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span className="font-semibold text-ink">Actual spent ({((paid / base) * 100).toFixed(1)}% of Pledged)</span><span className="num font-medium text-muted">{m.full(paid)} / {m.full(planned)}</span></div>
            <div className="flex h-2.5 w-full items-center overflow-hidden rounded-full bg-track"><div style={{ width: `${spentPct}%` }} className={clsx('h-full rounded-full transition-all duration-500', over ? 'bg-bad' : 'bg-primary')} /></div>
          </>) : <p className="flex items-start gap-2 rounded-2xl bg-alt px-4 py-3 text-xs text-muted"><Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span>Actual spend is hidden while the budget is a <strong className="text-ink">Draft</strong>. Finalise the budget to see what has been spent against each category.</span></p>}
        </div>
      </section>

      <section className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5"><div className="flex h-8 w-8 items-center justify-center rounded-xl bg-pcont text-onpcont"><Layers className="h-4 w-4" /></div><h3 className="text-base font-bold text-ink sm:text-lg">Budget categories</h3></div>
          {canStructure && <button onClick={() => setAddGroup(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-pcont px-3.5 py-1.5 text-xs font-semibold text-onpcont hover:opacity-90 sm:px-4 sm:py-2 sm:text-sm"><Plus className="h-4 w-4" /><span>Add parent category</span></button>}
        </div>
        {addGroup && canStructure && (
          <form onSubmit={(e) => { e.preventDefault(); if (groupName.trim()) run.mutate(() => data.saveBudgetGroup({ eventId, name: groupName.trim() }), { onSuccess: () => { setGroupName(''); setAddGroup(false); } }); }} className="flex flex-wrap items-center gap-3 rounded-[24px] border border-primary/40 bg-surface p-4">
            <input autoFocus aria-label="Parent category name" placeholder="Parent category name" value={groupName} onChange={(e) => setGroupName(e.target.value)} className={clsx(inputCls, 'min-w-[240px] flex-1 border-line bg-alt')} />
            <button type="submit" disabled={!groupName.trim() || run.isPending} className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-onprimary disabled:opacity-50">Create category</button>
            <button type="button" onClick={() => { setAddGroup(false); setGroupName(''); }} className="rounded-xl px-4 py-2 text-sm font-medium text-muted hover:bg-alt">Cancel</button>
          </form>)}
        {!q.data ? <Skeleton className="h-48" /> : (
          <div className="space-y-3.5 sm:space-y-4">
            {q.data.groups.map((g) => {
              const rows = children.filter((l) => l.group_id === g.id && (l.is_active || canEdit));
              const gp = sumOf(rows, 'planned'), gs = sumOf(rows, 'paid'); const collapsed = open[g.id] === false; const pct = gp > 0 ? Math.min(100, (gs / gp) * 100) : 0;
              return (
                <div key={g.id} className="overflow-hidden rounded-[28px] border border-line bg-surface shadow-[var(--shadow)]">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 bg-alt/70 px-4 py-3.5 sm:px-5 sm:py-4">
                    <div className="flex min-w-0 items-center gap-2">
                      <button aria-label={collapsed ? 'Expand category' : 'Collapse category'} onClick={() => setOpen((p) => ({ ...p, [g.id]: collapsed }))} className={iconBtn}>{collapsed ? <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5" /> : <ChevronDown className="h-4 w-4 sm:h-5 sm:w-5" />}</button>
                      {editor('group', g.id, false, (v) => v.trim() && run.mutate(() => data.saveBudgetGroup({ eventId, name: v.trim(), groupId: g.id }), done)) || (
                        <div className="flex min-w-0 items-center gap-1.5"><h4 className="text-sm font-bold text-ink sm:text-base">{g.name}</h4>{canEdit && <button title="Rename parent category" aria-label={`Rename ${g.name}`} onClick={() => setEdit({ kind: 'group', id: g.id, value: g.name })} className={iconBtn}><Edit3 className="h-3.5 w-3.5 sm:h-4 sm:w-4" /></button>}</div>)}
                    </div>
                    <div className="flex w-full items-center justify-between gap-3 pl-8 pt-1 sm:w-auto sm:justify-end sm:gap-4 sm:pl-0 sm:pt-0">
                      <div className="flex items-center gap-3">
                        <div className="text-left sm:text-right"><p className="text-[10px] font-medium text-muted sm:text-[11px]">Planned total</p><p className="num text-xs font-bold text-primary sm:text-sm">{m.full(gp)}</p></div>
                        {finalised && <div className="border-l border-line pl-3 text-left sm:text-right"><p className="text-[10px] font-medium text-muted sm:text-[11px]">Spent</p><p className="num text-xs font-bold text-ink sm:text-sm">{m.full(gs)}</p></div>}
                      </div>
                      {canStructure && <button title="Delete parent category" aria-label={`Delete ${g.name}`} onClick={() => setAsk({ kind: 'group', id: g.id, name: g.name })} className="rounded-xl p-1.5 text-bad transition-colors hover:bg-badbg"><Trash2 className="h-4 w-4" /></button>}
                    </div>
                  </div>
                  {!collapsed && (
                    <>
                      {finalised && <div className="flex items-center gap-3 border-b border-line/60 bg-bg px-4 py-2 sm:px-6 sm:py-2.5">
                        <span className="shrink-0 text-[11px] font-semibold text-muted">Spent vs planned ({pct.toFixed(0)}%)</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-track"><div style={{ width: `${pct}%` }} className={clsx('h-full rounded-full transition-all duration-500', gs > gp ? 'bg-bad' : 'bg-primary')} /></div>
                      </div>}
                      <div className="divide-y divide-line/60">
                        {rows.length === 0 && <p className="px-4 py-4 text-xs italic text-muted sm:px-6 sm:py-5 sm:text-sm">No categories yet.{canEdit && ' Add one to allocate budget.'}</p>}
                        {rows.map((l) => {
                          const del = canStructure && <button title="Delete category" aria-label={`Delete ${l.category}`} onClick={() => setAsk({ kind: 'line', id: l.category_id, name: l.category })} className="rounded-xl p-1.5 text-bad transition-colors hover:bg-badbg"><Trash2 className="h-4 w-4" /></button>;
                          return (
                          <div key={l.category_id} className={clsx('flex flex-col gap-2.5 px-4 py-3 transition-colors hover:bg-bg/60 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4 sm:px-6 sm:py-3.5', !l.is_active && 'opacity-60')}>
                            <div className="min-w-0 sm:min-w-[220px]">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  {editor('name', l.category_id, false, (v) => v.trim() && saveLine(l, { name: v.trim() })) || (<><span className="text-sm font-medium text-ink">{l.category}</span>{!l.is_active && <span className="text-[11px] text-muted">Hidden</span>}
                                    {canEdit && <button title="Rename category" aria-label={`Rename ${l.category}`} onClick={() => setEdit({ kind: 'name', id: l.category_id, value: l.category })} className={iconBtn}><Edit3 className="h-3.5 w-3.5" /></button>}</>)}
                                </div>
                                {del && <span className="sm:hidden">{del}</span>}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2.5">
                              <div className="flex items-center gap-1.5"><span className="text-xs text-muted">Planned:</span>{planChip(l.category_id, Number(l.planned), (a) => saveLine(l, { amount: a }))}</div>
                              {finalised && <>{pill('Paid', Number(l.paid))}{pill('Committed', Number(l.committed))}{pill('Pending', Number(l.pending), Number(l.pending) > 0 ? 'text-warn' : undefined)}
                              {pill('Available', Number(l.available), Number(l.available) < 0 ? 'text-bad' : 'text-good')}</>}
                              {del && <span className="hidden sm:inline-flex">{del}</span>}
                            </div>
                          </div>); })}
                        {canStructure && (
                          <div className="bg-bg/50 px-4 py-2.5 sm:px-6 sm:py-3">
                            {addTo === g.id ? (
                              <form onSubmit={(e) => { e.preventDefault(); const a = amountOf(na); if (nn.trim() && a !== null) run.mutate(() => data.saveBudgetLine({ groupId: g.id, name: nn.trim(), amount: a, }), { onSuccess: () => { setNn(''); setNa(''); setAddTo(null); } }); }} className="flex flex-wrap items-center gap-2.5">
                                <input autoFocus aria-label="Category name" placeholder="Category name" value={nn} onChange={(e) => setNn(e.target.value)} className={clsx(inputCls, 'min-w-[180px] flex-1 border-line')} />
                                <input aria-label="Planned amount" type="number" inputMode="decimal" placeholder="Planned amount" value={na} onChange={(e) => setNa(e.target.value)} className={clsx(inputCls, 'w-40 border-line')} />
                                <button type="submit" disabled={!nn.trim() || amountOf(na) === null || run.isPending} className="rounded-xl bg-primary px-4 py-1.5 text-xs font-semibold text-onprimary disabled:opacity-50">Add</button>
                                <button type="button" onClick={() => { setAddTo(null); setNn(''); setNa(''); }} className="rounded-xl px-3 py-1.5 text-xs text-muted hover:bg-alt">Cancel</button>
                              </form>
                            ) : <button onClick={() => setAddTo(g.id)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"><Plus className="h-3.5 w-3.5" /><span>Add category</span></button>}
                          </div>)}
                      </div>
                    </>)}
                </div>);
            })}

            {(misc || canEdit) && (
              <div className="flex flex-wrap items-center justify-between gap-3.5 rounded-[28px] border border-line bg-surface p-4 shadow-[var(--shadow)] sm:gap-4 sm:p-5">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-scont font-bold text-onscont">M</div>
                  <div><h4 className="text-sm font-bold text-ink sm:text-base">{misc?.category ?? miscName}</h4><p className="text-xs text-muted">Standalone line for anything the groups do not cover</p></div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 pl-[52px] sm:gap-3 sm:pl-0">
                  <div className="flex items-center gap-1.5"><span className="text-xs text-muted">Planned:</span>{planChip('misc', Number(misc?.planned ?? 0), (a) => run.mutate(() => data.saveBudgetMisc(eventId, a), done))}</div>
                  {misc && finalised && <>{pill('Paid', Number(misc.paid))}{pill('Committed', Number(misc.committed))}{pill('Pending', Number(misc.pending), Number(misc.pending) > 0 ? 'text-warn' : undefined)}{pill('Available', Number(misc.available), Number(misc.available) < 0 ? 'text-bad' : 'text-good')}</>}
                </div>
              </div>)}
            {q.data.groups.length === 0 && !misc && !canEdit && <Empty title="No budget yet" hint="The Admin has not planned this event's budget." />}
          </div>)}
      </section>
      {canEdit && <MovePanel eventId={eventId} eventName={ev?.name ?? ''} yearId={s.year!.id} lines={lines} />}
      {ask && (
        <Modal title={ask.kind === 'finalise' ? 'Finalise this budget?' : `Delete ${ask.name}?`} onClose={() => setAsk(null)}>
          <p className="text-sm text-muted">{ask.kind === 'finalise'
            ? 'Once finalised, categories can no longer be added or deleted. You can still rename them and change their planned amounts, and what has been spent becomes visible. This cannot be undone.'
            : ask.kind === 'group' ? 'This deletes the group and all its categories from the budget plan. Expenses are never touched, and a category that already has expenses cannot be deleted.'
            : 'This deletes the category from the budget plan. Expenses are never touched, and a category that already has expenses cannot be deleted.'}</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button tone="quiet" onClick={() => setAsk(null)}>Cancel</Button>
            <Button disabled={run.isPending} onClick={() => run.mutate(() => ask.kind === 'finalise' ? data.finaliseBudget(ask.id) : ask.kind === 'group' ? data.deleteBudgetGroup(ask.id) : data.deleteBudgetLine(ask.id), { onSuccess: () => setAsk(null) })}>{ask.kind === 'finalise' ? 'Confirm and finalise' : 'Delete'}</Button>
          </div>
        </Modal>)}
    </div>
  );
}

/** Old expenses (filed on year-wide categories) are given this event and re-tagged onto its categories after review. Nothing moves until the Admin confirms. */
function MovePanel({ eventId, eventName, yearId, lines }: { eventId: string; eventName: string; yearId: string; lines: EventBudgetLine[] }) {
  const m = useSession().money; const [open, setOpen] = useState(false); const [pick, setPick] = useState<Record<string, string>>({}); const [off, setOff] = useState<Record<string, boolean>>({}); const [reason, setReason] = useState('');
  const q = useQuery({ queryKey: ['reclassify', yearId, eventId], queryFn: () => data.reclassifyPreview(yearId, eventId), enabled: open });
  const rows = q.data ?? [];
  const opts = lines.filter((l) => l.is_active).map((l) => ({ value: l.category_id, label: l.is_misc ? l.category : `${l.group_name} › ${l.category}` }));
  const target = (r: MoveRow) => pick[r.expense_id] ?? r.suggested_category_id ?? '';
  const chosen = rows.filter((r) => target(r) && !off[r.expense_id]);
  const apply = useAction(() => data.reclassifyApply(eventId, chosen.map((r) => ({ expense_id: r.expense_id, category_id: target(r) })), reason.trim()), 'Expenses moved');
  const tone = (c: MoveRow['confidence']) => c === 'high' ? 'text-good' : c === 'medium' ? 'text-warn' : 'text-muted';
  return (
    <section className="mt-6 rounded-[28px] border border-line bg-surface p-5 shadow-[var(--shadow)]">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between text-left" aria-expanded={open}>
        <span className="font-semibold text-ink">Move old expenses into this budget</span>{open ? <ChevronDown className="h-5 w-5 text-muted" /> : <ChevronRight className="h-5 w-5 text-muted" />}
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          <p className="text-xs text-muted">Every old expense of this year that is still on an old year-wide category. It is given the event <strong className="text-ink">{eventName}</strong> if it has none, and tagged to the category you confirm. Only the event and category change, never the amount, date, vendor or payee. Pick a category for any row without a match.</p>
          {q.isLoading ? <Skeleton className="h-24" /> : rows.length === 0 ? <p className="text-sm text-muted">Every expense is already on an event category.</p> : (
            <div className="divide-y divide-line/60 rounded-2xl border border-line">
              {rows.map((r) => (
                <div key={r.expense_id} className="flex items-start gap-3 px-3 py-2.5 text-sm">
                  <input type="checkbox" className="mt-1" disabled={!target(r)} checked={!!target(r) && !off[r.expense_id]} onChange={(e) => setOff({ ...off, [r.expense_id]: !e.target.checked })} aria-label={`Move ${r.doc_no}`} />
                  <div className="min-w-0 flex-1">
                    <div><span className="font-medium text-ink">{r.description}</span> <span className="text-xs text-muted">{r.doc_no} · {m.full(r.bill_amount)}</span></div>
                    <div className="text-xs text-muted">Now on {r.old_category}{r.has_event ? '' : ' · no event yet'}</div>
                    <div className="mt-1 max-w-xs"><Select aria-label={`Category for ${r.doc_no}`} value={target(r)} placeholder="Choose a category" options={opts} onChange={(e) => { setPick({ ...pick, [r.expense_id]: e.target.value }); setOff({ ...off, [r.expense_id]: false }); }} /></div>
                  </div>
                  <span className={clsx('shrink-0 text-xs font-semibold capitalize', tone(r.confidence))}>{r.confidence === 'none' ? 'No match' : r.confidence}</span>
                </div>))}
            </div>)}
          {chosen.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
              <Field label="Reason for moving (recorded in the audit log)"><TextInput value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
              <Button disabled={!reason.trim() || apply.isPending} onClick={() => apply.mutate(undefined)}>Move {chosen.length} expense{chosen.length === 1 ? '' : 's'}</Button>
            </div>)}
        </div>)}
    </section>
  );
}
