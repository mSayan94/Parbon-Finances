'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { useLookup, useStatusLabel } from '@/lib/queries';
import { Back, Card, ErrorBox, PageTitle, Pill, Skeleton, StatusPill } from '@/components/ui';
import { Button, Modal, ReasonDialog, useAction } from '@/components/form';
import type { LedgerEntry, StatementLine } from '@/lib/data/money';

function View() {
  const id = useSearchParams().get('id') ?? ''; const s = useSession(); const m = s.money; const label = useStatusLabel(); const accounts = useLookup('accounts');
  const st = useQuery({ queryKey: ['statements', s.org?.id], queryFn: data.statements });
  const ln = useQuery({ queryKey: ['stlines', s.org?.id, id], queryFn: () => data.statementLines(id), enabled: !!id });
  const sug = useQuery({ queryKey: ['suggest', s.org?.id, id], queryFn: () => data.suggestMatches(id), enabled: !!id });
  const un = useQuery({ queryKey: ['unrec', s.org?.id], queryFn: data.unreconciled });
  const [dlg, setDlg] = useState<null | { match: StatementLine } | { unmatch: string } | { ignore: string }>(null);
  const auto = useAction(() => data.autoMatch(id), 'Matching done'); const fin = useAction(() => data.finishReconciliation(id), 'Reconciliation finished');
  const match = useAction(({ line, entry }: { line: string; entry: string }) => data.matchLine(line, entry), 'Matched');
  const unmatch = useAction(({ line, reason }: { line: string; reason: string }) => data.unmatchLine(line, reason), 'Unmatched');
  const ignore = useAction(({ line, reason }: { line: string; reason: string }) => data.ignoreLine(line, reason), 'Line ignored');
  const stmt = st.data?.find((x) => x.statement_id === id);
  if (ln.error) return <ErrorBox error={ln.error} />; if (!ln.data || !stmt) return <Skeleton className="h-64" />;
  const matchOf = new Map(ln.data.matches.map((x) => [x.line_id, x])); const entryById = new Map((un.data ?? []).map((e) => [e.ledger_entry_id, e]));
  const suggested = new Map((sug.data ?? []).map((x) => [x.line_id, x.ledger_entry_id])); const done = stmt.status !== 'open' && stmt.status !== 'importing';
  return (
    <>
      <Back href="/money/" label="Money" /><PageTitle title={accounts.name(stmt.account_id)} sub={`${stmt.period_start} to ${stmt.period_end}`} right={<StatusPill status={stmt.status} label={label(stmt.status)} />} />
      {s.can('reconcile.manage') && !done && <div className="mb-4 flex gap-2"><Button disabled={auto.isPending} onClick={() => auto.mutate()}>Match automatically</Button><Button tone="quiet" disabled={fin.isPending || stmt.unmatched > 0} onClick={() => fin.mutate()}>Finish</Button>
        {stmt.unmatched > 0 && <span className="self-center text-xs text-muted">{stmt.unmatched} lines left</span>}</div>}
      <Card className="divide-y divide-line !p-0">{ln.data.lines.map((l) => {
        const mt = matchOf.get(l.id); const sg = suggested.get(l.id);
        return (
          <div key={l.id} className="p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="truncate font-medium">{l.description}</div><div className="text-xs text-muted">{l.line_date}{l.reference ? ` · ${l.reference}` : ''}</div></div>
            <div className={`font-bold tabular-nums ${Number(l.amount) < 0 ? 'text-bad' : 'text-good'}`}>{m.full(l.amount)}</div></div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              {l.is_duplicate && <Pill tone="warn">Possible duplicate</Pill>}{l.ignored && <Pill>Ignored</Pill>}{mt && <Pill tone="good">Matched ({mt.method})</Pill>}
              {!done && s.can('reconcile.manage') && (mt ? <button className="text-xs underline" onClick={() => setDlg({ unmatch: l.id })}>Unmatch</button> : !l.ignored && <>
                {sg && entryById.get(sg) && <Button tone="quiet" className="!px-3 !py-1.5" onClick={() => match.mutate({ line: l.id, entry: sg })}>Match suggestion ({entryById.get(sg)!.entry_date})</Button>}
                <button className="text-xs underline" onClick={() => setDlg({ match: l })}>Choose entry</button><button className="text-xs underline" onClick={() => setDlg({ ignore: l.id })}>Ignore</button></>)}</div></div>);
      })}</Card>
      {dlg && 'match' in dlg && <PickEntry line={dlg.match} entries={(un.data ?? []).filter((e) => e.account_id === stmt.account_id)} onClose={() => setDlg(null)} onPick={(e) => { match.mutate({ line: dlg.match.id, entry: e }); setDlg(null); }} />}
      {dlg && 'unmatch' in dlg && <ReasonDialog title="Unmatch this line" confirm="Unmatch" onClose={() => setDlg(null)} onSubmit={(reason) => unmatch.mutateAsync({ line: dlg.unmatch, reason })} />}
      {dlg && 'ignore' in dlg && <ReasonDialog title="Ignore this line" confirm="Ignore" tone="primary" onClose={() => setDlg(null)} onSubmit={(reason) => ignore.mutateAsync({ line: dlg.ignore, reason })} />}
    </>
  );
}
function PickEntry({ line, entries, onPick, onClose }: { line: StatementLine; entries: LedgerEntry[]; onPick: (id: string) => void; onClose: () => void }) {
  const m = useSession().money; const sign = Number(line.amount) >= 0 ? 'in' : 'out';
  const fit = entries.filter((e) => e.direction === sign).sort((a, b) => Math.abs(Number(a.amount) - Math.abs(Number(line.amount))) - Math.abs(Number(b.amount) - Math.abs(Number(line.amount))));
  return (
    <Modal title="Choose the matching book entry" onClose={onClose}>
      <p className="mb-3 text-sm text-muted">{line.description} · {m.full(line.amount)}</p>
      {fit.length === 0 ? <p className="text-sm text-muted">No unmatched book entries for this account.</p> :
        <ul className="divide-y divide-line">{fit.slice(0, 40).map((e) => <li key={e.ledger_entry_id}><button className="flex w-full justify-between py-3 text-left text-sm" onClick={() => onPick(e.ledger_entry_id)}><span>{e.entry_date} · {e.memo ?? e.source_type.replace(/_/g, ' ')}</span><b className="tabular-nums">{m.full(e.amount)}</b></button></li>)}</ul>}
    </Modal>
  );
}
export default function Page() { return <Suspense fallback={<Skeleton className="h-64" />}><View /></Suspense>; }
