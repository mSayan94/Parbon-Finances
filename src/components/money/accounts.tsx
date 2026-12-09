'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup, useStatusLabel, useToday } from '@/lib/queries';
import { Card, CardTitle, Empty, Skeleton, Stat, StatusPill } from '@/components/ui';
import { Button, DateInput, Field, Modal, MoneyInput, ReasonDialog, TextInput, useAction } from '@/components/form';

export function Accounts() {
  const s = useSession(); const m = s.money; const label = useStatusLabel(); const accounts = useLookup('accounts');
  const bal = useQuery({ queryKey: ['balances', s.org?.id], queryFn: data.balances });
  const tr = useQuery({ queryKey: ['transfers', s.org?.id, s.year?.id], queryFn: () => data.transfers(s.year!.id) });
  const [dlg, setDlg] = useState<null | 'transfer' | { rev: string }>(null);
  const reverse = useAction(({ id, reason }: { id: string; reason: string }) => data.reverseTransfer(id, reason), 'Transfer reversed');
  const total = (bal.data ?? []).reduce((a, b) => a + Number(b.balance), 0);
  return (
    <>
      <div className="mb-4 flex items-center justify-between"><Stat label="Total across accounts" value={m.full(total)} />{s.can('account.transfer') && <Button onClick={() => setDlg('transfer')}>Transfer Cash to Bank</Button>}</div>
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
  const s = useSession(); const m = s.money; const accounts = useLookup('accounts'); const today = useToday();
  const bal = useQuery({ queryKey: ['balances', s.org?.id], queryFn: data.balances });
  const live = accounts.rows.filter((a) => a.is_active);
  const cash = live.find((a) => a.type === 'cash'); const bank = live.find((a) => a.type === 'bank');
  const [f, setF] = useState({ amount: '', date: today, memo: '' });
  const held = Number((bal.data ?? []).find((b) => b.account_id === cash?.id)?.balance ?? 0);
  const amt = parseAmount(f.amount);
  const act = useAction(() => data.transfer({ from: cash!.id, to: bank!.id, amount: amt!, date: f.date, memo: f.memo }), 'Cash deposited to Bank');
  return (
    <Modal title="Transfer Cash to Bank" onClose={onClose}>
      {!cash || !bank ? <p className="text-sm text-muted">A Cash account and a Bank account are both needed.</p> : (
        <div className="grid gap-3"><p className="text-xs text-muted">Cash available: <span className="num">{m.full(held)}</span>. This moves money between your own accounts; it is not income or spending.</p>
          <Field label="Amount deposited"><MoneyInput value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label="Date of deposit"><DateInput value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label="Reference or note (optional)"><TextInput value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} /></Field>
          {amt !== null && amt > held && <p className="text-xs text-bad">That is more than the Cash held.</p>}</div>)}
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!cash || !bank || amt === null || amt > held || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Confirm deposit</Button></div>
    </Modal>
  );
}
