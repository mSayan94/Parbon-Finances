'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { useLookup, useStatusLabel } from '@/lib/queries';
import { Card, CardTitle, Pill, Skeleton, StatusPill } from '@/components/ui';
import { Button, DateInput, Field, Modal, MoneyInput, ReasonDialog, Select, TextInput, useAction } from '@/components/form';

export function Years() {
  const s = useSession(); const m = s.money; const label = useStatusLabel(); const accounts = useLookup('accounts'); const y = s.year!;
  const cf = useQuery({ queryKey: ['carry', s.org?.id, y.id], queryFn: () => data.carryForward(y.id) });
  const [dlg, setDlg] = useState<null | 'open' | 'close' | 'reopen' | { opening: string }>(null);
  const sync = useAction(() => data.carryForwardSync(y.id), 'Opening balances updated from the previous year');
  const close = useAction((note: string) => data.closeYear(y.id, note), 'Year closed'); const reopen = useAction((reason: string) => data.reopenYear(y.id, reason), 'Year reopened');
  return (
    <>
      <Card className="mb-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-lg font-bold">{y.label}</div><div className="text-sm text-muted">{y.start_date} to {y.end_date}</div></div>
        <div className="flex items-center gap-2"><StatusPill status={y.status} label={label(y.status)} />{s.can('year.manage') && <Button tone="quiet" onClick={() => setDlg('open')}>Open a new year</Button>}
          {y.status === 'open' && s.can('year.close') && <Button tone="quiet" onClick={() => setDlg('close')}>Close year</Button>}{y.status === 'closed' && s.can('year.reopen') && <Button tone="quiet" onClick={() => setDlg('reopen')}>Reopen</Button>}</div></div></Card>
      <Card><CardTitle right={s.can('year.manage') && <button className="text-sm font-semibold text-primary" onClick={() => sync.mutate()}>Sync from previous year</button>}>Opening balances</CardTitle>
        <p className="mb-3 text-xs text-muted">A new year opens with the previous year&apos;s closing balance. If the previous year changes, use sync.</p>
        {!cf.data ? <Skeleton className="h-24" /> : <ul className="divide-y divide-line">{cf.data.map((r) => (
          <li key={r.account_id} className="flex items-center justify-between gap-3 py-3 text-sm"><div><div className="font-medium">{r.account_name}</div><div className="text-xs text-muted">Previous closing {r.previous_closing === null ? '—' : m.full(r.previous_closing)}</div></div>
            <div className="flex items-center gap-2"><b className="tabular-nums">{r.carried === null ? '—' : m.full(r.carried)}</b>{r.previous_year_id && !r.ok && <Pill tone="warn">differs by {m.full(r.difference)}</Pill>}
              {s.can('year.manage') && <button className="text-xs underline" onClick={() => setDlg({ opening: r.account_id })}>Set</button>}</div></li>))}</ul>}
      </Card>
      {dlg === 'open' && <OpenDialog onClose={() => setDlg(null)} />}
      {dlg === 'close' && <ReasonDialog title="Close this year" confirm="Close year" tone="primary" onClose={() => setDlg(null)} onSubmit={(n) => close.mutateAsync(n)} />}
      {dlg === 'reopen' && <ReasonDialog title="Reopen this year" confirm="Reopen" onClose={() => setDlg(null)} onSubmit={(r) => reopen.mutateAsync(r)} />}
      {typeof dlg === 'object' && dlg && <OpeningDialog accountId={dlg.opening} name={accounts.name(dlg.opening)} onClose={() => setDlg(null)} />}
    </>
  );
}
function OpenDialog({ onClose }: { onClose: () => void }) {
  const s = useSession(); const [f, setF] = useState({ label: '', start: '', end: '', copy: s.year?.id ?? '' });
  const act = useAction(() => data.openYear({ label: f.label.trim(), start: f.start, end: f.end, copyFrom: f.copy || null }), 'New year opened');
  return (
    <Modal title="Open a new year" onClose={onClose}>
      <div className="grid gap-3"><Field label="Name"><TextInput value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Starts"><DateInput value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field><Field label="Ends"><DateInput value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field></div>
        <Field label="Copy budget and lists from" hint="Opening balances come from the previous year automatically"><Select value={f.copy} onChange={(e) => setF({ ...f, copy: e.target.value })} placeholder="Start empty" options={s.years.map((y) => ({ value: y.id, label: y.label }))} /></Field></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!f.label.trim() || !f.start || !f.end || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Open</Button></div>
    </Modal>
  );
}
function OpeningDialog({ accountId, name, onClose }: { accountId: string; name: string; onClose: () => void }) {
  const s = useSession(); const [amount, setAmount] = useState(''); const [memo, setMemo] = useState('');
  const act = useAction(() => data.setOpening({ yearId: s.year!.id, accountId, amount: Number(amount), memo }), 'Opening balance set');
  const ok = /^-?\d+(\.\d{1,2})?$/.test(amount.trim());
  return (
    <Modal title={`Opening balance: ${name}`} onClose={onClose}>
      <div className="grid gap-3"><Field label="Amount"><MoneyInput value={amount} onChange={(e) => setAmount(e.target.value)} /></Field><Field label="Why"><TextInput value={memo} onChange={(e) => setMemo(e.target.value)} /></Field></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!ok || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Save</Button></div>
    </Modal>
  );
}
