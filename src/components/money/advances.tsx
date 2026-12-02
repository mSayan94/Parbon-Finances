'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup, useStatusLabel, useToday } from '@/lib/queries';
import { Card, Empty, Skeleton, Stat, StatusPill } from '@/components/ui';
import { Button, DateInput, Field, Modal, MoneyInput, Select, TextInput, useAction } from '@/components/form';

export function Advances() {
  const s = useSession(); const m = s.money; const label = useStatusLabel(); const members = useLookup('members'); const events = useLookup('events');
  const list = useQuery({ queryKey: ['advances', s.org?.id, s.year?.id], queryFn: () => data.advances(s.year!.id) });
  const [dlg, setDlg] = useState<null | 'issue' | { settle: string }>(null);
  const out = (list.data ?? []).filter((a) => Number(a.remaining) > 0).reduce((a, b) => a + Number(b.remaining), 0);
  return (
    <>
      <div className="mb-4 flex items-center justify-between"><Stat label="Still with volunteers" value={m.full(out)} tone="warn" />{s.can('advance.manage') && <Button onClick={() => setDlg('issue')}>Give an advance</Button>}</div>
      {!list.data ? <Skeleton className="h-32" /> : list.data.length === 0 ? <Empty title="No advances this year" hint="Cash given to a volunteer for purchases, settled with bills and any money returned." /> :
        <div className="grid gap-3 md:grid-cols-2">{list.data.map((a) => (
          <Card key={a.advance_id}><div className="flex items-start justify-between"><div><div className="font-semibold">{members.name(a.holder_id)}</div><div className="text-xs text-muted">{a.event_id ? events.name(a.event_id) : 'General'}</div></div><StatusPill status={a.status} label={label(a.status)} /></div>
            <div className="mt-3 grid grid-cols-4 gap-2"><Stat label="Given" value={m.full(a.issued)} /><Stat label="Spent" value={m.full(a.spent)} /><Stat label="Returned" value={m.full(a.returned)} /><Stat label="Left" value={m.full(a.remaining)} tone={Number(a.remaining) > 0 ? 'warn' : 'good'} /></div>
            {s.can('advance.manage') && Number(a.remaining) > 0 && <button className="mt-3 text-sm font-semibold text-primary" onClick={() => setDlg({ settle: a.advance_id })}>Settle →</button>}</Card>))}</div>}
      {dlg === 'issue' && <IssueDialog onClose={() => setDlg(null)} />}
      {typeof dlg === 'object' && dlg && <SettleDialog advance={dlg.settle} remaining={Number((list.data ?? []).find((a) => a.advance_id === dlg.settle)?.remaining ?? 0)} onClose={() => setDlg(null)} />}
    </>
  );
}
function IssueDialog({ onClose }: { onClose: () => void }) {
  const s = useSession(); const members = useLookup('members'); const accounts = useLookup('accounts'); const events = useLookup('events'); const today = useToday();
  const [f, setF] = useState({ holder: '', amount: '', account: '', date: today, event: '', purpose: '' });
  const act = useAction(() => data.issueAdvance({ holder: f.holder, amount: parseAmount(f.amount)!, account: f.account, date: f.date, event: f.event || null, purpose: f.purpose }), 'Advance recorded');
  return (
    <Modal title="Give an advance" onClose={onClose}>
      <div className="grid gap-3"><Field label="Volunteer"><Select value={f.holder} onChange={(e) => setF({ ...f, holder: e.target.value })} placeholder="Choose" options={members.rows.map((x) => ({ value: x.id, label: x.full_name }))} /></Field>
        <Field label="Amount"><MoneyInput value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Paid from"><Select value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })} placeholder="Choose" options={accounts.rows.filter((a) => a.is_active).map((a) => ({ value: a.id, label: a.name }))} /></Field>
        <Field label="Event"><Select value={f.event} onChange={(e) => setF({ ...f, event: e.target.value })} placeholder="General" options={events.rows.filter((e2) => e2.year_id === s.year!.id).map((e2) => ({ value: e2.id, label: e2.name }))} /></Field>
        <Field label="Date"><DateInput value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Purpose"><TextInput value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} /></Field></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!f.holder || !f.account || parseAmount(f.amount) === null || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Give</Button></div>
    </Modal>
  );
}
function SettleDialog({ advance, remaining, onClose }: { advance: string; remaining: number; onClose: () => void }) {
  const s = useSession(); const cats = useLookup('expenseCategories'); const accounts = useLookup('accounts'); const today = useToday();
  const [f, setF] = useState({ spent: '', returned: '', category: '', account: '', date: today, notes: '' });
  const spent = f.spent ? parseAmount(f.spent) : 0; const ret = f.returned ? parseAmount(f.returned) : 0;
  const act = useAction(() => data.settleAdvance({ advance, date: f.date, spent: spent ?? 0, category: f.category || null, returned: ret ?? 0, returnAccount: f.account || null, notes: f.notes }), 'Advance settled');
  const left = remaining - (spent ?? 0) - (ret ?? 0);
  return (
    <Modal title="Settle an advance" onClose={onClose}>
      <p className="mb-3 text-sm text-muted">{s.money.full(remaining)} is still with the volunteer.</p>
      <div className="grid gap-3"><Field label="Spent (with bills)"><MoneyInput value={f.spent} onChange={(e) => setF({ ...f, spent: e.target.value })} /></Field>
        <Field label="Category of spending"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="Choose" options={cats.rows.filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.name }))} /></Field>
        <Field label="Money returned"><MoneyInput value={f.returned} onChange={(e) => setF({ ...f, returned: e.target.value })} /></Field>
        {(ret ?? 0) > 0 && <Field label="Returned into"><Select value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })} placeholder="Choose" options={accounts.rows.filter((a) => a.is_active).map((a) => ({ value: a.id, label: a.name }))} /></Field>}
        <Field label="Date"><DateInput value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Notes"><TextInput value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <p className={`text-sm ${left < 0 ? 'text-bad' : 'text-muted'}`}>After this: {s.money.full(Math.max(left, 0))} still outstanding{left < 0 ? ' (more than was given)' : ''}</p></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button>
        <Button disabled={spent === null || ret === null || ((spent ?? 0) + (ret ?? 0)) <= 0 || ((ret ?? 0) > 0 && !f.account) || ((spent ?? 0) > 0 && !f.category) || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Settle</Button></div>
    </Modal>
  );
}
