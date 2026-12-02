'use client';
import { useState } from 'react';
import { data } from '@/lib/data';
import { uploadProof } from '@/lib/data/proof';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup, useProofRules, useToday } from '@/lib/queries';
import { Button, DateInput, Field, Modal, MoneyInput, Select, TextInput, useAction } from './form';
import { emptyProof, ProofPicker, type ProofChoice } from './proof';
import { DonorPicker, SponsorPicker } from './pickers';

/** Attach a bill or payment proof to an expense (or to one of its payments). */
export function AddProofDialog({ expenseId, paymentId, title = 'Add the bill', onClose }: { expenseId?: string; paymentId?: string; title?: string; onClose: () => void }) {
  const s = useSession();
  const kinds = useLookup('proofKinds');
  const rules = useProofRules();
  const [p, setP] = useState<ProofChoice>(emptyProof);
  const act = useAction(async () => {
    const kind = p.kindId || kinds.rows.find((k) => k.is_active)?.id || '';
    const up = await uploadProof(p.file!, kind, s.session!.user.id, rules);
    await data.attachProof({ kindId: kind, path: up.storage_path, fileName: up.file_name, mime: up.mime, size: up.size_bytes, sha: up.sha256, expenseId, paymentId });
  }, 'Proof added');
  return (
    <Modal title={title} onClose={onClose}>
      <ProofPicker value={p} onChange={setP} required />
      <div className="mt-4 flex justify-end gap-2">
        <Button tone="quiet" onClick={onClose}>Cancel</Button>
        <Button disabled={!p.file || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Upload</Button>
      </div>
    </Modal>
  );
}

/** Pay an expense, in full or in part. Optionally on behalf of a donor or sponsor who paid the vendor directly: it reduces their promise. */
export function PayDialog({ expenseId, due, hasBill, onClose }: { expenseId: string; due: number; hasBill: boolean; onClose: () => void }) {
  const s = useSession();
  const today = useToday();
  const modes = useLookup('modes');
  const stages = useLookup('stages');
  const funded = useLookup('fundedBy');
  const [f, setF] = useState({ amount: String(due), mode: '', stage: '', fundedBy: '', date: today, txn: '', noBill: '' });
  const [payer, setPayer] = useState<'org' | 'donor' | 'sponsor'>('org');
  const [donor, setDonor] = useState('');
  const [sponsor, setSponsor] = useState('');
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const fb = funded.byId.get(f.fundedBy);
  const mode = modes.byId.get(f.mode);
  const act = useAction(() => data.pay({
    expenseId, amount: parseAmount(f.amount)!, modeId: f.mode, stageId: f.stage, fundedById: f.fundedBy, paidOn: f.date,
    donorId: payer === 'donor' ? donor : null, sponsorId: payer === 'sponsor' ? sponsor : null, txnRef: f.txn, noBillReason: f.noBill,
  }), 'Payment recorded');
  const ready = parseAmount(f.amount) !== null && f.mode && f.stage && f.fundedBy && f.date
    && (payer !== 'donor' || donor) && (payer !== 'sponsor' || sponsor) && (!mode?.requires_txn_ref || f.txn.trim());
  return (
    <Modal title="Record a payment" onClose={onClose}>
      <div className="grid gap-3">
        <Field label={`Amount (${s.money.full(due)} due)`}><MoneyInput value={f.amount} onChange={(e) => set('amount', e.target.value)} /></Field>
        <Field label="Paid by"><Select value={f.mode} onChange={(e) => set('mode', e.target.value)} placeholder="Choose" options={modes.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Stage"><Select value={f.stage} onChange={(e) => set('stage', e.target.value)} placeholder="Choose" options={stages.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} /></Field>
          <Field label="Funded by"><Select value={f.fundedBy} onChange={(e) => { set('fundedBy', e.target.value); if (funded.byId.get(e.target.value)?.is_donor_funded) setPayer('donor'); else if (payer === 'donor') setPayer('org'); }} placeholder="Choose" options={funded.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} /></Field>
        </div>
        <Field label="Who paid the vendor?"><Select value={payer} onChange={(e) => setPayer(e.target.value as typeof payer)} options={[{ value: 'org', label: 'The organisation' }, { value: 'donor', label: 'A donor, directly' }, { value: 'sponsor', label: 'A sponsor, directly' }]} /></Field>
        {payer === 'donor' && <DonorPicker value={donor} onChange={setDonor} />}
        {payer === 'sponsor' && <SponsorPicker value={sponsor} onChange={setSponsor} />}
        {(payer !== 'org' || fb?.is_donor_funded) && <p className="rounded-2xl bg-alt p-3 text-xs text-muted">This reduces what they promised, and is counted as their contribution.</p>}
        <Field label={`Reference${mode?.requires_txn_ref ? ' (required)' : ' (optional)'}`}><TextInput value={f.txn} onChange={(e) => set('txn', e.target.value)} /></Field>
        <Field label="Date paid"><DateInput value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
        {!hasBill && <Field label="No bill: reason" hint="Flagged for review"><TextInput value={f.noBill} onChange={(e) => set('noBill', e.target.value)} /></Field>}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button tone="quiet" onClick={onClose}>Cancel</Button>
        <Button disabled={!ready || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Record payment</Button>
      </div>
    </Modal>
  );
}
