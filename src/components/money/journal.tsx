'use client';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup, useToday } from '@/lib/queries';
import { Card, Empty, Pill, SearchBox, Skeleton } from '@/components/ui';
import { Button, DateInput, Field, Modal, MoneyInput, ReasonDialog, Select, TextInput, useAction } from '@/components/form';

export function Journal() {
  const s = useSession(); const m = s.money; const la = useLookup('ledgerAccounts'); const [q, setQ] = useState(''); const [dlg, setDlg] = useState<null | 'post' | { rev: string }>(null);
  const j = useQuery({ queryKey: ['journals', s.org?.id, s.year?.id], queryFn: () => data.journals(s.year!.id) });
  const rev = useAction(({ id, reason }: { id: string; reason: string }) => data.reverseJournal(id, reason), 'Entry reversed');
  const lines = useMemo(() => { const mp = new Map<string, NonNullable<typeof j.data>['lines']>(); (j.data?.lines ?? []).forEach((l) => mp.set(l.entry_id, [...(mp.get(l.entry_id) ?? []), l])); return mp; }, [j.data]);
  const needle = q.trim().toLowerCase(); const rows = (j.data?.entries ?? []).filter((e) => !needle || `${e.entry_no} ${e.memo ?? ''} ${e.source_type}`.toLowerCase().includes(needle));
  const reversed = new Set((j.data?.entries ?? []).map((e) => e.reverses_id).filter(Boolean));
  return (
    <>
      <div className="mb-3 flex gap-2"><SearchBox value={q} onChange={setQ} placeholder="Search entries" />{s.can('journal.post') && <Button onClick={() => setDlg('post')}>Manual entry</Button>}</div>
      <p className="mb-3 text-xs text-muted">Every donation, payment and transfer posts here automatically. Posted entries cannot be edited: reverse them instead.</p>
      {!j.data ? <Skeleton className="h-40" /> : rows.length === 0 ? <Empty title="No journal entries" /> : <div className="grid gap-3">{rows.map((e) => (
        <Card key={e.id}><div className="flex items-start justify-between gap-3"><div><div className="font-semibold">{e.entry_no} <span className="font-normal text-muted">· {e.entry_date}</span></div><div className="text-sm text-muted">{e.memo ?? e.source_type.replace(/_/g, ' ')}</div></div>
          <div className="flex items-center gap-2">{e.reverses_id && <Pill tone="warn">Reversal</Pill>}{reversed.has(e.id) && <Pill>Reversed</Pill>}
            {s.can('journal.post') && !e.reverses_id && !reversed.has(e.id) && <button className="text-xs text-bad underline" onClick={() => setDlg({ rev: e.id })}>Reverse</button>}</div></div>
          <table className="mt-2 w-full text-sm"><tbody>{(lines.get(e.id) ?? []).map((l, i) => (
            <tr key={i} className="border-t border-line"><td className="py-1.5">{la.rows.find((a) => a.id === l.ledger_account_id)?.name ?? ''}</td><td className="text-right tabular-nums">{Number(l.debit) ? m.full(l.debit) : ''}</td><td className="text-right tabular-nums">{Number(l.credit) ? m.full(l.credit) : ''}</td></tr>))}</tbody>
            <thead className="text-xs text-muted"><tr><th className="text-left font-normal"> </th><th className="text-right font-normal">Debit</th><th className="text-right font-normal">Credit</th></tr></thead></table></Card>))}</div>}
      {dlg === 'post' && <PostDialog onClose={() => setDlg(null)} />}
      {typeof dlg === 'object' && dlg && <ReasonDialog title="Reverse this entry" confirm="Reverse" onClose={() => setDlg(null)} onSubmit={(reason) => rev.mutateAsync({ id: dlg.rev, reason })} />}
    </>
  );
}
function PostDialog({ onClose }: { onClose: () => void }) {
  const la = useLookup('ledgerAccounts'); const today = useToday(); const [date, setDate] = useState(today); const [memo, setMemo] = useState(''); const [key] = useState(() => crypto.randomUUID());
  const [rows, setRows] = useState([{ code: '', debit: '', credit: '' }, { code: '', debit: '', credit: '' }]);
  const num = (v: string) => (v ? parseAmount(v) : 0); const dr = rows.reduce((a, r) => a + (num(r.debit) ?? 0), 0); const cr = rows.reduce((a, r) => a + (num(r.credit) ?? 0), 0);
  const bad = rows.some((r) => num(r.debit) === null || num(r.credit) === null || !r.code); const balanced = Math.abs(dr - cr) < 0.005 && dr > 0;
  const act = useAction(() => data.postJournal({ date, memo, key, lines: rows.map((r) => ({ account_code: r.code, debit: num(r.debit) ?? 0, credit: num(r.credit) ?? 0 })) }), 'Entry posted');
  const set = (i: number, k: 'code' | 'debit' | 'credit', v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <Modal title="Manual journal entry" onClose={onClose} wide>
      <div className="grid gap-3"><div className="grid grid-cols-2 gap-3"><Field label="Date"><DateInput value={date} onChange={(e) => setDate(e.target.value)} /></Field><Field label="Description"><TextInput value={memo} onChange={(e) => setMemo(e.target.value)} /></Field></div>
        {rows.map((r, i) => <div key={i} className="grid grid-cols-[1fr_5.5rem_5.5rem] gap-2"><Select aria-label="Account" value={r.code} onChange={(e) => set(i, 'code', e.target.value)} placeholder="Account" options={la.rows.filter((a) => a.is_active).map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }))} />
          <MoneyInput aria-label="Debit" placeholder="Debit" value={r.debit} onChange={(e) => set(i, 'debit', e.target.value)} /><MoneyInput aria-label="Credit" placeholder="Credit" value={r.credit} onChange={(e) => set(i, 'credit', e.target.value)} /></div>)}
        <button className="text-left text-sm font-semibold text-primary" onClick={() => setRows([...rows, { code: '', debit: '', credit: '' }])}>+ Add a line</button>
        <p className={`text-sm ${balanced ? 'text-good' : 'text-warn'}`}>Debits {dr.toFixed(2)} · Credits {cr.toFixed(2)} {balanced ? '· balanced' : '· must be equal'}</p></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!balanced || bad || !memo.trim() || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Post</Button></div>
    </Modal>
  );
}
