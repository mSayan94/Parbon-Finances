'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { proofUrl } from '@/lib/data/proof';
import { useSession } from '@/lib/session';
import { catPath, useLookup, useStatusLabel } from '@/lib/queries';
import { Back, Card, CardTitle, ErrorBox, PageTitle, Pill, Skeleton, Stat, StatusPill } from '@/components/ui';
import { Button, DateInput, Field, Modal as ReasonlessModal, ReasonDialog, Select, TextInput, useAction, useToast } from '@/components/form';
import { AddProofDialog, PayDialog } from '@/components/expense-dialogs';
import { D2v, Reimbursements } from '@/components/claims-panel';
import { MoneyInput } from '@/components/form';
import { parseAmount, useToday } from '@/lib/queries';
import type { Attachment } from '@/lib/data/expenses';

/** Fix the bill date or category of a paid expense. Nothing is deleted; the database records the reason. */
function CorrectDialog({ id, date, category, onClose }: { id: string; date: string; category: string; onClose: () => void }) {
  const cats = useLookup('expenseCategories'); const [f, setF] = useState({ date, category, reason: '' });
  const act = useAction(() => data.correctExpensePostPayment({ id, billDate: f.date !== date ? f.date : null, categoryId: f.category !== category ? f.category : null, reason: f.reason.trim() }), 'Corrected');
  const changed = f.date !== date || f.category !== category;
  return (
    <ReasonlessModal title="Correct a paid expense" onClose={onClose}>
      <div className="grid gap-3"><Field label="Bill date"><DateInput value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} options={cats.rows.filter((c) => c.is_active || c.id === category).map((c) => ({ value: c.id, label: c.name }))} /></Field>
        <Field label="Reason"><TextInput value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!changed || !f.reason.trim() || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Save</Button></div>
    </ReasonlessModal>
  );
}

function Detail() {
  const id = useSearchParams().get('id') ?? '';
  const s = useSession(); const m = s.money; const label = useStatusLabel(); const toast = useToast();
  const vendors = useLookup('vendors'); const cats = useLookup('expenseCategories'); const modes = useLookup('modes'); const members = useLookup('members');
  const events = useLookup('events'); const funds = useLookup('funds'); const stages = useLookup('stages');
  const [dlg, setDlg] = useState<null | 'correct' | 'approve' | 'reject' | 'pay' | 'bill' | 'instalment' | { proofFor: string }>(null);
  const q = useQuery({ queryKey: ['expense', s.org?.id, id], queryFn: () => data.expense(id), enabled: !!id });
  const pays = useQuery({ queryKey: ['paymentproofs', s.org?.id, id, q.data?.payments.length], queryFn: () => data.paymentAttachments(q.data!.payments.map((p) => p.id)), enabled: !!q.data });
  const claims = useQuery({ queryKey: ['reimbursements', s.org?.id, s.year?.id, id], queryFn: () => data.reimbursementsOf(id), enabled: !!id });
  const approve = useAction((comment?: string) => data.approve(id, comment), 'Approved');
  const reject = useAction((reason: string) => data.reject(id, reason), 'Rejected');
  if (!id) return <ErrorBox error={new Error('No expense chosen')} />;
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Skeleton className="h-64" />;
  const { expense: e, payments, approvals, attachments, classification: cl, plan } = q.data;
  const live = payments.filter((p) => p.status === 'posted'); const paid = live.reduce((a, p) => a + Number(p.amount), 0); const due = Number(e.bill_amount) - paid;
  const bills = attachments.filter((a) => !a.removed_at && a.expense_id === e.id);
  const mine = e.requested_by === s.session?.user.id;
  const canDecide = e.status === 'submitted' && s.pending.some((p) => p.kind === 'expense' && p.subject_id === e.id) && !mine;
  const isClaim = e.expense_kind === 'reimbursement';
  const claimed = (claims.data ?? []).filter((c) => !['rejected', 'cancelled'].includes(c.status)).reduce((a, c) => a + Number(c.amount), 0);
  const canClaimMore = isClaim && s.can('expense.submit') && !['rejected', 'cancelled'].includes(e.status) && claimed < Number(e.bill_amount) && s.can('expense.approve'); // only the Treasurer reimburses; a volunteer pays a vendor
  // A reimbursement is paid through its claim, so the plain payment button is only for ordinary vendor bills.
  const canPay = s.can('expense.pay') && !isClaim && ['approved', 'paid'].includes(e.status) && due > 0;
  const open = async (a: Attachment) => { try { window.open(await proofUrl(a.storage_path), '_blank', 'noopener'); } catch (x) { toast(x instanceof Error ? x.message : 'Could not open', 'bad'); } };

  return (
    <>
      <Back href="/expenses/" label="Spending" />
      <PageTitle title={e.description} sub={`${e.doc_no} · ${vendors.name(e.vendor_id)} · ${catPath(cats, e.category_id)}`} right={<StatusPill status={e.status} label={label(e.status)} />} />
      <div className="mb-4 grid grid-cols-3 gap-3"><Stat label="Bill" value={m.full(e.bill_amount)} /><Stat label="Paid" value={m.full(paid)} tone="good" /><Stat label="Left to pay" value={m.full(Math.max(due, 0))} tone={due > 0 ? 'warn' : undefined} /></div>
      {e.decision_reason && <p className="mb-4 rounded-2xl bg-badbg p-3 text-sm text-bad">Reason: {e.decision_reason}</p>}
      <div className="mb-4 flex flex-wrap gap-2">
        {canDecide && <><Button onClick={() => setDlg('approve')}>Approve</Button><Button tone="danger" onClick={() => setDlg('reject')}>Reject</Button></>}
        {e.status === 'submitted' && mine && <p className="self-center text-sm text-muted">You submitted this, so someone else must approve it.</p>}
        {canPay && <Button onClick={() => setDlg('pay')}>Add payment</Button>}
        {canClaimMore && <Button tone={e.status === 'submitted' ? 'quiet' : 'primary'} onClick={() => setDlg('instalment')}>Add reimbursement instalment</Button>}
        {s.can('expense.pay') && e.status === 'paid' && <Button tone="quiet" onClick={() => setDlg('correct')}>Correct bill date or category</Button>}
      </div>
      {isClaim && <div className="mb-4"><div className="mb-2 flex items-baseline justify-between gap-2"><h2 className="text-sm font-semibold text-muted">Reimbursement claims</h2><span className="text-xs text-muted">Claimed {m.full(claimed)} of {m.full(e.bill_amount)} · can still claim {m.full(Math.max(Number(e.bill_amount) - claimed, 0))}</span></div><Reimbursements expenseId={e.id} /></div>}
      {e.expense_kind === 'd2v' && e.d2v_paid_on && <div className="mb-4"><D2v expenseId={e.id} /></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardTitle>Details</CardTitle>
          <dl className="grid grid-cols-2 gap-y-2 text-sm"><dt className="text-muted">Bill date</dt><dd>{e.bill_date}</dd><dt className="text-muted">Invoice</dt><dd>{e.invoice_no}</dd>
            <dt className="text-muted">Submitted by</dt><dd>{members.name(e.requested_by)}</dd>
            <dt className="text-muted">Planned</dt><dd>{cl ? (cl.is_planned ? 'Planned' : `Not planned: ${cl.unplanned_reason ?? ''}`) : '—'} {cl?.is_emergency && <Pill tone="warn">Emergency</Pill>}</dd>
            <dt className="text-muted">Event</dt><dd>{cl?.event_id ? events.name(cl.event_id) : '—'}</dd><dt className="text-muted">Fund</dt><dd>{cl?.fund_id ? funds.name(cl.fund_id) : 'General'}</dd></dl>
          {e.unbudgeted && <p className="mt-3"><Pill tone="warn">Not in the budget</Pill></p>}
        </Card>
        <Card><CardTitle right={['draft', 'submitted', 'approved', 'paid'].includes(e.status) && <button className="text-sm font-semibold text-primary" onClick={() => setDlg('bill')}>Add</button>}>Bill and proof</CardTitle>
          {bills.length === 0 ? <p className="text-sm text-warn">No bill attached yet. It is needed before approval and payment.</p> :
            <ul className="divide-y divide-line">{bills.map((a) => <li key={a.id} className="flex items-center justify-between py-2 text-sm"><span className="truncate">{a.file_name}</span><button className="font-semibold text-primary" onClick={() => open(a)}>Open</button></li>)}</ul>}
        </Card>
        <Card><CardTitle>Approval</CardTitle>
          {plan?.steps?.length ? <p className="mb-2 text-sm text-muted">{plan.sequential ? 'In order' : 'Any order'}: {plan.steps.map((st) => `step ${st.step_no} needs ${st.required_count ?? 1}`).join(', ')}</p>
            : <p className="mb-2 text-sm text-muted">{e.auto_approved ? 'Approved automatically (under the limit).' : 'No approval steps recorded.'}</p>}
          <ul className="divide-y divide-line">{approvals.map((a) => (
            <li key={a.id} className="py-2 text-sm"><div className="flex justify-between"><span className="font-medium">{members.name(a.approver_id)}</span><StatusPill status={a.decision} label={label(a.decision)} /></div>
              <div className="text-xs text-muted">{a.decided_at.slice(0, 10)}{a.comment ? ` · ${a.comment}` : ''}</div></li>))}</ul>
        </Card>
        <Card><CardTitle>Payments</CardTitle>
          {payments.length === 0 ? <p className="text-sm text-muted">Nothing paid yet.</p> : <ul className="divide-y divide-line">{payments.map((p) => {
            const proofs = (pays.data ?? []).filter((a) => a.expense_payment_id === p.id && !a.removed_at);
            return (
              <li key={p.id} className="py-2 text-sm"><div className="flex items-center justify-between"><span>{p.paid_on} · {modes.name(p.mode_id)} · {stages.name(p.stage_id)}</span><b className="tabular-nums">{m.full(p.amount)}</b></div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">{p.donor_id && <Pill>Paid by donor</Pill>}{p.sponsor_id && <Pill>Paid by sponsor</Pill>}{p.no_bill_reason && <Pill tone="warn">No bill: {p.no_bill_reason}</Pill>}
                  {p.status !== 'posted' && <Pill tone="bad">{label(p.status)}{p.void_reason ? `: ${p.void_reason}` : ''}</Pill>}
                  {proofs.map((a) => <button key={a.id} className="underline" onClick={() => open(a)}>proof</button>)}
                  {p.status === 'posted' && s.can('proof.upload') && <button className="underline" onClick={() => setDlg({ proofFor: p.id })}>add proof</button>}</div></li>);
          })}</ul>}
        </Card>
      </div>
      {dlg === 'approve' && <ReasonDialogOptional title="Approve this expense" confirm="Approve" onClose={() => setDlg(null)} onSubmit={(c) => approve.mutateAsync(c)} />}
      {dlg === 'reject' && <ReasonDialog title="Reject this expense" confirm="Reject" onClose={() => setDlg(null)} onSubmit={(r) => reject.mutateAsync(r)} />}
      {dlg === 'correct' && <CorrectDialog id={e.id} date={e.bill_date} category={e.category_id} onClose={() => setDlg(null)} />}
      {dlg === 'pay' && <PayDialog expenseId={e.id} due={due} hasBill={bills.length > 0} onClose={() => setDlg(null)} />}
      {dlg === 'instalment' && <InstalmentDialog e={e} left={Number(e.bill_amount) - claimed} onClose={() => setDlg(null)} />}
      {dlg === 'bill' && <AddProofDialog expenseId={e.id} onClose={() => setDlg(null)} />}
      {typeof dlg === 'object' && dlg && 'proofFor' in dlg && <AddProofDialog paymentId={dlg.proofFor} title="Add payment proof" onClose={() => setDlg(null)} />}
    </>
  );
}

/** The next instalment of a reimbursement, against the same bill. The bill and its proof are already on file. */
function InstalmentDialog({ e, left, onClose }: { e: { id: string; year_id: string; category_id: string; vendor_id: string | null; description: string; bill_amount: number; created_for?: string | null }; left: number; onClose: () => void }) {
  const s = useSession(); const today = useToday(); const [amount, setAmount] = useState(''); const [note, setNote] = useState(''); const a = parseAmount(amount);
  const over = a !== null && a > left;
  const act = useAction(() => data.submitReimbursement({ yearId: e.year_id, parentExpenseId: e.id, categoryId: e.category_id, vendorId: e.vendor_id, description: e.description, billAmount: Number(e.bill_amount), claimAmount: a!, paidOn: today, createdFor: e.created_for && e.created_for !== s.session?.user.id ? e.created_for : null, proof: null, notes: note.trim() || undefined }), 'Instalment submitted');
  return (
    <ReasonlessModal title="Add reimbursement instalment" onClose={onClose}>
      <p className="mb-3 text-sm text-muted">You can still claim {s.money.full(Math.max(left, 0))} on this bill.</p>
      <div className="grid gap-3"><Field label="Amount for this instalment" error={over ? `More than the ${s.money.full(left)} still to claim` : undefined}><MoneyInput value={amount} onChange={(ev) => setAmount(ev.target.value)} /></Field>
        <Field label="Note (optional)"><TextInput value={note} onChange={(ev) => setNote(ev.target.value)} /></Field></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={a === null || over || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Submit instalment</Button></div>
    </ReasonlessModal>
  );
}

/** Approve with an optional comment. */
function ReasonDialogOptional({ title, confirm, onClose, onSubmit }: { title: string; confirm: string; onClose: () => void; onSubmit: (c?: string) => Promise<unknown> }) {
  const [c, setC] = useState(''); const [busy, setBusy] = useState(false);
  return (
    <ReasonlessModal title={title} onClose={onClose}>
      <label className="block text-sm font-medium">Comment (optional)<textarea value={c} onChange={(e) => setC(e.target.value)} rows={3} className="mt-1 w-full rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-[16px]" /></label>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={async () => { setBusy(true); try { await onSubmit(c.trim() || undefined); onClose(); } catch { setBusy(false); } }}>{confirm}</Button></div>
    </ReasonlessModal>
  );
}

export default function Page() { return <Suspense fallback={<Skeleton className="h-64" />}><Detail /></Suspense>; }
