'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { uploadProof } from '@/lib/data/proof';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup, useProofRules, useToday } from '@/lib/queries';
import { Back, Card, PageTitle } from '@/components/ui';
import { Button, DateInput, Field, MoneyInput, Select, TextArea, TextInput, useToast } from '@/components/form';
import { DonorPicker } from '@/components/pickers';
import { emptyProof, ProofPicker, type ProofChoice } from '@/components/proof';

const schema = z.object({
  donor: z.string().min(1, 'Choose a donor'),
  amount: z.string().refine((v) => parseAmount(v) !== null, 'Enter an amount like 500 or 500.50'),
  mode: z.string().min(1, 'Choose how it was paid'),
  date: z.string().min(1, 'Choose the date'),
  txn: z.string().optional(), promise: z.string().optional(), category: z.string().optional(), notes: z.string().optional(),
});
type F = z.infer<typeof schema>;

export default function NewDonation() {
  const s = useSession(); const r = useRouter(); const toast = useToast(); const today = useToday();
  const modes = useLookup('modes'); const cats = useLookup('donorCategories'); const kinds = useLookup('proofKinds'); const rules = useProofRules();
  const [proof, setProof] = useState<ProofChoice>(emptyProof); const [saving, setSaving] = useState(false);
  const f = useForm<F>({ resolver: zodResolver(schema), defaultValues: { date: today } });
  const donorId = f.watch('donor'); const mode = modes.byId.get(f.watch('mode'));
  const pledges = useQuery({ queryKey: ['pledges', s.org?.id, s.year?.id], queryFn: () => data.pledges(s.year!.id) });
  const mine = pledges.data?.find((p) => p.donor_id === donorId);
  const m = s.money;
  if (!s.can('donation.record')) return <PageTitle title="Record a donation" sub="You do not have permission to record donations." />;

  const submit = f.handleSubmit(async (v) => {
    if (!proof.file) { toast('Add the proof (photo or file) first', 'bad'); return; }
    if (mode?.requires_txn_ref && !v.txn?.trim()) { f.setError('txn', { message: 'This payment type needs a reference' }); return; }
    setSaving(true);
    try {
      const up = await uploadProof(proof.file, proof.kindId || kinds.rows.find((k) => k.is_active)?.id || '', s.session!.user.id, rules);
      const promise = v.promise ? parseAmount(v.promise) : null;
      await data.recordDonation({ yearId: s.year!.id, donorId: v.donor, amount: parseAmount(v.amount)!, modeId: v.mode, receivedOn: v.date, txnRef: v.txn, committed: promise, categoryId: v.category, notes: v.notes, proof: up });
      toast('Donation recorded'); r.push('/receipts/');
    } catch (e) { toast(e instanceof Error ? e.message : 'Failed', 'bad'); setSaving(false); }
  });
  return (
    <>
      <Back href="/receipts/" label="Receipts" />
      <PageTitle title="Record a donation" sub={`${s.year?.label}. It is posted to the cash book as soon as you save.`} />
      <form onSubmit={submit} noValidate className="grid gap-4 lg:grid-cols-2">
        <Card className="grid content-start gap-4">
          <DonorPicker value={donorId ?? ''} onChange={(id) => f.setValue('donor', id, { shouldValidate: true })} error={f.formState.errors.donor?.message} />
          {mine && <p className="rounded-2xl bg-alt p-3 text-sm">Promised {m.full(mine.committed_amount)} · received {m.full(mine.received)} · <strong>still due {m.full(Math.max(Number(mine.balance_due), 0))}</strong></p>}
          <Field label="Amount received" error={f.formState.errors.amount?.message}><MoneyInput {...f.register('amount')} /></Field>
          <Field label="Paid by" error={f.formState.errors.mode?.message}><Select {...f.register('mode')} placeholder="Choose" options={modes.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} /></Field>
          <Field label={`Reference${mode?.requires_txn_ref ? ' (required)' : ' (optional)'}`} error={f.formState.errors.txn?.message}><TextInput {...f.register('txn')} /></Field>
          <Field label="Date received" error={f.formState.errors.date?.message}><DateInput {...f.register('date')} /></Field>
        </Card>
        <Card className="grid content-start gap-4">
          <ProofPicker value={proof} onChange={setProof} required />
          {!mine && <Field label="Promised total (optional)" hint="Sets what this donor has promised for the year"><MoneyInput {...f.register('promise')} /></Field>}
          <Field label="Category"><Select {...f.register('category')} placeholder="Keep current" options={cats.rows.filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.name }))} /></Field>
          <Field label="Notes"><TextArea {...f.register('notes')} /></Field>
          <Button disabled={saving} type="submit">{saving ? 'Saving…' : 'Record donation'}</Button>
        </Card>
      </form>
    </>
  );
}
