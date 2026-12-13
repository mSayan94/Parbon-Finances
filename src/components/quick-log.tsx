'use client';
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { data } from '@/lib/data';
import { uploadProof } from '@/lib/data/proof';
import { useSession } from '@/lib/session';
import { usePersona } from '@/lib/persona';
import { parseAmount, useLookup, useProofRules, useToday } from '@/lib/queries';
import { Chip, Icon, OField, OSelect, Segmented, Sheet, Switch } from './m3';
import { AlertTriangle, Building2 } from 'lucide-react';
import { PaidByCards, type PaidBy } from './paid-by-cards';
import { emptyProof, ProofPicker, type ProofChoice } from './proof';
import { useToast } from './form';

export type LogType = 'receive' | 'expense' | 'pledge';
/** Fills the sheet in when it is opened from a list: who the money is from, and which sponsor, donor or event. */
export interface LogPreset { bySponsor?: boolean; who?: 'donor' | 'sponsor'; donorId?: string; sponsorId?: string; eventId?: string }

/** The guided entry sheet. Every list in it comes from the database; saving goes through the same functions as the full forms. */
/** What the chosen category has: its approved budget, what is paid, and a yellow note for what is still waiting. Totals only. */
function BudgetCard({ name, sum }: { name: string; sum: { budget: number | null; paid: number; pending: number } }) {
  const m = useSession().money; const budget = sum.budget === null ? null : Number(sum.budget); const paid = Number(sum.paid); const pending = Number(sum.pending);
  const left = budget === null ? null : budget - paid; const pct = (n: number) => (budget ? Math.min(100, Math.max(0, (n / budget) * 100)) : 0);
  return (
    <div className="grid gap-3.5 rounded-2xl border border-line bg-surface p-4 shadow-sm" data-testid="budget-card">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-alt text-muted"><Building2 size={16} /></span><h3 className="truncate text-sm font-bold">{name}</h3></div>
        {left !== null && <span className={clsx('shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold', left >= 0 ? 'border-good/30 bg-goodbg text-good' : 'border-bad/30 bg-badbg text-bad')}>{left >= 0 ? `${m.full(left)} left` : `${m.full(-left)} over`}</span>}
      </div>
      {budget !== null && budget > 0 && <div className="grid gap-1.5">
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-alt"><div style={{ width: `${pct(paid)}%` }} className="bg-primary transition-all" /><div style={{ width: `${pct(Math.min(pending, Math.max(budget - paid, 0)))}%` }} className="bg-warn transition-all" /></div>
        <div className="flex items-center gap-4 text-[11px] text-muted"><span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-primary" />Paid ({Math.round(pct(paid))}%)</span>{pending > 0 && <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-warn" />Pending ({Math.round(pct(pending))}%)</span>}</div>
      </div>}
      <div className={clsx('grid divide-x divide-line rounded-xl border border-line bg-alt py-2.5 text-center', budget === null ? 'grid-cols-1' : 'grid-cols-3')}>
        {budget !== null && <div><p className="text-[11px] font-medium text-muted">Total Budget</p><p className="num mt-0.5 text-sm font-bold">{m.full(budget)}</p></div>}
        <div><p className="text-[11px] font-medium text-muted">Already Paid</p><p className="num mt-0.5 text-sm font-semibold">{m.full(paid)}</p></div>
        {left !== null && <div><p className="text-[11px] font-medium text-muted">Remaining</p><p className={clsx('num mt-0.5 text-sm font-bold', left >= 0 ? 'text-good' : 'text-bad')}>{m.full(left)}</p></div>}
      </div>
      {pending > 0 && <div role="note" className="flex items-start gap-2.5 rounded-xl border border-warn/40 bg-warnbg p-3 text-xs leading-relaxed text-warn">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" /><p><span className="font-bold">NOTE:</span> Additional payments of <span className="font-semibold underline underline-offset-2">{m.full(pending)}</span> have already been submitted against {name} and are pending approval. Please consult your treasurer if needed.</p></div>}
    </div>
  );
}

export function QuickLog(p: { open: boolean; initial?: LogType; preset?: LogPreset; onClose: () => void }) {
  // Nothing is fetched until the sheet is first opened, so ordinary screens stay light.
  const [seen, setSeen] = useState(false); useEffect(() => { if (p.open) setSeen(true); }, [p.open]);
  return seen ? <QuickLogSheet {...p} /> : null;
}

function QuickLogSheet({ open, initial, preset, onClose }: { open: boolean; initial?: LogType; preset?: LogPreset; onClose: () => void }) {
  const s = useSession(); const m = s.money; const persona = usePersona(); const toast = useToast(); const qc = useQueryClient(); const today = useToday();
  const contrib = persona === 'contributor';
  // Direct vendor payment is open to anyone holding the permission. A volunteer's expense always names the vendor; the Treasurer reimburses a volunteer unless the switch says the vendor was paid directly. A volunteer never pays another volunteer.
  const isTreasurer = s.can('expense.approve'); const canD2v = s.can('expense.d2v_submit');
  const types = useMemo(() => [
    s.can('donation.record') && { id: 'receive' as LogType, label: contrib ? 'Cash receipt' : 'Receive' },
    s.can('expense.submit') && { id: 'expense' as LogType, label: contrib ? 'Log expense' : 'Expense' },
    s.canAny('sponsorship.record', 'donor.write') && { id: 'pledge' as LogType, label: 'Pledge' },
  ].filter(Boolean) as { id: LogType; label: string }[], [s, contrib]);
  const [type, setType] = useState<LogType>('expense');
  useEffect(() => { if (open) setType(initial && types.some((x) => x.id === initial) ? initial : (types[0]?.id ?? 'expense')); }, [open, initial, types]);

  const modes = useLookup('modes'); const accounts = useLookup('accounts'); const cats = useLookup('expenseCategories'); const vendors = useLookup('vendors');
  const events = useLookup('events'); const donors = useLookup('donors'); const sponsors = useLookup('sponsors'); const kinds = useLookup('proofKinds'); const rules = useProofRules();
  const blank = { amount: '', title: '', billDate: '', vendor: '', newVendor: '', invoice: '', event: '', category: '', unplanned: false, reason: '', donor: '', sponsor: '', mode: '', txn: '', who: 'donor' as 'donor' | 'sponsor', restricted: false, restrictionNote: '', solicitor: '', d2v: false, payee: '', newSponsor: '', rdate: '', donorCat: '', bySponsor: false, paidBy: '' as PaidBy, group: '' };
  const [f, setF] = useState(blank); const [proof, setProof] = useState<ProofChoice>(emptyProof); const [err, setErr] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof blank>(k: K, v: (typeof blank)[K]) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => { if (!open) { const t = setTimeout(() => { setF(blank); setProof(emptyProof); setErr({}); setBusy(false); }, 300); return () => clearTimeout(t); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);

  useEffect(() => { if (open && preset) setF((x) => ({ ...x, bySponsor: preset.bySponsor ?? x.bySponsor, paidBy: preset.bySponsor ? ('sponsor' as PaidBy) : x.paidBy, who: preset.who ?? x.who, donor: preset.donorId ?? x.donor, sponsor: preset.sponsorId ?? x.sponsor, event: preset.eventId ?? x.event })); }, [open, preset]);

  const step = typeof s.settings['quicklog.step'] === 'number' ? (s.settings['quicklog.step'] as number) : null;
  const chips = Array.isArray(s.settings['quicklog.chips']) ? (s.settings['quicklog.chips'] as number[]) : [];
  const threshold = typeof s.settings['approval.threshold'] === 'number' ? (s.settings['approval.threshold'] as number) : null;
  const bump = (d: number) => set('amount', String(Math.max(0, (parseAmount(f.amount) ?? 0) + d)).replace(/^0+(?=\d)/, '') || '');
  const mode = modes.byId.get(f.mode || (modes.rows.find((x) => x.is_active)?.id ?? ''));
  const modeId = f.mode || mode?.id || '';
  const account = accounts.name(mode?.default_account_id);
  const yearEvents = events.rows.filter((e) => e.year_id === s.year?.id && !['completed', 'cancelled'].includes(e.status));
  // An expense is filed on an event's budget: its parent group, then a child category (the miscellaneous line stands alone).
  const evCats = cats.rows.filter((c) => !!f.event && c.event_id === f.event && c.is_active);
  const groups = evCats.filter((c) => !c.parent_id && !c.is_misc && evCats.some((k) => k.parent_id === c.id)); const miscCat = evCats.find((c) => c.is_misc);
  const children = evCats.filter((c) => !!f.group && c.parent_id === f.group);
  const catLabel = (id: string) => { const c = cats.byId.get(id); const p = c?.parent_id ? cats.byId.get(c.parent_id) : null; return p ? `${p.name} › ${c?.name}` : (c?.name ?? ''); };
  const pickEvent = (id: string) => { setF((x) => ({ ...x, event: id, group: '', category: '' })); setErr((x) => ({ ...x, event: '', category: '' })); };
  const pickCategory = (id: string, group: string) => { setF((x) => ({ ...x, category: id, group })); setErr((x) => ({ ...x, category: '' })); };
  const needsEvent = (type === 'receive' && f.who === 'sponsor') || type === 'pledge' || type === 'expense';
  // A promise is always against an event. When there is only one open event it is chosen for you.
  useEffect(() => { if (open && needsEvent && !f.event && yearEvents.length === 1) setF((x) => ({ ...x, event: yearEvents[0]?.id ?? '' })); }, [open, needsEvent, f.event, yearEvents.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const cats2 = useLookup('donorCategories');
  const canSponsor = s.can('sponsorship.record');
  // A bill a sponsor paid straight to the vendor is an ordinary bill for approval; the sponsor's payment is recorded on it.
  // A volunteer logs a payment already made to a vendor: with their own money (automatically a reimbursement request; the Treasurer's approval settles it) or from committee funds (posted and deducted at once). A sponsor who paid the vendor is the third case, below. Only the Treasurer can instead reimburse a volunteer for an expense already made.
  const vol = !isTreasurer && s.can('expense.submit'); const own = vol && f.paidBy === 'own'; const d2v = f.paidBy === 'fund';
  const canSponsorBill = s.can('expense.submit');
  const budgetSum = useQuery({ queryKey: ['catbudget', s.org?.id, s.year?.id, f.category], queryFn: () => data.categoryBudget(s.year!.id, f.category), enabled: open && !!s.year && type === 'expense' && !!f.category });
  const spStatus = useQuery({ queryKey: ['spstatus', s.org?.id, s.year?.id], queryFn: () => data.sponsorshipStatus(s.year!.id), enabled: open && !!s.year && ((type === 'receive' && f.who === 'sponsor') || (type === 'expense' && f.bySponsor)) });
  const pledgeRows = useQuery({ queryKey: ['pledges', s.org?.id, s.year?.id], queryFn: () => data.pledges(s.year!.id), enabled: open && !!s.year && type === 'receive' && f.who === 'donor' && !!f.donor });
  const donorDue = (pledgeRows.data ?? []).filter((p) => p.donor_id === f.donor).reduce((a, p) => ({ promised: a.promised + Number(p.committed_amount), received: a.received + Number(p.received), due: a.due + Math.max(Number(p.balance_due), 0) }), { promised: 0, received: 0, due: 0 });
  const hasDonorPromise = (pledgeRows.data ?? []).some((p) => p.donor_id === f.donor);
  const openPromise = (spStatus.data ?? []).filter((x) => x.sponsor_id === f.sponsor && x.event_id === f.event && Number(x.outstanding) > 0 && x.status !== 'cancelled')[0];
  const activeSponsors = sponsors.rows.filter((d) => d.is_active);
  const typingSponsor = !!f.newSponsor || activeSponsors.length === 0;
  /** The sponsor chosen from the list, or one added from the typed name (an existing name is reused, not duplicated). */
  const resolveSponsor = async () => {
    if (f.sponsor && !f.newSponsor) return f.sponsor;
    const name = f.newSponsor.trim(); const same = sponsors.rows.find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
    if (same) return same.id;
    const v = await data.saveSponsor({ name }); void qc.invalidateQueries({ queryKey: ['lookup'] }); return v!.id;
  };
  const billDate = f.billDate || today;
  const [dups, setDups] = useState<{ doc_no: string; bill_date: string; status: string }[]>([]);
  useEffect(() => {
    const a = parseAmount(f.amount); const v = f.vendor;
    if (type !== 'expense' || !v || a === null) { setDups([]); return; }
    const tm = setTimeout(() => { data.findDuplicates(v, a, billDate, f.invoice).then(setDups).catch(() => setDups([])); }, 400);
    return () => clearTimeout(tm);
  }, [type, f.vendor, f.amount, f.invoice, billDate]);
  const kindId = proof.kindId || kinds.rows.find((k) => k.is_active)?.id || '';

  const fail = (e: Record<string, string>) => { setErr(e); return Object.keys(e).length > 0; };
  const save = async () => {
    const amount = parseAmount(f.amount); const e: Record<string, string> = {};
    if (amount === null) e.amount = 'Enter an amount like 500 or 500.50';
    setBusy(true);
    try {
      if (type === 'expense') {
        if (!f.paidBy) e.paidBy = isTreasurer ? 'Choose how this was paid' : 'Choose how this was paid'; if (f.bySponsor && (typingSponsor ? !f.newSponsor.trim() : !f.sponsor)) e.sponsor = 'Choose a sponsor, or type the name of a new one'; if (!f.event) e.event = 'Choose the event this is for'; if (!f.title.trim()) e.title = 'Say what it is for'; if (!f.vendor && !f.newVendor.trim()) e.vendor = 'Choose or add a vendor'; if (d2v && !f.mode) e.mode = 'Choose the payment mode'; if (!f.category) e.category = 'Choose a category';
        if (f.unplanned && !f.reason.trim()) e.reason = 'Say why it was not planned'; if (!proof.file) e.proof = 'Add the bill (photo or file)';
        if (fail(e)) { setBusy(false); return; }
        let vendorId: string | null = f.vendor;
        if (!vendorId) { const v = await data.saveVendor({ name: f.newVendor.trim() }); vendorId = v!.id; void qc.invalidateQueries({ queryKey: ['lookup'] }); }
        const up = await uploadProof(proof.file!, kindId, s.session!.user.id, rules);
        if (!f.bySponsor && (d2v || own)) {
          const common = { yearId: s.year!.id, categoryId: f.category, description: f.title.trim(), invoiceNo: f.invoice.trim(), billDate, eventId: f.event || null, unplannedReason: f.unplanned ? f.reason.trim() : undefined };
          if (d2v) await data.recordD2v({ ...common, vendorId: vendorId!, billAmount: amount!, payAmount: amount!, modeId: f.mode, paidOn: today, billProof: up, paymentProof: up });
          else { const r = await data.submitReimbursement({ ...common, vendorId, billAmount: amount!, claimAmount: amount!, paidOn: today, proof: up }) as { expense_id?: string } | null; if (f.mode && r?.expense_id) await data.setExpensePaymentMode(r.expense_id, f.mode); }
          toast(`${m.full(amount)} ${d2v ? 'paid from committee funds and recorded' : own ? 'reimbursement request submitted' : 'reimbursement submitted'}`, 'good'); void qc.invalidateQueries(); onClose(); return;
        }
        if (f.bySponsor) {
          const r = await data.recordSponsorPaidExpense({ yearId: s.year!.id, sponsorId: await resolveSponsor(), eventId: f.event, categoryId: f.category, vendorId: vendorId!, description: f.title.trim(), amount: amount!, paidOn: billDate, invoiceNo: f.invoice.trim(), billDate, unplannedReason: f.unplanned ? f.reason.trim() : undefined, billProof: up });
          toast(r.pending_approval ? `${m.full(amount)} sent for approval; it is recorded as the sponsor's payment once approved` : `${m.full(amount)} recorded as paid by the sponsor${r.new_promise ? ', and as their promise' : ', deducted from their promise'}`, 'good'); void qc.invalidateQueries(); onClose(); return;
        }
        const id = await data.submitExpense({ yearId: s.year!.id, categoryId: f.category, vendorId: vendorId!, description: f.title.trim(), amount: amount!, invoiceNo: f.invoice.trim(), billDate });
        await data.attachProof({ kindId, path: up.storage_path, fileName: up.file_name, mime: up.mime, size: up.size_bytes, sha: up.sha256, expenseId: id });
        if (f.mode) await data.setExpensePaymentMode(id, f.mode);
        await data.classify({ expenseId: id, planned: !f.unplanned, reason: f.unplanned ? f.reason.trim() : undefined, eventId: f.event || undefined, emergency: false });
        toast(`${m.full(amount)} expense submitted`, 'good', { undo: async () => { try { await data.cancel(id, 'Undone straight after submitting'); toast('Expense cancelled'); void qc.invalidateQueries(); } catch (x) { toast(x instanceof Error ? x.message : 'Could not undo', 'bad'); } } });
      } else if (type === 'receive') {
        if (f.who === 'sponsor') { if (typingSponsor ? !f.newSponsor.trim() : !f.sponsor) e.sponsor = 'Choose a sponsor, or type the name of a new one'; if (!f.event) e.event = 'Choose the event this is for'; } else if (!f.donor) e.donor = 'Choose a donor';
        if (!modeId) e.mode = 'Choose how it was paid'; if (mode?.requires_txn_ref && !f.txn.trim()) e.txn = 'This payment type needs a reference'; if (mode?.requires_proof && !proof.file) e.proof = 'This payment type needs proof (photo or file)';
        if (fail(e)) { setBusy(false); return; }
        const up = proof.file ? await uploadProof(proof.file, kindId, s.session!.user.id, rules) : null; const on = f.rdate || today;
        if (f.who === 'sponsor') {
          const sid = await resolveSponsor();
          const r = await data.receiveFromSponsor({ yearId: s.year!.id, sponsorId: sid, eventId: f.event, amount: amount!, modeId, receivedOn: on, txnRef: f.txn, notes: f.title, proof: up });
          toast(`${m.full(amount)} received${r.new_promise ? ', recorded as the promise and paid in full' : ', deducted from the promise'}`, 'good');
        } else {
          const id = await data.recordDonation({ yearId: s.year!.id, donorId: f.donor, amount: amount!, modeId, receivedOn: on, txnRef: f.txn, categoryId: f.donorCat || null, notes: f.title, proof: up });
          toast(`${m.full(amount)} received`, 'good', s.can('donation.void') ? { undo: async () => { try { await data.voidDonation(id, 'Undone straight after recording'); toast('Donation voided'); void qc.invalidateQueries(); } catch (x) { toast(x instanceof Error ? x.message : 'Could not undo', 'bad'); } } } : undefined);
        }
      } else {
        if (!f.event) e.event = 'Choose the event this promise is for';
        if (f.who === 'donor' && f.restricted && !f.restrictionNote.trim()) e.restrictionNote = 'Say what the money is restricted to'; if (f.who === 'donor' && !f.donor) e.donor = 'Choose a donor'; if (f.who === 'sponsor' && (typingSponsor ? !f.newSponsor.trim() : !f.sponsor)) e.sponsor = 'Choose a sponsor, or type the name of a new one';
        if (fail(e)) { setBusy(false); return; }
        if (f.who === 'donor') await data.createCommitment({ yearId: s.year!.id, donorId: f.donor, committed: amount!, eventId: f.event, restricted: f.restricted, restrictionNote: f.restrictionNote.trim(), solicitorName: f.solicitor }); else await data.createSponsorship({ yearId: s.year!.id, sponsorId: await resolveSponsor(), committed: amount!, eventId: f.event });
        toast(`${m.full(amount)} promised`);
      }
      void qc.invalidateQueries(); onClose();
    } catch (x) { toast(x instanceof Error ? x.message : 'Something went wrong', 'bad'); setBusy(false); }
  };

  const sponsorPicker = <>
    {typingSponsor
      ? <OField label="New sponsor name" required value={f.newSponsor} onChange={(v) => { set('newSponsor', v); set('sponsor', ''); }} error={err.sponsor} />
      : <OSelect label="Sponsor" required placeholder="Choose a sponsor" value={f.sponsor} onChange={(v) => set('sponsor', v)} error={err.sponsor} options={activeSponsors.map((d) => ({ value: d.id, label: d.name }))} />}
    {activeSponsors.length > 0 && <button type="button" className="-mt-2 justify-self-start text-xs font-semibold text-primary" onClick={() => { if (f.newSponsor) set('newSponsor', ''); else { set('newSponsor', ' '); set('sponsor', ''); } }}>{f.newSponsor ? 'Choose a sponsor from the list' : 'Sponsor not in the list? Add one'}</button>}
  </>;
  const expenseEvent = <div className="grid gap-1.5"><span className="text-xs font-medium text-muted">Event <span className="text-bad">*</span></span>
    <div className="flex flex-wrap gap-1.5">{yearEvents.map((e) => <Chip key={e.id} on={f.event === e.id} onClick={() => pickEvent(e.id)}>{e.name}</Chip>)}</div>
    {yearEvents.length === 0 && <p className="text-xs text-muted">There is no open event. Ask the Treasurer to add one first.</p>}
    {err.event && <p role="alert" className="text-xs text-bad">{err.event}</p>}</div>;
  const eventPicker = <div className="grid gap-1.5"><span className="text-xs font-medium text-muted">Event <span className="text-bad">*</span></span>
    <div className="flex flex-wrap gap-1.5">{yearEvents.map((e) => <Chip key={e.id} on={f.event === e.id} onClick={() => set('event', e.id)}>{e.name}</Chip>)}</div>
    {yearEvents.length === 0 && <p className="text-xs text-muted">There is no open event. Ask the Treasurer to add one first.</p>}
    {err.event && <p role="alert" className="text-xs text-bad">{err.event}</p>}</div>;

  const caption = type === 'expense' ? 'Bill amount' : type === 'receive' ? 'Amount received' : 'Amount promised';
  return (
    <Sheet open={open} onClose={onClose} title="Quick financial log" header={
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={onClose} className="m3-state inline-flex h-10 items-center rounded-ctl px-3.5 text-xs font-medium text-muted">Cancel</button>
        <h2 className="text-sm font-medium">Quick financial log</h2>
        <button type="button" disabled={busy} onClick={save} className="m3-state inline-flex h-10 items-center rounded-ctl bg-primary px-5 text-xs font-medium text-onprimary shadow-[var(--shadow)]">{busy ? 'Saving…' : 'Save'}</button>
      </div>}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate className="grid gap-4" style={{ ['--field-bg' as string]: 'var(--sheet)' }}>
        {types.length === 0 ? <p className="text-sm text-muted">You do not have permission to record anything.</p> : <>
          <Segmented block label="Entry type" value={type} onChange={(v) => { setType(v); setErr({}); }} items={types} />
          <div className="rounded-[20px] border border-line bg-alt p-4 text-center">
            <div className="mb-2 text-[11px] font-medium tracking-wider text-muted uppercase">{caption}</div>
            <div className="flex items-center justify-center gap-4">
              {step && <button type="button" aria-label={`Subtract ${m.full(step)}`} onClick={() => bump(-step)} className="m3-state grid h-11 w-11 place-items-center rounded-ctl bg-pcont text-onpcont"><Icon name="remove" /></button>}
              <div className="flex items-baseline"><span className="mr-1 text-2xl text-muted">{m.symbol}</span>
                <input aria-label={caption} inputMode="decimal" value={f.amount} placeholder="0" onChange={(e) => set('amount', e.target.value)} className="num w-36 border-b-2 border-outline bg-transparent text-center text-4xl outline-none focus:border-primary" /></div>
              {step && <button type="button" aria-label={`Add ${m.full(step)}`} onClick={() => bump(step)} className="m3-state grid h-11 w-11 place-items-center rounded-ctl bg-pcont text-onpcont"><Icon name="add" /></button>}
            </div>
            {err.amount && <p role="alert" className="mt-2 text-xs text-bad">{err.amount}</p>}
            {chips.length > 0 && <div className="mt-3 flex flex-wrap justify-center gap-1.5">{chips.map((c) => <button key={c} type="button" onClick={() => set('amount', String(c))} className="m3-state rounded-lg border border-line bg-surface px-3 py-1 text-[11px] font-medium text-muted">{m.whole(c)}</button>)}</div>}
          </div>

          {type === 'expense' && <>
            <OField label="What is it for?" required value={f.title} onChange={(v) => set('title', v)} error={err.title} />
            <PaidByCards legend={isTreasurer ? 'Who was this paid to?' : undefined} value={f.paidBy} error={err.paidBy} onChange={(v) => { setF((x) => ({ ...x, paidBy: v, bySponsor: v === 'sponsor' })); setErr((x) => ({ ...x, paidBy: '' })); }}
              options={isTreasurer ? [
                                ...(canD2v ? [{ id: 'fund' as const, title: 'Paid to vendor', description: 'From committee funds' }] : []),
                ...(canSponsorBill ? [{ id: 'sponsor' as const, title: 'Paid by sponsor', description: 'Booked at once' }] : []),
              ] : [
                { id: 'own', title: 'My own money', description: 'Claim it back' },
                { id: 'fund', title: 'Committee funds', description: 'Card, bank, cash' },
                ...(canSponsorBill ? [{ id: 'sponsor' as const, title: 'Paid by sponsor', description: 'Approver confirms' }] : []),
              ]} />
            {expenseEvent}
            {f.bySponsor && <>{sponsorPicker}
              {f.sponsor && !f.newSponsor && f.event && (openPromise
                ? <p className="rounded-2xl bg-alt p-3 text-sm">Promised {m.full(openPromise.committed_amount)} · received {m.full(openPromise.received)} · <strong>outstanding {m.full(openPromise.outstanding)}</strong>. This bill is deducted from it. {isTreasurer ? 'It is booked at once' : 'It goes to an approver first, then it is booked'}, and no money passes through our bank or cash.</p>
                : <p className="rounded-2xl bg-alt p-3 text-xs text-muted">No open promise for this event. The bill amount is recorded as the sponsor's promise and counted as paid. {isTreasurer ? 'It is booked at once' : 'It goes to an approver first, then it is booked'}, and no money passes through our bank or cash.</p>)}</>}
            {f.newVendor || !vendors.rows.some((v) => v.is_active) ? <OField label="New vendor/payee name" required value={f.newVendor} onChange={(v) => { set('newVendor', v); set('vendor', ''); }} error={err.vendor} />
              : <OSelect label="Vendor or shop" required placeholder="Choose" value={f.vendor} onChange={(v) => set('vendor', v)} error={err.vendor} options={vendors.rows.filter((v) => v.is_active).map((v) => ({ value: v.id, label: v.name }))} />}
            {s.can('vendor.write') && <button type="button" className="-mt-2 justify-self-start text-xs font-semibold text-primary" onClick={() => { if (f.newVendor) set('newVendor', ''); else { set('newVendor', ' '); set('vendor', ''); } }}>{f.newVendor ? 'Choose an existing vendor/payee' : 'Add Vendor/Payee'}</button>}
            {!f.bySponsor && <OSelect label="Payment mode" required={d2v} placeholder={d2v ? 'Choose' : 'Not chosen'} value={f.mode} onChange={(v) => set('mode', v)} error={err.mode} options={modes.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} />}
            <OField label="Bill or invoice number (optional)" value={f.invoice} onChange={(v) => set('invoice', v)} />
            <OField label="Bill date" type="date" value={billDate} onChange={(v) => set('billDate', v)} />
            {dups.length > 0 && <div role="alert" className="rounded-2xl bg-warnbg p-3 text-sm text-warn">Possible duplicate of {dups.map((d) => `${d.doc_no} (${d.bill_date})`).join(', ')}. You can still submit; it will be flagged.</div>}
            <div className="grid gap-1.5"><span className="text-xs font-medium text-muted">Category <span className="text-bad">*</span></span>
              {!f.event ? <p className="text-xs text-muted">Choose the event first.</p> : evCats.length === 0 ? <p className="text-xs text-muted">This event has no budget categories yet. Ask the Admin to add them in Budget.</p> : <>
                <div className="flex flex-wrap gap-1.5">{groups.map((g) => <Chip key={g.id} on={f.group === g.id} onClick={() => { setF((x) => ({ ...x, group: g.id, category: '' })); }}>{g.name}</Chip>)}{miscCat && <Chip on={f.category === miscCat.id} onClick={() => pickCategory(miscCat.id, '')}>{miscCat.name}</Chip>}</div>
                {f.group && <div className="flex flex-wrap gap-1.5 border-l-2 border-line pl-3">{children.map((c) => <Chip key={c.id} on={f.category === c.id} onClick={() => pickCategory(c.id, f.group)}>{c.name}</Chip>)}</div>}</>}
              {err.category && <p role="alert" className="text-xs text-bad">{err.category}</p>}</div>
            {budgetSum.data && <BudgetCard name={catLabel(f.category)} sum={budgetSum.data} />}
            <div className="grid gap-2.5 rounded-2xl border border-line bg-alt p-3.5">
              <div className="flex items-center justify-between gap-3"><div><div className="text-xs font-semibold">Mark as unplanned or unexpected</div>
                <div className="text-[11px] text-muted">{threshold !== null ? `Bills above ${m.full(threshold)} go to the approval queue.` : 'Unplanned bills are flagged for review.'}</div></div>
                <Switch checked={f.unplanned} onChange={(v) => set('unplanned', v)} label="Unplanned expense" /></div>
              <div className={clsx('grid transition-all duration-300', f.unplanned ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}><div className="overflow-hidden"><div className="pt-1.5"><OField label="Why was it not planned?" required value={f.reason} onChange={(v) => set('reason', v)} error={err.reason} /></div></div></div>
            </div>
            <div><ProofPicker value={proof} onChange={setProof} required label="Bill" />{err.proof && <p role="alert" className="mt-1 text-xs text-bad">{err.proof}</p>}</div>
          </>}

          {type === 'receive' && <>
            {canSponsor && <Segmented block label="Received from" value={f.who} onChange={(v) => { set('who', v); setErr({}); }} items={[{ id: 'donor', label: 'Donor' }, { id: 'sponsor', label: 'Sponsor' }]} />}
            {f.who === 'donor' ? <>
              <OSelect label="Donor" required placeholder="Choose a donor" value={f.donor} onChange={(v) => set('donor', v)} error={err.donor} options={donors.rows.filter((d) => d.is_active).map((d) => ({ value: d.id, label: d.full_name + (d.block || d.flat ? ` (${[d.block, d.flat].filter(Boolean).join('-')})` : '') }))} />
              {f.donor && hasDonorPromise && <p className="rounded-2xl bg-alt p-3 text-sm">Promised {m.full(donorDue.promised)} · received {m.full(donorDue.received)} · <strong>still due {m.full(donorDue.due)}</strong></p>}
            </> : <>{sponsorPicker}{eventPicker}
              {f.sponsor && !f.newSponsor && f.event && (openPromise
                ? <p className="rounded-2xl bg-alt p-3 text-sm">Promised {m.full(openPromise.committed_amount)} · received {m.full(openPromise.received)} · <strong>outstanding {m.full(openPromise.outstanding)}</strong>. This payment is deducted from it.</p>
                : <p className="rounded-2xl bg-alt p-3 text-xs text-muted">No open promise for this event. The amount received is recorded as the promise and paid in full, so nothing is left outstanding.</p>)}
              {(f.newSponsor || (typingSponsor && !f.sponsor)) && f.event && <p className="rounded-2xl bg-alt p-3 text-xs text-muted">A new sponsor has no promise yet. The amount received is recorded as the promise and paid in full, so nothing is left outstanding.</p>}</>}
            <OSelect label="Paid by" required value={modeId} onChange={(v) => set('mode', v)} error={err.mode} options={modes.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} />
            {account && <p className="-mt-2 flex items-center gap-1.5 px-1 text-xs text-muted"><Icon name="account_balance" size={16} />Goes into {account}</p>}
            <OField label={`Reference${mode?.requires_txn_ref ? '' : ' (optional)'}`} required={!!mode?.requires_txn_ref} value={f.txn} onChange={(v) => set('txn', v)} error={err.txn} />
            <OField label="Date received" type="date" value={f.rdate || today} onChange={(v) => set('rdate', v)} />
            {f.who === 'donor' && <OSelect label="Donor category (optional)" placeholder="Keep current" value={f.donorCat} onChange={(v) => set('donorCat', v)} options={cats2.rows.filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.name }))} />}
            <OField label="Note (optional)" value={f.title} onChange={(v) => set('title', v)} />
            <div><ProofPicker value={proof} onChange={setProof} required={!!mode?.requires_proof} label="Proof" />{err.proof && <p role="alert" className="mt-1 text-xs text-bad">{err.proof}</p>}</div>
          </>}

          {type === 'pledge' && <>
            <Segmented block label="Who promised" value={f.who} onChange={(v) => { set('who', v); setErr({}); }} items={[{ id: 'donor', label: 'Donor' }, ...(canSponsor ? [{ id: 'sponsor' as const, label: 'Sponsor' }] : [])]} />
            {f.who === 'donor'
              ? <OSelect label="Donor" required placeholder="Choose a donor" value={f.donor} onChange={(v) => set('donor', v)} error={err.donor} options={donors.rows.filter((d) => d.is_active).map((d) => ({ value: d.id, label: d.full_name }))} />
              : sponsorPicker}
            {eventPicker}
            {f.who === 'donor' && <>
              <OField label="Collected by (optional)" value={f.solicitor} onChange={(v) => set('solicitor', v)} />
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-alt p-3"><span className="text-sm font-medium">Restricted to a purpose</span><Switch checked={f.restricted} onChange={(v) => set('restricted', v)} label="Restricted to a purpose" /></div>
              {f.restricted && <OField label="Restricted to" required value={f.restrictionNote} onChange={(v) => set('restrictionNote', v)} error={err.restrictionNote} />}</>}
            <p className="rounded-2xl bg-alt p-3 text-xs text-muted">A promise is not money yet. It is counted under what is still to collect until a payment arrives.</p>
          </>}

          <button type="submit" disabled={busy} className="m3-state flex h-12 w-full items-center justify-center gap-2 rounded-ctl bg-primary text-sm font-medium text-onprimary shadow-[var(--shadow)]"><Icon name="check_circle" filled size={18} />{busy ? 'Saving…' : type === 'expense' ? (vol ? (own ? 'Submit Re-imbursement Request' : f.paidBy === 'sponsor' ? 'Submit for approval' : 'Submit Expense') : 'Record expense') : type === 'receive' ? 'Record receipt' : 'Record promise'}</button>
        </>}
      </form>
    </Sheet>
  );
}
