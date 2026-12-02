'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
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
import { emptyProof, ProofPicker, type ProofChoice } from '@/components/proof';

const schema = z.object({
  sponsorship: z.string().min(1, 'Choose the sponsorship'),
  amount: z.string().refine((v) => parseAmount(v) !== null, 'Enter an amount like 500 or 500.50'),
  mode: z.string().min(1, 'Choose how it was paid'), date: z.string().min(1), txn: z.string().optional(), notes: z.string().optional(),
});
type F = z.infer<typeof schema>;

function Form() {
  const s = useSession(); const r = useRouter(); const toast = useToast(); const today = useToday(); const q = useSearchParams();
  const modes = useLookup('modes'); const sponsors = useLookup('sponsors'); const kinds = useLookup('proofKinds'); const rules = useProofRules();
  const [proof, setProof] = useState<ProofChoice>(emptyProof); const [saving, setSaving] = useState(false);
  const f = useForm<F>({ resolver: zodResolver(schema), defaultValues: { date: today, sponsorship: q.get('sponsorship') ?? '' } });
  const list = useQuery({ queryKey: ['spstatus', s.org?.id, s.year?.id], queryFn: () => data.sponsorshipStatus(s.year!.id) });
  const sel = list.data?.find((x) => x.sponsorship_id === f.watch('sponsorship')); const mode = modes.byId.get(f.watch('mode'));
  if (!s.can('sponsorship.record')) return <PageTitle title="Record a sponsor payment" sub="You do not have permission." />;
  const submit = f.handleSubmit(async (v) => {
    if (!proof.file) { toast('Add the proof (photo or file) first', 'bad'); return; }
    if (mode?.requires_txn_ref && !v.txn?.trim()) { f.setError('txn', { message: 'This payment type needs a reference' }); return; }
    setSaving(true);
    try {
      const up = await uploadProof(proof.file, proof.kindId || kinds.rows.find((k) => k.is_active)?.id || '', s.session!.user.id, rules);
      await data.recordSponsorPayment({ sponsorshipId: v.sponsorship, amount: parseAmount(v.amount)!, modeId: v.mode, receivedOn: v.date, txnRef: v.txn, notes: v.notes, proof: up });
      toast('Sponsor payment recorded'); r.push('/receipts/?tab=sponsors');
    } catch (e) { toast(e instanceof Error ? e.message : 'Failed', 'bad'); setSaving(false); }
  });
  return (
    <>
      <Back href="/receipts/" label="Receipts" />
      <PageTitle title="Record a sponsor payment" sub="Part payments are normal. It is posted as soon as you save." />
      <form onSubmit={submit} noValidate className="grid gap-4 lg:grid-cols-2">
        <Card className="grid content-start gap-4">
          <Field label="Sponsorship" error={f.formState.errors.sponsorship?.message}>
            <Select {...f.register('sponsorship')} placeholder="Choose" options={(list.data ?? []).map((x) => ({ value: x.sponsorship_id, label: `${sponsors.name(x.sponsor_id)} · ${s.money.full(x.committed_amount)}` }))} />
          </Field>
          {sel && <p className="rounded-2xl bg-alt p-3 text-sm">Promised {s.money.full(sel.committed_amount)} · received {s.money.full(sel.received)} · <strong>outstanding {s.money.full(sel.outstanding)}</strong></p>}
          <Field label="Amount received" error={f.formState.errors.amount?.message}><MoneyInput {...f.register('amount')} /></Field>
          <Field label="Paid by" error={f.formState.errors.mode?.message}><Select {...f.register('mode')} placeholder="Choose" options={modes.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} /></Field>
          <Field label={`Reference${mode?.requires_txn_ref ? ' (required)' : ' (optional)'}`} error={f.formState.errors.txn?.message}><TextInput {...f.register('txn')} /></Field>
          <Field label="Date received"><DateInput {...f.register('date')} /></Field>
        </Card>
        <Card className="grid content-start gap-4">
          <ProofPicker value={proof} onChange={setProof} required />
          <Field label="Notes"><TextArea {...f.register('notes')} /></Field>
          <Button disabled={saving} type="submit">{saving ? 'Saving…' : 'Record payment'}</Button>
        </Card>
      </form>
    </>
  );
}
export default function Page() { return <Suspense><Form /></Suspense>; }
