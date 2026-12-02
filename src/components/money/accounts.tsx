'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup, useStatusLabel, useToday } from '@/lib/queries';
import { Card, CardTitle, Empty, Skeleton, Stat, StatusPill } from '@/components/ui';
import { Button, DateInput, Field, Modal, MoneyInput, ReasonDialog, Select, TextInput, useAction } from '@/components/form';

export function Accounts() {
  const s = useSession(); const m = s.money; const label = useStatusLabel(); const accounts = useLookup('accounts');
  const bal = useQuery({ queryKey: ['balances', s.org?.id], queryFn: data.balances });
  const tr = useQuery({ queryKey: ['transfers', s.org?.id, s.year?.id], queryFn: () => data.transfers(s.year!.id) });
  const [dlg, setDlg] = useState<null | 'transfer' | { rev: string }>(null);
  const reverse = useAction(({ id, reason }: { id: string; reason: string }) => data.reverseTransfer(id, reason), 'Transfer reversed');
  const total = (bal.data ?? []).reduce((a, b) => a + Number(b.balance), 0);
  return (
    <>
      <div className="mb-4 flex items-center justify-between"><Stat label="Total across accounts" value={m.full(total)} />{s.can('account.transfer') && <Button onClick={() => setDlg('transfer')}>Move money</Button>}</div>
      {!bal.data ? <Skeleton className="h-32" /> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{bal.data.filter((b) => b.is_active).map((b) => (
        <Card key={b.account_id}><div className="text-sm text-muted">{b.name}</div><div className="text-2xl font-bold tabular-nums">{m.full(b.balance)}</div><div className="text-xs capitalize text-muted">{b.type.replace('_', ' ')}</div></Card>))}</div>}
      <Card className="mt-4"><CardTitle>Transfers</CardTitle>
        {!tr.data ? <Skeleton className="h-16" /> : tr.data.length === 0 ? <Empty title="No transfers this year" hint="Moving money between accounts is never counted as income or expense." /> :
          <ul className="divide-y divide-line">{tr.data.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 py-3 text-sm"><div><div className="font-medium">{accounts.name(t.from_account_id)} → {accounts.name(t.to_account_id)}</div><div className="text-xs text-muted">{t.transfer_date}{t.memo ? ` · ${t.memo}` : ''}</div></div>
              <div className="flex items-center gap-2"><b className="tabular-nums">{m.full(t.amount)}</b><StatusPill status={t.status} label={label(t.status)} />
                {t.status === 'posted' && s.can('account.transfer') && <button className="text-xs text-bad underline" onClick={() => setDlg({ rev: t.id })}>Reverse</button>}</div></li>))}</ul>}
      </Card>
      {dlg === 'transfer' && <TransferDialog onClose={() => setDlg(null)} />}
      {typeof dlg === 'object' && dlg && <ReasonDialog title="Reverse this transfer" confirm="Reverse" onClose={() => setDlg(null)} onSubmit={(reason) => reverse.mutateAsync({ id: dlg.rev, reason })} />}
    </>
  );
}
function TransferDialog({ onClose }: { onClose: () => void }) {
  const accounts = useLookup('accounts'); const today = useToday(); const [f, setF] = useState({ from: '', to: '', amount: '', date: today, memo: '' });
  const act = useAction(() => data.transfer({ from: f.from, to: f.to, amount: parseAmount(f.amount)!, date: f.date, memo: f.memo }), 'Money moved');
  const opts = accounts.rows.filter((a) => a.is_active).map((a) => ({ value: a.id, label: a.name }));
  return (
    <Modal title="Move money between accounts" onClose={onClose}>
      <div className="grid gap-3"><Field label="From"><Select value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} placeholder="Choose" options={opts} /></Field>
        <Field label="To"><Select value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} placeholder="Choose" options={opts.filter((o) => o.value !== f.from)} /></Field>
        <Field label="Amount"><MoneyInput value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Date"><DateInput value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Note"><TextInput value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} /></Field></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!f.from || !f.to || parseAmount(f.amount) === null || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Move</Button></div>
    </Modal>
  );
}
