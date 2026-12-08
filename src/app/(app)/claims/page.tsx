'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { uploadProof } from '@/lib/data/proof';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup, useProofRules, useTab, useToday } from '@/lib/queries';
import { t } from '@/lib/i18n';
import { Card, Empty, ErrorBox, PageTitle, Pill, Skeleton, Tabs } from '@/components/ui';
import { Button, DateInput, Field, Modal, MoneyInput, ReasonDialog, Select, TextInput, useAction, useToast } from '@/components/form';
import { emptyProof, ProofPicker, type ProofChoice } from '@/components/proof';

const TABS = ['reimbursements', 'd2v'] as const;
export default function Claims() {
  const s = useSession(); const [tab, setTab] = useTab<(typeof TABS)[number]>('reimbursements', TABS); const [form, setForm] = useState(false);
  // Arriving from the Home tile (?new=1) opens the direct payment form straight away.
  useEffect(() => { if (new URLSearchParams(window.location.search).get('new') === '1' && s.can('expense.d2v_submit')) setForm(true); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <PageTitle title={t.claims.title} sub={t.claims.sub} right={s.can(tab === 'd2v' ? 'expense.d2v_submit' : 'expense.submit') ? <Button onClick={() => setForm(true)}>{tab === 'd2v' ? t.claims.newD2v : t.claims.newReimb}</Button> : undefined} />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'reimbursements', label: t.claims.reimbursements }, { id: 'd2v', label: t.claims.d2v }]} />
      {tab === 'reimbursements' ? <Reimbursements /> : <D2v />}
      {form && <ClaimForm kind={tab === 'd2v' ? 'd2v' : 'reimbursement'} onClose={() => setForm(false)} />}
    </>
  );
}

function Reimbursements() {
  const s = useSession(); const m = s.money; const members = useLookup('members'); const modes = useLookup('modes'); const [dlg, setDlg] = useState<{ id: string; mode: 'return' | 'reject' } | null>(null); const [pay, setPay] = useState<string | null>(null); const [fix, setFix] = useState<{ id: string; amount: string } | null>(null);
  const today = useToday(); const resub = useAction(({ id, amount }: { id: string; amount: number }) => data.resubmitReimbursement({ id, amount, paidOn: today }), t.resubmit.done);
  const q = useQuery({ queryKey: ['reimbursements', s.org?.id, s.year?.id], queryFn: () => data.reimbursements(s.year!.id), enabled: !!s.year });
  const approve = useAction((id: string) => data.approveReimbursement(id), t.claims.done);
  const act = useAction(({ id, mode, reason }: { id: string; mode: 'return' | 'reject'; reason: string }) => (mode === 'return' ? data.returnReimbursement(id, reason) : data.rejectReimbursement(id, reason)), t.claims.done);
  const paid = useAction(({ id, modeId }: { id: string; modeId: string }) => data.markReimbursementPaid(id, modeId), t.claims.done);
  if (q.isLoading) return <Skeleton className="h-24" />; if (q.error) return <ErrorBox error={q.error} />;
  const rows = q.data ?? []; if (rows.length === 0) return <Empty title={t.claims.none} />;
  const approver = s.can('expense.approve'); const payer = s.can('expense.pay');
  return (
    <>
      <ul className="grid gap-2">{rows.map((r) => (
        <li key={r.id}><Card><div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><div className="truncate text-sm font-semibold">{r.expenses?.description}</div><div className="text-xs text-muted">{[r.expenses?.doc_no, members.name(r.created_for), r.paid_to_vendor_on].filter(Boolean).join(' • ')}</div>
            {r.returned_reason && <p className="mt-1 text-xs text-bad">{r.returned_reason}</p>}</div>
          <div className="text-right"><span className="num block text-lg">{m.full(r.amount)}</span><Pill tone={r.status === 'paid' ? 'good' : r.status === 'rejected' || r.status === 'cancelled' ? 'bad' : 'warn'}>{r.status.replace('_', ' ')}</Pill></div></div>
          <div className="mt-3 flex flex-wrap gap-2">
            {approver && r.status === 'pending_approval' && <><Button disabled={approve.isPending} onClick={() => approve.mutate(r.id)}>{t.claims.approve}</Button>
              <Button tone="quiet" onClick={() => setDlg({ id: r.id, mode: 'return' })}>{t.claims.return}</Button><Button tone="danger" onClick={() => setDlg({ id: r.id, mode: 'reject' })}>{t.claims.reject}</Button></>}
            {r.status === 'returned' && r.created_for === s.session?.user.id && <Button onClick={() => setFix({ id: r.id, amount: String(r.amount) })}>{t.resubmit.button}</Button>}
            {payer && r.status === 'pending_disbursement' && <Button onClick={() => setPay(r.id)}>{t.claims.markPaid}</Button>}</div></Card></li>))}</ul>
      {dlg && <ReasonDialog title={dlg.mode === 'return' ? t.claims.returnTitle : t.claims.rejectTitle} confirm={dlg.mode === 'return' ? t.claims.return : t.claims.reject} onClose={() => setDlg(null)} onSubmit={(reason) => act.mutateAsync({ id: dlg.id, mode: dlg.mode, reason })} />}
      {fix && <Modal title={t.resubmit.title} onClose={() => setFix(null)}><Field label={t.claims.amountClaim}><MoneyInput value={fix.amount} onChange={(e) => setFix({ ...fix, amount: e.target.value })} /></Field>
        <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={() => setFix(null)}>Cancel</Button><Button disabled={parseAmount(fix.amount) === null || resub.isPending} onClick={() => resub.mutate({ id: fix.id, amount: parseAmount(fix.amount)! }, { onSuccess: () => setFix(null) })}>{t.resubmit.button}</Button></div></Modal>}
      {pay && <Modal title={t.claims.markPaid} onClose={() => setPay(null)}><Field label={t.claims.mode}><Select placeholder="Choose" onChange={(e) => { if (e.target.value) { paid.mutate({ id: pay, modeId: e.target.value }, { onSuccess: () => setPay(null) }); } }} options={modes.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} /></Field></Modal>}
    </>
  );
}

function D2v() {
  const s = useSession(); const m = s.money; const vendors = useLookup('vendors'); const members = useLookup('members'); const [ret, setRet] = useState<string | null>(null); const [fix, setFix] = useState<{ id: string; description: string; amount: string; categoryId: string; vendorId: string | null } | null>(null);
  const resub = useAction((a: { id: string; description: string; amount: number; categoryId: string; vendorId: string | null }) => data.resubmitExpense(a), t.resubmit.done);
  const q = useQuery({ queryKey: ['d2v', s.org?.id, s.year?.id], queryFn: () => data.d2vPending(s.year!.id), enabled: !!s.year });
  const verify = useAction((id: string) => data.verifyD2v(id), t.claims.done);
  const [ov, setOv] = useState<{ id: string; amount: string; reason: string } | null>(null);
  const override = useAction((a: { id: string; amount: number; reason: string }) => data.overrideD2vAmount(a.id, a.amount, a.reason), t.claims.done);
  const back = useAction(({ id, reason }: { id: string; reason: string }) => data.returnExpense(id, reason), t.claims.done);
  if (q.isLoading) return <Skeleton className="h-24" />; if (q.error) return <ErrorBox error={q.error} />;
  const rows = q.data ?? []; if (rows.length === 0) return <Empty title={t.claims.none} />;
  const canVerify = s.canAny('expense.verify_d2v', 'expense.approve');
  return (
    <>
      <ul className="grid gap-2">{rows.map((e) => (
        <li key={e.id}><Card className="flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{e.description}</div><div className="text-xs text-muted">{[e.doc_no, vendors.name(e.vendor_id), members.name(e.requested_by), e.bill_date].filter(Boolean).join(' • ')}</div></div>
          <span className="num text-base">{m.full(e.bill_amount)}</span><Pill tone={e.status === 'returned' ? 'bad' : 'warn'}>{e.status.replace('_', ' ')}</Pill>
          {e.status === 'returned' && e.requested_by === s.session?.user.id && <Button onClick={() => setFix({ id: e.id, description: e.description, amount: String(e.bill_amount), categoryId: e.category_id, vendorId: e.vendor_id })}>{t.resubmit.button}</Button>}
          {canVerify && e.status === 'pending_verification' && e.requested_by !== s.session?.user.id && <><Button disabled={verify.isPending} onClick={() => verify.mutate(e.id)}>{t.claims.verify}</Button><Button tone="quiet" onClick={() => setRet(e.id)}>{t.claims.return}</Button><Button tone="quiet" onClick={() => setOv({ id: e.id, amount: String(e.bill_amount), reason: '' })}>{t.claims.changeAmount}</Button></>}</Card></li>))}</ul>
      {ov && <Modal title={t.claims.changeAmountTitle} onClose={() => setOv(null)}><div className="grid gap-3"><Field label={t.claims.amountBill}><MoneyInput value={ov.amount} onChange={(e) => setOv({ ...ov, amount: e.target.value })} /></Field><Field label="Reason"><TextInput value={ov.reason} onChange={(e) => setOv({ ...ov, reason: e.target.value })} /></Field></div>
        <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={() => setOv(null)}>Cancel</Button><Button disabled={parseAmount(ov.amount) === null || !ov.reason.trim() || override.isPending} onClick={() => override.mutate({ id: ov.id, amount: parseAmount(ov.amount)!, reason: ov.reason.trim() }, { onSuccess: () => setOv(null) })}>Save</Button></div></Modal>}
      {ret && <ReasonDialog title={t.claims.returnTitle} confirm={t.claims.return} onClose={() => setRet(null)} onSubmit={(reason) => back.mutateAsync({ id: ret, reason })} />}
      {fix && <Modal title={t.resubmit.title} onClose={() => setFix(null)}><div className="grid gap-3"><Field label={t.claims.description}><TextInput value={fix.description} onChange={(e) => setFix({ ...fix, description: e.target.value })} /></Field><Field label={t.claims.amountBill}><MoneyInput value={fix.amount} onChange={(e) => setFix({ ...fix, amount: e.target.value })} /></Field></div>
        <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={() => setFix(null)}>Cancel</Button><Button disabled={parseAmount(fix.amount) === null || !fix.description.trim() || resub.isPending} onClick={() => resub.mutate({ id: fix.id, description: fix.description.trim(), amount: parseAmount(fix.amount)!, categoryId: fix.categoryId, vendorId: fix.vendorId }, { onSuccess: () => setFix(null) })}>{t.resubmit.button}</Button></div></Modal>}
    </>
  );
}

function ClaimForm({ kind, onClose }: { kind: 'reimbursement' | 'd2v'; onClose: () => void }) {
  const s = useSession(); const toast = useToast(); const today = useToday(); const rules = useProofRules(); const kinds = useLookup('proofKinds');
  const cats = useLookup('expenseCategories'); const vendors = useLookup('vendors'); const modes = useLookup('modes'); const events = useLookup('events');
  const [f, setF] = useState({ category: '', vendor: '', description: '', bill: '', paid: '', invoice: '', date: '', mode: '', ref: '', event: '', unplanned: '', why: '' });
  const [bill, setBill] = useState<ProofChoice>(emptyProof); const [pay, setPay] = useState<ProofChoice>(emptyProof); const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const first = kinds.rows.find((k) => k.is_active)?.id ?? '';
  const up = async (p: ProofChoice) => (p.file ? uploadProof(p.file, p.kindId || first, s.session!.user.id, rules) : null);
  const go = async () => {
    const billAmt = parseAmount(f.bill); const paidAmt = parseAmount(f.paid || f.bill);
    if (!f.category || !f.vendor || !f.description.trim() || billAmt === null || paidAmt === null) { toast('Fill in the category, vendor, what it was for and the amounts', 'bad'); return; }
    setBusy(true);
    try {
      const billProof = await up(bill);
      if (kind === 'reimbursement') await data.submitReimbursement({ yearId: s.year!.id, categoryId: f.category, vendorId: f.vendor, description: f.description.trim(), billAmount: billAmt, claimAmount: paidAmt, invoiceNo: f.invoice, billDate: f.date || undefined, paidOn: f.date || today, eventId: f.event || null, unplannedReason: f.unplanned, proof: billProof });
      else { if (!f.mode) { toast('Choose the payment mode', 'bad'); setBusy(false); return; }
        await data.recordD2v({ yearId: s.year!.id, categoryId: f.category, vendorId: f.vendor, description: f.description.trim(), billAmount: billAmt, payAmount: paidAmt, modeId: f.mode, paidOn: f.date || today, invoiceNo: f.invoice, billDate: f.date || undefined, txnRef: f.ref, eventId: f.event || null, billProof, paymentProof: await up(pay), justification: f.why }); }
      toast(t.claims.saved); void s; onClose();
    } catch (e) { toast(e instanceof Error ? e.message : 'Failed', 'bad'); setBusy(false); }
  };
  return (
    <Modal title={kind === 'd2v' ? t.claims.newD2v : t.claims.newReimb} onClose={onClose} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t.claims.category}><Select value={f.category} onChange={set('category')} placeholder="Choose" options={cats.rows.filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.name }))} /></Field>
        <Field label={t.claims.vendor}><Select value={f.vendor} onChange={set('vendor')} placeholder="Choose" options={vendors.rows.filter((v) => v.is_active).map((v) => ({ value: v.id, label: v.name }))} /></Field>
        <div className="sm:col-span-2"><Field label={t.claims.description}><TextInput value={f.description} onChange={set('description')} /></Field></div>
        <Field label={t.claims.amountBill}><MoneyInput value={f.bill} onChange={set('bill')} /></Field>
        <Field label={kind === 'd2v' ? t.claims.paidOn : t.claims.amountClaim}>{kind === 'd2v' ? <DateInput value={f.date || today} onChange={set('date')} /> : <MoneyInput value={f.paid} onChange={set('paid')} />}</Field>
        {kind === 'd2v' && <><Field label={t.claims.amountClaim}><MoneyInput value={f.paid} onChange={set('paid')} /></Field>
          <Field label={t.claims.mode}><Select value={f.mode} onChange={set('mode')} placeholder="Choose" options={modes.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} /></Field>
          <Field label={t.claims.ref}><TextInput value={f.ref} onChange={set('ref')} /></Field></>}
        <Field label={t.claims.invoice}><TextInput value={f.invoice} onChange={set('invoice')} /></Field>
        <Field label="Event"><Select value={f.event} onChange={set('event')} placeholder="None" options={events.rows.filter((e) => e.year_id === s.year?.id).map((e) => ({ value: e.id, label: e.name }))} /></Field>
        {kind === 'reimbursement' && <Field label={t.claims.unplanned}><TextInput value={f.unplanned} onChange={set('unplanned')} /></Field>}
      </div>
      <div className="mt-3 grid gap-3"><ProofPicker value={bill} onChange={setBill} label="Bill" />{kind === 'd2v' && <><ProofPicker value={pay} onChange={setPay} label="Payment proof" /><Field label={t.claims.justification}><TextInput value={f.why} onChange={set('why')} /></Field></>}</div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={go}>{busy ? '…' : 'Save'}</Button></div>
    </Modal>
  );
}
