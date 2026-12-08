'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { useLookup, useTab, useToday } from '@/lib/queries';
import { t } from '@/lib/i18n';
import { Card, Empty, ErrorBox, PageTitle, Pill, Skeleton, Tabs } from '@/components/ui';
import { Button, DateInput, Field, ReasonDialog, TextInput, useAction } from '@/components/form';

const TABS = ['donations', 'handover'] as const;
export default function Validation() {
  const s = useSession(); const [tab, setTab] = useTab<(typeof TABS)[number]>('donations', TABS);
  return (
    <>
      <PageTitle title={t.validation.title} sub={t.validation.sub} />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'donations', label: t.validation.donations }, { id: 'handover', label: t.validation.handover }]} />
      {tab === 'donations' ? (s.can('donation.verify') ? <Donations /> : <Empty title={t.validation.onlyTreasurer} />) : <Handover />}
    </>
  );
}

function Donations() {
  const s = useSession(); const m = s.money; const donors = useLookup('donors'); const modes = useLookup('modes'); const [sel, setSel] = useState<string[]>([]); const [rej, setRej] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['pending-donations', s.org?.id, s.year?.id], queryFn: () => data.pendingDonations(s.year!.id), enabled: !!s.year });
  const one = useAction((id: string) => data.verifyDonation(id), t.validation.done);
  const many = useAction((ids: string[] | undefined) => data.verifyDonations(s.year!.id, ids), t.validation.done);
  const reject = useAction(({ id, reason }: { id: string; reason: string }) => data.rejectDonation(id, reason), t.validation.rejected);
  const rows = q.data ?? []; const toggle = (id: string) => setSel((x) => (x.includes(id) ? x.filter((i) => i !== id) : [...x, id]));
  if (q.isLoading) return <Skeleton className="h-24" />; if (q.error) return <ErrorBox error={q.error} />;
  if (rows.length === 0) return <Empty title={t.validation.none} />;
  return (
    <>
      <div className="mb-3 flex flex-wrap justify-end gap-2">
        <Button tone="quiet" disabled={sel.length === 0 || many.isPending} onClick={() => many.mutate(sel, { onSuccess: () => setSel([]) })}>{t.validation.validateSelected} ({sel.length})</Button>
        <Button disabled={many.isPending} onClick={() => many.mutate(undefined)}>{t.validation.validateAll}</Button></div>
      <ul className="grid gap-2">{rows.map((d) => (
        <li key={d.id}><Card className="flex flex-wrap items-center gap-3">
          <input type="checkbox" className="h-5 w-5" aria-label={d.doc_no} checked={sel.includes(d.id)} onChange={() => toggle(d.id)} />
          <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{donors.name(d.pledges?.donor_id)}</div><div className="text-xs text-muted">{[d.doc_no, d.received_on, modes.name(d.mode_id), d.txn_ref].filter(Boolean).join(' • ')}</div></div>
          <span className="num text-base">{m.full(d.amount)}</span>
          <Button disabled={one.isPending} onClick={() => one.mutate(d.id)}>{t.validation.validate}</Button>
          <Button tone="danger" onClick={() => setRej(d.id)}>{t.validation.reject}</Button>
        </Card></li>))}</ul>
      {rej && <ReasonDialog title={t.validation.rejectTitle} confirm={t.validation.reject} onClose={() => setRej(null)} onSubmit={(reason) => reject.mutateAsync({ id: rej, reason })} />}
    </>
  );
}

function Handover() {
  const s = useSession(); const m = s.money; const donors = useLookup('donors'); const members = useLookup('members'); const today = useToday(); const me = s.session?.user.id;
  const [sel, setSel] = useState<string[]>([]); const [date, setDate] = useState(''); const [notes, setNotes] = useState(''); const [dis, setDis] = useState<string | null>(null);
  const cash = useQuery({ queryKey: ['unhanded', s.org?.id, s.year?.id], queryFn: () => data.unhandedCash(s.year!.id), enabled: !!s.year });
  const hand = useQuery({ queryKey: ['handovers', s.org?.id, s.year?.id], queryFn: () => data.handovers(s.year!.id), enabled: !!s.year });
  const submit = useAction(() => data.submitHandover({ yearId: s.year!.id, ids: sel, date: date || today, notes }), t.validation.handoverDone);
  const rec = useAction(({ id, accept, reason }: { id: string; accept: boolean; reason?: string }) => data.reconcileHandover(id, accept, reason), t.validation.accepted);
  const mine = (cash.data ?? []).filter((c) => c.collector_id === me || s.can('donation.verify')); const total = mine.filter((c) => sel.includes(c.donation_payment_id)).reduce((a, c) => a + Number(c.amount), 0);
  const canRec = s.canAny('donation.verify', 'expense.pay'); const pend = (hand.data ?? []).filter((h) => h.status === 'pending');
  return (
    <div className="grid gap-6">
      <section><h2 className="mb-2 text-base font-medium">{t.validation.unhanded}</h2>
        {cash.isLoading ? <Skeleton className="h-16" /> : mine.length === 0 ? <Empty title={t.validation.noCash} /> : <>
          <ul className="grid gap-2">{mine.map((c) => (
            <li key={c.donation_payment_id}><Card className="flex items-center gap-3">
              <input type="checkbox" className="h-5 w-5" aria-label={c.doc_no} checked={sel.includes(c.donation_payment_id)} onChange={() => setSel((x) => (x.includes(c.donation_payment_id) ? x.filter((i) => i !== c.donation_payment_id) : [...x, c.donation_payment_id]))} />
              <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{donors.name(c.donor_id)}</div><div className="text-xs text-muted">{c.doc_no} • {c.received_on}</div></div><span className="num">{m.full(c.amount)}</span></Card></li>))}</ul>
          <div className="mt-3 grid gap-3 sm:grid-cols-3"><Field label={t.validation.handoverDate}><DateInput value={date || today} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label={t.claims.description}><TextInput value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <div className="flex items-end justify-between gap-2"><span className="text-sm">{t.validation.total}: <strong className="num">{m.full(total)}</strong></span>
              <Button disabled={sel.length === 0 || submit.isPending} onClick={() => submit.mutate(undefined, { onSuccess: () => setSel([]) })}>{t.validation.submitHandover}</Button></div></div></>}
      </section>
      {canRec && <section><h2 className="mb-2 text-base font-medium">{t.validation.pendingHandovers}</h2>
        {pend.length === 0 ? <Empty title={t.validation.noHandovers} /> : <ul className="grid gap-2">{pend.map((h) => (
          <li key={h.id}><Card className="flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><div className="text-sm font-semibold">{members.name(h.collector_id)}</div><div className="text-xs text-muted">{h.handover_date}{h.notes ? ` • ${h.notes}` : ''}</div></div>
            <span className="num text-base">{m.full(h.total_amount)}</span><Pill tone="warn">{h.status}</Pill>
            <Button disabled={rec.isPending} onClick={() => rec.mutate({ id: h.id, accept: true })}>{t.validation.accept}</Button><Button tone="danger" onClick={() => setDis(h.id)}>{t.validation.dispute}</Button></Card></li>))}</ul>}</section>}
      {dis && <ReasonDialog title={t.validation.disputeTitle} confirm={t.validation.dispute} onClose={() => setDis(null)} onSubmit={(reason) => rec.mutateAsync({ id: dis, accept: false, reason })} />}
    </div>
  );
}
