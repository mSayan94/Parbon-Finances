'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup, useToday } from '@/lib/queries';
import { t } from '@/lib/i18n';
import { proofUrl } from '@/lib/data/proof';
import { Card, Empty, ErrorBox, Pill, Skeleton } from '@/components/ui';
import { Button, Field, Modal, MoneyInput, ReasonDialog, Select, TextInput, useAction } from '@/components/form';

/** Decide on a claim: who is paid, how much, and the bill itself. Nothing moves until the person clicks Approve and Settle. */
function SettleDialog({ claim, onClose, onSettle, busy }: { claim: { id: string; expenseId: string; payee: string; amount: number }; onClose: () => void; onSettle: (modeId: string) => void; busy: boolean }) {
  const s = useSession(); const m = s.money; const modes = useLookup('modes'); const [mode, setMode] = useState('');
  const proofs = useQuery({ queryKey: ['claimproofs', claim.expenseId], queryFn: async () => { const rows = await data.expenseProofs(claim.expenseId); return Promise.all(rows.map(async (a) => ({ ...a, url: await proofUrl(a.storage_path).catch(() => '') }))); } });
  return (
    <Modal title="Approve and Settle" onClose={onClose}>
      <dl className="mb-3 grid gap-1 text-sm"><div className="flex justify-between"><dt className="text-muted">Pay to</dt><dd className="font-semibold">{claim.payee}</dd></div><div className="flex justify-between"><dt className="text-muted">Amount</dt><dd className="num font-semibold">{m.full(claim.amount)}</dd></div></dl>
      <div className="mb-3 grid gap-2">{proofs.isLoading ? <Skeleton className="h-24" /> : (proofs.data ?? []).length === 0 ? <p className="text-xs text-muted">No bill image attached.</p> : (proofs.data ?? []).map((a) => a.mime.startsWith('image/') && a.url
        ? <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer"><img src={a.url} alt={`Bill: ${a.file_name}`} className="max-h-64 w-full rounded-2xl border border-line object-contain" /></a>
        : <a key={a.id} href={a.url || undefined} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-primary underline">{a.file_name}</a>)}</div>
      <p className="mb-3 text-xs text-muted">Settling posts the claim as an expense and takes it from the account of the payment mode you choose. Do this after you have paid {claim.payee}.</p>
      <Field label={t.claims.mode}><Select placeholder="Choose" value={mode} onChange={(e) => setMode(e.target.value)} options={modes.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} /></Field>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!mode || busy} onClick={() => onSettle(mode)}>Approve and Settle</Button></div>
    </Modal>
  );
}

/** Claims on one bill, or (without `expenseId`) all claims of the year. */
export function Reimbursements({ expenseId }: { expenseId?: string } = {}) {
  const s = useSession(); const m = s.money; const members = useLookup('members'); const modes = useLookup('modes'); const [dlg, setDlg] = useState<{ id: string; mode: 'return' | 'reject' } | null>(null); const [fix, setFix] = useState<{ id: string; amount: string } | null>(null);
  const today = useToday(); const resub = useAction(({ id, amount }: { id: string; amount: number }) => data.resubmitReimbursement({ id, amount, paidOn: today }), t.resubmit.done);
  const q = useQuery({ queryKey: ['reimbursements', s.org?.id, s.year?.id, expenseId ?? 'all'], queryFn: () => (expenseId ? data.reimbursementsOf(expenseId) : data.reimbursements(s.year!.id)), enabled: !!s.year });
  const [settle, setSettle] = useState<{ id: string; expenseId: string; payee: string; amount: number } | null>(null);
  const approve = useAction(({ id, modeId }: { id: string; modeId: string }) => data.approveReimbursementAndPay(id, modeId), 'Settled');
  const act = useAction(({ id, mode, reason }: { id: string; mode: 'return' | 'reject'; reason: string }) => (mode === 'return' ? data.returnReimbursement(id, reason) : data.rejectReimbursement(id, reason)), t.claims.done);
  if (q.isLoading) return <Skeleton className="h-24" />; if (q.error) return <ErrorBox error={q.error} />;
  const rows = q.data ?? []; if (rows.length === 0) return expenseId ? null : <Empty title={t.claims.none} />;
  const approver = s.can('expense.approve'); const payer = s.can('expense.pay');
  return (
    <>
      <ul className="grid gap-2">{rows.map((r) => (
        <li key={r.id}><Card><div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><div className="truncate text-sm font-semibold">{expenseId ? `Claim by ${members.name(r.created_for)}` : r.expenses?.description}</div><div className="text-xs text-muted">{[expenseId ? null : r.expenses?.doc_no, expenseId ? null : members.name(r.created_for), r.paid_to_vendor_on].filter(Boolean).join(' • ')}</div>
            {r.returned_reason && <p className="mt-1 text-xs text-bad">{r.returned_reason}</p>}</div>
          <div className="text-right"><span className="num block text-lg">{m.full(r.amount)}</span><Pill tone={r.status === 'paid' ? 'good' : r.status === 'rejected' || r.status === 'cancelled' ? 'bad' : 'warn'}>{r.status.replace('_', ' ')}</Pill></div></div>
          <div className="mt-3 flex flex-wrap gap-2">
            {approver && payer && ['pending_approval', 'pending_disbursement'].includes(r.status) && <Button disabled={approve.isPending} onClick={() => setSettle({ id: r.id, expenseId: r.expense_id, payee: members.name(r.created_for), amount: Number(r.amount) })}>Approve and Settle</Button>}
            {approver && r.status === 'pending_approval' && <><Button tone="quiet" onClick={() => setDlg({ id: r.id, mode: 'return' })}>{t.claims.return}</Button><Button tone="danger" onClick={() => setDlg({ id: r.id, mode: 'reject' })}>{t.claims.reject}</Button></>}
            {r.status === 'returned' && r.created_for === s.session?.user.id && <Button onClick={() => setFix({ id: r.id, amount: String(r.amount) })}>{t.resubmit.button}</Button>}</div></Card></li>))}</ul>
      {dlg && <ReasonDialog title={dlg.mode === 'return' ? t.claims.returnTitle : t.claims.rejectTitle} confirm={dlg.mode === 'return' ? t.claims.return : t.claims.reject} onClose={() => setDlg(null)} onSubmit={(reason) => act.mutateAsync({ id: dlg.id, mode: dlg.mode, reason })} />}
      {fix && <Modal title={t.resubmit.title} onClose={() => setFix(null)}><Field label={t.claims.amountClaim}><MoneyInput value={fix.amount} onChange={(e) => setFix({ ...fix, amount: e.target.value })} /></Field>
        <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={() => setFix(null)}>Cancel</Button><Button disabled={parseAmount(fix.amount) === null || resub.isPending} onClick={() => resub.mutate({ id: fix.id, amount: parseAmount(fix.amount)! }, { onSuccess: () => setFix(null) })}>{t.resubmit.button}</Button></div></Modal>}
      {settle && <SettleDialog claim={settle} onClose={() => setSettle(null)} onSettle={(modeId) => approve.mutate({ id: settle.id, modeId }, { onSuccess: () => setSettle(null) })} busy={approve.isPending} />}
    </>
  );
}

/** Direct vendor payments waiting for verification or correction; with `expenseId`, only that bill. */
export function D2v({ expenseId }: { expenseId?: string } = {}) {
  const s = useSession(); const m = s.money; const vendors = useLookup('vendors'); const members = useLookup('members'); const [ret, setRet] = useState<string | null>(null); const [fix, setFix] = useState<{ id: string; description: string; amount: string; categoryId: string; vendorId: string | null } | null>(null);
  const resub = useAction((a: { id: string; description: string; amount: number; categoryId: string; vendorId: string | null }) => data.resubmitExpense(a), t.resubmit.done);
  const q = useQuery({ queryKey: ['d2v', s.org?.id, s.year?.id], queryFn: () => data.d2vPending(s.year!.id), enabled: !!s.year });
  const verify = useAction((id: string) => data.verifyD2v(id), t.claims.done);
  const [ov, setOv] = useState<{ id: string; amount: string; reason: string } | null>(null);
  const override = useAction((a: { id: string; amount: number; reason: string }) => data.overrideD2vAmount(a.id, a.amount, a.reason), t.claims.done);
  const back = useAction(({ id, reason }: { id: string; reason: string }) => data.returnExpense(id, reason), t.claims.done);
  if (q.isLoading) return <Skeleton className="h-24" />; if (q.error) return <ErrorBox error={q.error} />;
  const rows = (q.data ?? []).filter((e) => !expenseId || e.id === expenseId); if (rows.length === 0) return expenseId ? null : <Empty title={t.claims.none} />;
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
