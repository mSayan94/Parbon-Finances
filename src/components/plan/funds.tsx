'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup } from '@/lib/queries';
import { Card, CardTitle, Empty, Pill, Skeleton, Stat } from '@/components/ui';
import { Donut } from '@/components/charts-lazy';
import { Button, Field, Modal, MoneyInput, Select, TextInput, useAction } from '@/components/form';

const KINDS = ['unrestricted', 'restricted', 'contingency'];
export function Funds() {
  const s = useSession(); const m = s.money; const events = useLookup('events'); const funds = useLookup('funds');
  const util = useQuery({ queryKey: ['restricted', s.org?.id], queryFn: data.restricted });
  const alloc = useQuery({ queryKey: ['allocations', s.org?.id], queryFn: data.allocations });
  const [dlg, setDlg] = useState<null | 'fund' | { allocate: string }>(null);
  if (funds.loading || !alloc.data) return <Skeleton className="h-40" />;
  const ut = new Map((util.data ?? []).map((u) => [u.fund_id, u])); const evs = events.rows.filter((e) => e.year_id === s.year!.id);
  const pie = alloc.data.filter((a) => evs.some((e) => e.id === a.event_id)).map((a) => ({ name: events.name(a.event_id), value: Number(a.amount) }));
  return (
    <>
      <p className="mb-3 text-xs text-muted">An allocation is a budget set aside for an event. It is not a transfer of money and does not post to the books.</p>
      <div className="mb-4 flex justify-end">{s.can('fund.manage') && <Button onClick={() => setDlg('fund')}>New fund</Button>}</div>
      {pie.length > 0 && <Card className="mb-4"><CardTitle>Allocated to events</CardTitle><Donut rows={pie} fmt={m.full} /></Card>}
      {funds.rows.length === 0 ? <Empty title="No funds yet" hint="Create an unrestricted fund, or restrict one to an event." /> : <div className="grid gap-3 md:grid-cols-2">{funds.rows.filter((f) => f.is_active).map((f) => {
        const u = ut.get(f.id); const mine = alloc.data.filter((a) => a.fund_id === f.id);
        return (
          <Card key={f.id}><div className="flex items-start justify-between"><div className="font-semibold">{f.name}</div><Pill tone={f.kind === 'restricted' ? 'warn' : 'neutral'}>{f.kind}</Pill></div>
            {f.restricted_event_id && <div className="text-xs text-muted">Only for {events.name(f.restricted_event_id)}</div>}
            {u && <div className="mt-3 grid grid-cols-3 gap-2"><Stat label="Received" value={m.full(u.received)} /><Stat label="Spent" value={m.full(u.spent)} /><Stat label="Balance" value={m.full(u.balance)} tone={Number(u.balance) < 0 ? 'bad' : 'good'} /></div>}
            {mine.length > 0 && <ul className="mt-3 divide-y divide-line text-sm">{mine.map((a) => <li key={a.id} className="flex justify-between py-1.5"><span>{events.name(a.event_id)} <span className="text-xs text-muted">rev {a.revision}</span></span><b className="tabular-nums">{m.full(a.amount)}</b></li>)}</ul>}
            {s.can('fund.manage') && <button className="mt-3 text-sm font-semibold text-primary" onClick={() => setDlg({ allocate: f.id })}>Allocate to an event</button>}</Card>);
      })}</div>}
      {dlg === 'fund' && <FundDialog events={evs} onClose={() => setDlg(null)} />}
      {typeof dlg === 'object' && dlg && <AllocDialog fundId={dlg.allocate} events={evs} onClose={() => setDlg(null)} />}
    </>
  );
}
function FundDialog({ events, onClose }: { events: { id: string; name: string }[]; onClose: () => void }) {
  const [f, setF] = useState({ name: '', kind: 'unrestricted', event: '' });
  const act = useAction(() => data.createFund(f.name.trim(), f.kind, f.kind === 'restricted' ? f.event : null), 'Fund created');
  return (
    <Modal title="New fund" onClose={onClose}>
      <div className="grid gap-3"><Field label="Name"><TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Kind"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} options={KINDS.map((k) => ({ value: k, label: k }))} /></Field>
        {f.kind === 'restricted' && <Field label="Only for this event" hint="Money in a restricted fund cannot be used for anything else"><Select value={f.event} onChange={(e) => setF({ ...f, event: e.target.value })} placeholder="Choose" options={events.map((x) => ({ value: x.id, label: x.name }))} /></Field>}</div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!f.name.trim() || (f.kind === 'restricted' && !f.event) || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Create</Button></div>
    </Modal>
  );
}
function AllocDialog({ fundId, events, onClose }: { fundId: string; events: { id: string; name: string }[]; onClose: () => void }) {
  const [f, setF] = useState({ event: '', amount: '', reason: '' });
  const act = useAction(() => data.allocateFund(fundId, f.event, parseAmount(f.amount)!, f.reason), 'Allocation saved');
  return (
    <Modal title="Allocate to an event" onClose={onClose}>
      <div className="grid gap-3"><Field label="Event"><Select value={f.event} onChange={(e) => setF({ ...f, event: e.target.value })} placeholder="Choose" options={events.map((x) => ({ value: x.id, label: x.name }))} /></Field>
        <Field label="Amount" hint="Replaces the earlier allocation; the history is kept"><MoneyInput value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Reason"><TextInput value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!f.event || parseAmount(f.amount) === null || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Save</Button></div>
    </Modal>
  );
}
