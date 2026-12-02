'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { useLookup, useStatusLabel } from '@/lib/queries';
import { parseCsv, toAmount, toIsoDate, type DateFormat } from '@/lib/csv';
import type { ImportLine } from '@/lib/data/money';
import { Card, Empty, Skeleton, StatusPill } from '@/components/ui';
import { Button, Field, Modal, MoneyInput, Select, useAction, useToast } from '@/components/form';

export function Reconcile() {
  const s = useSession(); const label = useStatusLabel(); const accounts = useLookup('accounts');
  const list = useQuery({ queryKey: ['statements', s.org?.id], queryFn: data.statements }); const [imp, setImp] = useState(false);
  return (
    <>
      <div className="mb-4 flex justify-end">{s.can('reconcile.manage') && <Button onClick={() => setImp(true)}>Import a bank statement</Button>}</div>
      {!list.data ? <Skeleton className="h-32" /> : list.data.length === 0 ? <Empty title="No statements yet" hint="Import a CSV from your bank, then match each line to what is in the books." /> :
        <div className="grid gap-3 md:grid-cols-2">{list.data.map((x) => (
          <Link key={x.statement_id} href={`/money/statement/?id=${x.statement_id}`}><Card>
            <div className="flex items-start justify-between"><div><div className="font-semibold">{accounts.name(x.account_id)}</div><div className="text-xs text-muted">{x.period_start} to {x.period_end}</div></div><StatusPill status={x.status} label={label(x.status)} /></div>
            <div className="mt-3 text-sm text-muted">{x.matched} of {x.lines} matched · {x.unmatched} left{x.duplicates ? ` · ${x.duplicates} possible duplicates` : ''}</div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-alt"><div className="h-full bg-primary" style={{ width: `${x.lines ? (x.matched / x.lines) * 100 : 0}%` }} /></div></Card></Link>))}</div>}
      {imp && <ImportDialog onClose={() => setImp(false)} />}
    </>
  );
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const accounts = useLookup('accounts'); const toast = useToast();
  const [rows, setRows] = useState<string[][]>([]); const [name, setName] = useState('');
  const [map, setMap] = useState({ date: '', desc: '', ref: '', amount: '', debit: '', credit: '' }); const [fmt, setFmt] = useState<DateFormat>('DMY'); const [hasHeader, setHasHeader] = useState(true);
  const [account, setAccount] = useState(''); const [opening, setOpening] = useState(''); const [closing, setClosing] = useState('');
  const header = hasHeader ? rows[0] ?? [] : (rows[0] ?? []).map((_, i) => `Column ${i + 1}`); const body = hasHeader ? rows.slice(1) : rows;
  const cols = header.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }));
  const col = (r: string[], k: string) => (k === '' ? '' : (r[Number(k)] ?? ''));
  const parsed = body.map((r) => {
    const date = toIsoDate(col(r, map.date), fmt);
    const amt = map.amount ? toAmount(col(r, map.amount)) : (toAmount(col(r, map.credit)) ?? 0) - (toAmount(col(r, map.debit)) ?? 0);
    return { date, amt, r };
  });
  const good: ImportLine[] = parsed.filter((p) => p.date && p.amt !== null && p.amt !== 0).map((p) => ({ date: p.date!, description: col(p.r, map.desc) || '(no description)', reference: col(p.r, map.ref) || undefined, amount: p.amt as number }));
  const bad = body.length - good.length; const dates = good.map((g) => g.date).sort();
  const o = toAmount(opening); const c = toAmount(closing); const net = Math.round(good.reduce((a, g) => a + g.amount, 0) * 100) / 100;
  const act = useAction(() => data.importStatement({ account, start: dates[0]!, end: dates[dates.length - 1]!, opening: o!, closing: c!, lines: good, fileName: name }), 'Statement imported');
  const read = async (f: File | undefined) => { if (!f) return; setName(f.name); setRows(parseCsv(await f.text())); };
  const ready = account && good.length > 0 && o !== null && c !== null && map.date && map.desc && (map.amount || map.debit || map.credit);
  return (
    <Modal title="Import a bank statement" onClose={onClose} wide>
      <div className="grid gap-3">
        <Field label="CSV file from your bank"><input type="file" accept=".csv,text/csv" onChange={(e) => read(e.target.files?.[0])} className="w-full text-sm" /></Field>
        {rows.length > 0 && <>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} className="h-5 w-5 accent-[var(--primary)]" />First row is a header</label>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date column"><Select value={map.date} onChange={(e) => setMap({ ...map, date: e.target.value })} placeholder="Choose" options={cols} /></Field>
            <Field label="Date written as"><Select value={fmt} onChange={(e) => setFmt(e.target.value as DateFormat)} options={[{ value: 'DMY', label: 'day / month / year' }, { value: 'MDY', label: 'month / day / year' }, { value: 'YMD', label: 'year-month-day' }]} /></Field>
            <Field label="Description column"><Select value={map.desc} onChange={(e) => setMap({ ...map, desc: e.target.value })} placeholder="Choose" options={cols} /></Field>
            <Field label="Reference column"><Select value={map.ref} onChange={(e) => setMap({ ...map, ref: e.target.value })} placeholder="None" options={cols} /></Field>
            <Field label="Amount column (+in / -out)"><Select value={map.amount} onChange={(e) => setMap({ ...map, amount: e.target.value })} placeholder="Use debit/credit" options={cols} /></Field>
            {!map.amount && <><Field label="Money out (debit)"><Select value={map.debit} onChange={(e) => setMap({ ...map, debit: e.target.value })} placeholder="Choose" options={cols} /></Field>
              <Field label="Money in (credit)"><Select value={map.credit} onChange={(e) => setMap({ ...map, credit: e.target.value })} placeholder="Choose" options={cols} /></Field></>}
          </div>
          <Field label="Bank account"><Select value={account} onChange={(e) => setAccount(e.target.value)} placeholder="Choose" options={accounts.rows.filter((a) => a.is_active && a.type === 'bank').map((a) => ({ value: a.id, label: a.name }))} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Opening balance"><MoneyInput value={opening} onChange={(e) => setOpening(e.target.value)} /></Field><Field label="Closing balance"><MoneyInput value={closing} onChange={(e) => setClosing(e.target.value)} /></Field></div>
          <div className="rounded-2xl bg-alt p-3 text-sm">{good.length} lines ready{bad > 0 && <span className="text-warn"> · {bad} skipped (bad date or amount)</span>}{good.length > 0 && <> · {dates[0]} to {dates[dates.length - 1]}</>}
            {o !== null && c !== null && good.length > 0 && Math.abs(o + net - c) > 0.005 && <p className="mt-1 text-warn">Opening plus the lines does not equal the closing balance (off by {Math.abs(Math.round((o + net - c) * 100) / 100)}). Check the mapping.</p>}</div>
        </>}
      </div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button>
        <Button disabled={!ready || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose, onError: (e) => toast(e instanceof Error ? e.message : 'Failed', 'bad') })}>Import {good.length} lines</Button></div>
    </Modal>
  );
}
