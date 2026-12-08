'use client';
import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { data } from '@/lib/data';
import { uploadProof } from '@/lib/data/proof';
import { useSession } from '@/lib/session';
import { usePersona } from '@/lib/persona';
import { parseAmount, useLookup, useProofRules, useToday } from '@/lib/queries';
import { Chip, Icon, OField, OSelect, Segmented, Sheet, Switch } from './m3';
import { emptyProof, ProofPicker, type ProofChoice } from './proof';
import { useToast } from './form';

export type LogType = 'receive' | 'expense' | 'pledge';

/** The guided entry sheet. Every list in it comes from the database; saving goes through the same functions as the full forms. */
export function QuickLog(p: { open: boolean; initial?: LogType; onClose: () => void }) {
  // Nothing is fetched until the sheet is first opened, so ordinary screens stay light.
  const [seen, setSeen] = useState(false); useEffect(() => { if (p.open) setSeen(true); }, [p.open]);
  return seen ? <QuickLogSheet {...p} /> : null;
}

function QuickLogSheet({ open, initial, onClose }: { open: boolean; initial?: LogType; onClose: () => void }) {
  const s = useSession(); const m = s.money; const persona = usePersona(); const toast = useToast(); const qc = useQueryClient(); const today = useToday();
  const contrib = persona === 'contributor';
  // Direct vendor payment is open to anyone holding the permission. A volunteer's expense always names the vendor; the Treasurer reimburses a volunteer unless the switch says the vendor was paid directly. A volunteer never pays another volunteer.
  const isTreasurer = s.can('expense.approve'); const canD2v = s.can('expense.d2v_submit'); const people = useLookup('members');
  const types = useMemo(() => [
    s.can('donation.record') && { id: 'receive' as LogType, label: contrib ? 'Cash receipt' : 'Receive' },
    s.can('expense.submit') && { id: 'expense' as LogType, label: contrib ? 'Log expense' : 'Expense' },
    s.canAny('sponsorship.record', 'donor.write') && { id: 'pledge' as LogType, label: 'Pledge' },
  ].filter(Boolean) as { id: LogType; label: string }[], [s, contrib]);
  const [type, setType] = useState<LogType>('expense');
  useEffect(() => { if (open) setType(initial && types.some((x) => x.id === initial) ? initial : (types[0]?.id ?? 'expense')); }, [open, initial, types]);

  const modes = useLookup('modes'); const accounts = useLookup('accounts'); const cats = useLookup('expenseCategories'); const vendors = useLookup('vendors');
  const events = useLookup('events'); const donors = useLookup('donors'); const sponsors = useLookup('sponsors'); const kinds = useLookup('proofKinds'); const rules = useProofRules();
  const blank = { amount: '', title: '', vendor: '', newVendor: '', invoice: '', event: '', category: '', unplanned: false, reason: '', donor: '', sponsor: '', mode: '', txn: '', who: 'donor' as 'donor' | 'sponsor', restricted: false, restrictionNote: '', solicitor: '', d2v: false, payee: '' };
  const [f, setF] = useState(blank); const [proof, setProof] = useState<ProofChoice>(emptyProof); const [err, setErr] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof blank>(k: K, v: (typeof blank)[K]) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => { if (!open) { const t = setTimeout(() => { setF(blank); setProof(emptyProof); setErr({}); setBusy(false); }, 300); return () => clearTimeout(t); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);

  const step = typeof s.settings['quicklog.step'] === 'number' ? (s.settings['quicklog.step'] as number) : null;
  const chips = Array.isArray(s.settings['quicklog.chips']) ? (s.settings['quicklog.chips'] as number[]) : [];
  const threshold = typeof s.settings['approval.threshold'] === 'number' ? (s.settings['approval.threshold'] as number) : null;
  const bump = (d: number) => set('amount', String(Math.max(0, (parseAmount(f.amount) ?? 0) + d)).replace(/^0+(?=\d)/, '') || '');
  const mode = modes.byId.get(f.mode || (modes.rows.find((x) => x.is_active)?.id ?? ''));
  const modeId = f.mode || mode?.id || '';
  const account = accounts.name(mode?.default_account_id);
  const yearEvents = events.rows.filter((e) => e.year_id === s.year?.id);
  const kindId = proof.kindId || kinds.rows.find((k) => k.is_active)?.id || '';

  const fail = (e: Record<string, string>) => { setErr(e); return Object.keys(e).length > 0; };
  const save = async () => {
    const amount = parseAmount(f.amount); const e: Record<string, string> = {};
    if (amount === null) e.amount = 'Enter an amount like 500 or 500.50';
    setBusy(true);
    try {
      if (type === 'expense') {
        const toVendor = !isTreasurer || f.d2v; if (!f.title.trim()) e.title = 'Say what it is for'; if (toVendor && !f.vendor && !f.newVendor.trim()) e.vendor = 'Choose or add a vendor'; if (!toVendor && !f.payee) e.payee = 'Choose who is being reimbursed'; if (f.d2v && !f.mode && !modeId) e.mode = 'Choose how it was paid'; if (!f.category) e.category = 'Choose a category';
        if (!f.invoice.trim()) e.invoice = 'Enter the bill number'; if (f.unplanned && !f.reason.trim()) e.reason = 'Say why it was not planned'; if (!proof.file) e.proof = 'Add the bill (photo or file)';
        if (fail(e)) { setBusy(false); return; }
        let vendorId: string | null = f.vendor;
        if (isTreasurer && !f.d2v) vendorId = null;
        else if (!vendorId) { const v = await data.saveVendor({ name: f.newVendor.trim() }); vendorId = v!.id; void qc.invalidateQueries({ queryKey: ['lookup'] }); }
        const up = await uploadProof(proof.file!, kindId, s.session!.user.id, rules);
        if (isTreasurer || f.d2v) {
          const common = { yearId: s.year!.id, categoryId: f.category, description: f.title.trim(), invoiceNo: f.invoice.trim(), billDate: today, eventId: f.event || null, unplannedReason: f.unplanned ? f.reason.trim() : undefined };
          if (f.d2v) await data.recordD2v({ ...common, vendorId: vendorId!, billAmount: amount!, payAmount: amount!, modeId, paidOn: today, billProof: up, paymentProof: up });
          else await data.submitReimbursement({ ...common, vendorId: null, createdFor: f.payee === s.session!.user.id ? null : f.payee, billAmount: amount!, claimAmount: amount!, paidOn: today, proof: up });
          toast(`${m.full(amount)} ${f.d2v ? 'paid to the vendor, waiting for verification' : 'reimbursement submitted'}`, 'good'); void qc.invalidateQueries(); onClose(); return;
        }
        const id = await data.submitExpense({ yearId: s.year!.id, categoryId: f.category, vendorId: vendorId!, description: f.title.trim(), amount: amount!, invoiceNo: f.invoice.trim(), billDate: today });
        await data.attachProof({ kindId, path: up.storage_path, fileName: up.file_name, mime: up.mime, size: up.size_bytes, sha: up.sha256, expenseId: id });
        await data.classify({ expenseId: id, planned: !f.unplanned, reason: f.unplanned ? f.reason.trim() : undefined, eventId: f.event || undefined, emergency: false });
        toast(`${m.full(amount)} expense submitted`, 'good', { undo: async () => { try { await data.cancel(id, 'Undone straight after submitting'); toast('Expense cancelled'); void qc.invalidateQueries(); } catch (x) { toast(x instanceof Error ? x.message : 'Could not undo', 'bad'); } } });
      } else if (type === 'receive') {
        if (!f.donor) e.donor = 'Choose a donor'; if (!modeId) e.mode = 'Choose how it was paid'; if (mode?.requires_txn_ref && !f.txn.trim()) e.txn = 'This payment type needs a reference'; if (!proof.file) e.proof = 'Add the proof (photo or file)';
        if (fail(e)) { setBusy(false); return; }
        const up = await uploadProof(proof.file!, kindId, s.session!.user.id, rules);
        const id = await data.recordDonation({ yearId: s.year!.id, donorId: f.donor, amount: amount!, modeId, receivedOn: today, txnRef: f.txn, notes: f.title, proof: up });
        toast(`${m.full(amount)} received`, 'good', s.can('donation.void') ? { undo: async () => { try { await data.voidDonation(id, 'Undone straight after recording'); toast('Donation voided'); void qc.invalidateQueries(); } catch (x) { toast(x instanceof Error ? x.message : 'Could not undo', 'bad'); } } } : undefined);
      } else {
        if (f.who === 'donor' && f.restricted && !f.restrictionNote.trim()) e.restrictionNote = 'Say what the money is restricted to'; if (f.who === 'donor' && !f.donor) e.donor = 'Choose a donor'; if (f.who === 'sponsor' && !f.sponsor) e.sponsor = 'Choose a sponsor';
        if (fail(e)) { setBusy(false); return; }
        if (f.who === 'donor' && (f.restricted || f.solicitor.trim())) await data.createCommitment({ yearId: s.year!.id, donorId: f.donor, committed: amount!, restricted: f.restricted, restrictionNote: f.restrictionNote.trim(), solicitorName: f.solicitor }); else if (f.who === 'donor') await data.setPledge(s.year!.id, f.donor, amount!); else await data.createSponsorship({ yearId: s.year!.id, sponsorId: f.sponsor, committed: amount!, eventId: f.event || null });
        toast(`${m.full(amount)} promised`);
      }
      void qc.invalidateQueries(); onClose();
    } catch (x) { toast(x instanceof Error ? x.message : 'Something went wrong', 'bad'); setBusy(false); }
  };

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
            {canD2v && <div className="flex items-center justify-between gap-3 rounded-2xl bg-alt p-3"><span className="text-sm font-medium">Paid directly to the vendor/external payee/third party payee</span><Switch checked={f.d2v} onChange={(v) => set('d2v', v)} label="Paid directly to the vendor/external payee/third party payee" /></div>}
            {isTreasurer && !f.d2v ? <OSelect label="Reimburse to" required placeholder="Choose a volunteer" value={f.payee} onChange={(v) => set('payee', v)} error={err.payee} options={people.rows.map((p) => ({ value: p.id, label: p.full_name }))} />
              : f.newVendor || !vendors.rows.some((v) => v.is_active) ? <OField label="New vendor/payee name" required value={f.newVendor} onChange={(v) => { set('newVendor', v); set('vendor', ''); }} error={err.vendor} />
              : <OSelect label="Vendor or shop" required placeholder="Choose" value={f.vendor} onChange={(v) => set('vendor', v)} error={err.vendor} options={vendors.rows.filter((v) => v.is_active).map((v) => ({ value: v.id, label: v.name }))} />}
            {s.can('vendor.write') && !(isTreasurer && !f.d2v) && <button type="button" className="-mt-2 justify-self-start text-xs font-semibold text-primary" onClick={() => { if (f.newVendor) set('newVendor', ''); else { set('newVendor', ' '); set('vendor', ''); } }}>{f.newVendor ? 'Choose an existing vendor/payee' : 'Add Vendor/Payee'}</button>}
            <OField label="Bill or invoice number" required value={f.invoice} onChange={(v) => set('invoice', v)} error={err.invoice} />
            {yearEvents.length > 0 && <div className="grid gap-1.5"><span className="text-xs font-medium text-muted">Event</span><div className="flex flex-wrap gap-1.5"><Chip on={f.event === ''} onClick={() => set('event', '')}>None</Chip>{yearEvents.map((e) => <Chip key={e.id} on={f.event === e.id} onClick={() => set('event', e.id)}>{e.name}</Chip>)}</div></div>}
            <div className="grid gap-1.5"><span className="text-xs font-medium text-muted">Category <span className="text-bad">*</span></span>
              <div className="flex flex-wrap gap-1.5">{cats.rows.filter((c) => c.is_active).map((c) => <Chip key={c.id} on={f.category === c.id} onClick={() => set('category', c.id)}>{c.name}</Chip>)}</div>
              {err.category && <p role="alert" className="text-xs text-bad">{err.category}</p>}</div>
            <div className="grid gap-2.5 rounded-2xl border border-line bg-alt p-3.5">
              <div className="flex items-center justify-between gap-3"><div><div className="text-xs font-semibold">Mark as unplanned or unexpected</div>
                <div className="text-[11px] text-muted">{threshold !== null ? `Bills above ${m.full(threshold)} go to the approval queue.` : 'Unplanned bills are flagged for review.'}</div></div>
                <Switch checked={f.unplanned} onChange={(v) => set('unplanned', v)} label="Unplanned expense" /></div>
              <div className={clsx('grid transition-all duration-300', f.unplanned ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}><div className="overflow-hidden"><div className="pt-1.5"><OField label="Why was it not planned?" required value={f.reason} onChange={(v) => set('reason', v)} error={err.reason} /></div></div></div>
            </div>
            <div><ProofPicker value={proof} onChange={setProof} required label="Bill" />{err.proof && <p role="alert" className="mt-1 text-xs text-bad">{err.proof}</p>}</div>
          </>}

          {type === 'receive' && <>
            <OSelect label="Donor" required placeholder="Choose a donor" value={f.donor} onChange={(v) => set('donor', v)} error={err.donor} options={donors.rows.filter((d) => d.is_active).map((d) => ({ value: d.id, label: d.full_name + (d.block || d.flat ? ` (${[d.block, d.flat].filter(Boolean).join('-')})` : '') }))} />
            <OSelect label="Paid by" required value={modeId} onChange={(v) => set('mode', v)} error={err.mode} options={modes.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} />
            {account && <p className="-mt-2 flex items-center gap-1.5 px-1 text-xs text-muted"><Icon name="account_balance" size={16} />Goes into {account}</p>}
            <OField label={`Reference${mode?.requires_txn_ref ? '' : ' (optional)'}`} required={!!mode?.requires_txn_ref} value={f.txn} onChange={(v) => set('txn', v)} error={err.txn} />
            <OField label="Note (optional)" value={f.title} onChange={(v) => set('title', v)} />
            <div><ProofPicker value={proof} onChange={setProof} required label="Proof" />{err.proof && <p role="alert" className="mt-1 text-xs text-bad">{err.proof}</p>}</div>
          </>}

          {type === 'pledge' && <>
            <Segmented block label="Who promised" value={f.who} onChange={(v) => set('who', v)} items={[{ id: 'donor', label: 'Donor' }, ...(s.can('sponsorship.record') ? [{ id: 'sponsor' as const, label: 'Sponsor' }] : [])]} />
            {f.who === 'donor'
              ? <OSelect label="Donor" required placeholder="Choose a donor" value={f.donor} onChange={(v) => set('donor', v)} error={err.donor} options={donors.rows.filter((d) => d.is_active).map((d) => ({ value: d.id, label: d.full_name }))} />
              : <><OSelect label="Sponsor" required placeholder="Choose a sponsor" value={f.sponsor} onChange={(v) => set('sponsor', v)} error={err.sponsor} options={sponsors.rows.filter((d) => d.is_active).map((d) => ({ value: d.id, label: d.name }))} />
                {yearEvents.length > 0 && <div className="grid gap-1.5"><span className="text-xs font-medium text-muted">Event</span><div className="flex flex-wrap gap-1.5"><Chip on={f.event === ''} onClick={() => set('event', '')}>None</Chip>{yearEvents.map((e) => <Chip key={e.id} on={f.event === e.id} onClick={() => set('event', e.id)}>{e.name}</Chip>)}</div></div>}</>}
            {f.who === 'donor' && <>
              <OField label="Collected by (optional)" value={f.solicitor} onChange={(v) => set('solicitor', v)} />
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-alt p-3"><span className="text-sm font-medium">Restricted to a purpose</span><Switch checked={f.restricted} onChange={(v) => set('restricted', v)} label="Restricted to a purpose" /></div>
              {f.restricted && <OField label="Restricted to" required value={f.restrictionNote} onChange={(v) => set('restrictionNote', v)} error={err.restrictionNote} />}</>}
            <p className="rounded-2xl bg-alt p-3 text-xs text-muted">A promise is not money yet. It is counted under what is still to collect until a payment arrives.</p>
          </>}

          <button type="submit" disabled={busy} className="m3-state flex h-12 w-full items-center justify-center gap-2 rounded-ctl bg-primary text-sm font-medium text-onprimary shadow-[var(--shadow)]"><Icon name="check_circle" filled size={18} />{busy ? 'Saving…' : type === 'expense' ? 'Record expense' : type === 'receive' ? 'Record receipt' : 'Record promise'}</button>
        </>}
      </form>
    </Sheet>
  );
}
