'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { useLookup, useStatusLabel } from '@/lib/queries';
import type { EventRow } from '@/lib/data/lookups';
import { Card, Empty, Skeleton, Stat, StatusPill } from '@/components/ui';
import { t } from '@/lib/i18n';
import { parseAmount } from '@/lib/queries';
import { Button, MoneyInput, DateInput, Field, Modal, Select, TextArea, TextInput, useAction } from '@/components/form';

const STATUSES = ['planned', 'active', 'completed', 'cancelled'];
export function Events() {
  const s = useSession(); const m = s.money; const label = useStatusLabel(); const events = useLookup('events'); const types = useLookup('eventTypes');
  const sum = useQuery({ queryKey: ['eventsummary', s.org?.id, s.year?.id], queryFn: () => data.eventSummary(s.year!.id) });
  const activate = useAction((id: string) => data.activateEvent(id), t.activate.done);
  const [edit, setEdit] = useState<EventRow | 'new' | null>(null); const [closing, setClosing] = useState<EventRow | null>(null); const [budgets, setBudgets] = useState<EventRow | null>(null);
  const rows = events.rows.filter((e) => e.year_id === s.year!.id); const by = new Map((sum.data ?? []).map((x) => [x.event_id, x]));
  return (
    <>
      <div className="mb-4 flex justify-end">{s.can('event.manage') && <Button onClick={() => setEdit('new')}>New event</Button>}</div>
      {events.loading ? <Skeleton className="h-32" /> : rows.length === 0 ? <Empty title="No events this year" hint="Events group allocations, sponsorships and spending." /> : <div className="grid gap-3 md:grid-cols-2">{rows.map((e) => {
        const x = by.get(e.id);
        return (
          <Card key={e.id}><div className="flex items-start justify-between gap-3"><div><div className="font-semibold">{e.name}</div><div className="text-xs text-muted">{types.name(e.event_type_id)}{e.starts_on ? ` · ${e.starts_on}${e.ends_on ? ` to ${e.ends_on}` : ''}` : ''}</div></div><StatusPill status={e.status} label={label(e.status)} /></div>
            {x && <div className="mt-3 grid grid-cols-2 gap-2"><Stat label="Allocated" value={m.full(x.allocated)} /><Stat label="Sponsorship received" value={m.full(x.sponsorship_received)} tone="good" /><Stat label="Spent" value={m.full(x.spent)} /><Stat label="Billed, unpaid" value={m.full(x.committed)} tone="warn" /></div>}
            {s.can('event.manage') && <button className="mt-3 text-sm font-semibold text-primary" onClick={() => setEdit(e)}>Edit</button>}
            {s.canAny('budget.manage', 'event.manage') && <button className="mt-3 ml-4 text-sm font-semibold text-primary" onClick={() => setBudgets(e)}>{t.actBudget.button}</button>}
            {s.can('event.manage') && e.status === 'planned' && <button className="mt-3 ml-4 text-sm font-semibold text-primary" disabled={activate.isPending} onClick={() => activate.mutate(e.id)}>{t.activate.button}</button>}
            {s.can('event.close') && e.status === 'active' && <button className="mt-3 ml-4 text-sm font-semibold text-primary" onClick={() => setClosing(e)}>{t.closing.button}</button>}</Card>);
      })}</div>}
      {budgets && <ActivityBudgetDialog event={budgets} onClose={() => setBudgets(null)} />}
      {closing && <CloseEventDialog event={closing} onClose={() => setClosing(null)} />}
      {edit && <EventDialog event={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}
export function EventDialog({ event, onClose }: { event: EventRow | null; onClose: () => void }) {
  const s = useSession(); const types = useLookup('eventTypes'); const label = useStatusLabel();
  const [f, setF] = useState({ name: event?.name ?? '', type: event?.event_type_id ?? '', description: event?.description ?? '', starts: event?.starts_on ?? '', ends: event?.ends_on ?? '', status: event?.status ?? 'planned' });
  // New events go through the audited database function; edits keep the plain update because they also change the status.
  const act = useAction(async () => { if (!event) { await data.saveEventV2({ yearId: s.year!.id, typeId: f.type || null, name: f.name.trim(), description: f.description, startsOn: f.starts, endsOn: f.ends }); return; } await data.saveEvent({ id: event.id, year_id: s.year!.id, name: f.name.trim(), event_type_id: f.type || null, description: f.description || null, starts_on: f.starts || null, ends_on: f.ends || null, status: f.status }); }, 'Event saved');
  return (
    <Modal title={event ? 'Edit event' : 'New event'} onClose={onClose}>
      <div className="grid gap-3"><Field label="Name"><TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} placeholder="None" options={types.rows.filter((t) => t.is_active).map((t) => ({ value: t.id, label: t.name }))} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Starts"><DateInput value={f.starts} onChange={(e) => setF({ ...f, starts: e.target.value })} /></Field><Field label="Ends"><DateInput value={f.ends} onChange={(e) => setF({ ...f, ends: e.target.value })} /></Field></div>
        <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={STATUSES.map((x) => ({ value: x, label: label(x) }))} /></Field>
        <Field label="Description"><TextArea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!f.name.trim() || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Save</Button></div>
    </Modal>
  );
}

function CloseEventDialog({ event, onClose }: { event: EventRow; onClose: () => void }) {
  const s = useSession(); const [reason, setReason] = useState('');
  const q = useQuery({ queryKey: ['closing', s.org?.id, event.id], queryFn: () => data.closingSummary(event.id) });
  const rep = useQuery({ queryKey: ['closing-report', s.org?.id, event.id], queryFn: () => data.closingReport(event.id) });
  const act = useAction(() => data.finaliseEvent(event.id, reason.trim() || undefined), t.closing.done);
  const rows = (q.data ?? []).filter((r) => r.n > 0); const blocked = rows.some((r) => t.closing.blocking.includes(r.item));
  return (
    <Modal title={`${t.closing.title}: ${event.name}`} onClose={onClose} wide>
      {q.isLoading ? <Skeleton className="h-16" /> : <>
        <p className="mb-2 text-sm text-muted">{rows.length === 0 ? t.closing.ready : t.closing.blocked}</p>
        <ul className="divide-y divide-line">{rows.map((r) => <li key={r.item} className="flex justify-between py-2 text-sm"><span>{t.closing.items[r.item] ?? r.item}</span><span className="num">{r.n} • {s.money.full(r.amount)}</span></li>)}</ul>
        {rep.data && (() => { const r = rep.data, m = s.money.full, c = t.closing.report; const line = (l: string, v: number, strong = false) => <li key={l} className={`flex justify-between gap-3 py-1.5 text-sm ${strong ? 'font-semibold' : ''}`}><span>{l}</span><span className="num">{m(v)}</span></li>;
          return (<div className="mt-4"><ul className="divide-y divide-line/60">
            {line(c.opening, r.opening_bank + r.opening_cash)}{line(c.previousCarry, r.previous_carry_forward)}{line(c.donations, r.donations_received)}{line(c.sponsorship, r.sponsorship_received)}{line(c.direct, r.direct_sponsorship + r.direct_donor_payments)}
            {line(c.gross, r.gross_fund_position, true)}{line(c.expenditure, r.expenditure)}{line(c.obligations, r.outstanding_obligations)}{line(c.closingBalances, r.closing_bank + r.closing_cash)}
            {line(c.unutilised, r.unutilised_funds, true)}{line(c.restricted, r.restricted_funds)}{line(c.eligible, r.eligible_carry_forward, true)}</ul>
            {r.activities.length > 0 && <><h3 className="mb-1 mt-4 text-sm font-semibold">{c.activities}</h3><ul className="divide-y divide-line/60 text-sm">{r.activities.map((a) => <li key={a.activity} className="grid grid-cols-[1fr_auto_auto_auto] gap-3 py-1.5"><span>{a.activity}</span><span className="num text-muted">{c.budget} {m(a.budget)}</span><span className="num text-muted">{c.actual} {m(a.actual)}</span><span className="num">{c.unused} {m(a.unused)}</span></li>)}</ul></>}
            <p className="mt-3 text-xs text-muted">{c.note}</p></div>); })()}
        <div className="mt-3"><Field label={t.closing.reason}><TextArea value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div></>}
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={q.isLoading || blocked || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>{t.closing.confirm}</Button></div>
    </Modal>
  );
}

function ActivityBudgetDialog({ event, onClose }: { event: EventRow; onClose: () => void }) {
  const s = useSession(); const m = s.money; const publisher = s.can('budget.manage'); const [vals, setVals] = useState<Record<string, string>>({}); const [reason, setReason] = useState('');
  const acts = useQuery({ queryKey: ['activities', s.org?.id], queryFn: data.activities });
  const bud = useQuery({ queryKey: ['act-budgets', s.org?.id, event.id], queryFn: () => data.activityBudgets(event.id) });
  const by = new Map((bud.data ?? []).map((b) => [b.activity_id, b]));
  const save = useAction(({ id, amount }: { id: string; amount: number }) => (publisher ? data.publishActivityBudget(event.id, id, amount, reason.trim() || undefined) : data.suggestActivityBudget(event.id, id, amount)), t.actBudget.saved);
  const list = (acts.data ?? []).filter((a) => a.is_active);
  return (
    <Modal title={`${t.actBudget.title}: ${event.name}`} onClose={onClose} wide>
      {acts.isLoading || bud.isLoading ? <Skeleton className="h-16" /> : list.length === 0 ? <p className="text-sm text-muted">{t.actBudget.none}</p> : (
        <ul className="divide-y divide-line">{list.map((a) => { const b = by.get(a.id); const v = vals[a.id] ?? ''; return (
          <li key={a.id} className="grid items-center gap-2 py-2 sm:grid-cols-[1fr_auto_auto_auto]">
            <span className="text-sm font-medium">{a.name}</span>
            <span className="text-xs text-muted">{t.actBudget.suggested}: {b?.suggested_amount != null ? m.full(b.suggested_amount) : '—'}</span>
            <span className="text-xs text-muted">{t.actBudget.approved}: {b ? m.full(b.approved_budget) : '—'}</span>
            <div className="flex gap-2"><MoneyInput aria-label={a.name} className="!w-28" value={v} onChange={(e) => setVals({ ...vals, [a.id]: e.target.value })} />
              <Button disabled={parseAmount(v) === null || save.isPending} onClick={() => save.mutate({ id: a.id, amount: parseAmount(v)! }, { onSuccess: () => setVals({ ...vals, [a.id]: '' }) })}>{publisher ? t.actBudget.publish : t.actBudget.suggest}</Button></div></li>); })}</ul>)}
      {publisher && <div className="mt-3"><Field label={t.actBudget.reason}><TextArea value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>}
    </Modal>
  );
}
