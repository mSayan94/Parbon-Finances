'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { data } from '@/lib/data';
import { uploadProof } from '@/lib/data/proof';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup, useProofRules, useToday } from '@/lib/queries';
import { Back, Card, PageTitle } from '@/components/ui';
import { Button, DateInput, Field, Modal, MoneyInput, Select, TextArea, TextInput, useToast } from '@/components/form';
import { emptyProof, ProofPicker, type ProofChoice } from '@/components/proof';

const schema = z.object({
  vendor: z.string().min(1, 'Choose a vendor'),
  category: z.string().min(1, 'Choose a category'),
  description: z.string().trim().min(1, 'Describe the expense'),
  amount: z.string().refine((v) => parseAmount(v) !== null, 'Enter an amount like 500 or 500.50'),
  invoice: z.string().trim().min(1, 'Enter the bill or invoice number'),
  date: z.string().min(1, 'Choose the bill date'),
  planned: z.enum(['planned', 'unplanned']),
  reason: z.string().optional(),
  event: z.string().optional(),
  fund: z.string().optional(),
  emergency: z.boolean().optional(),
  notes: z.string().optional(),
}).refine((v) => v.planned === 'planned' || !!v.reason?.trim(), { path: ['reason'], message: 'Say why it was not planned' });
type F = z.infer<typeof schema>;

export default function NewExpense() {
  const s = useSession();
  const r = useRouter();
  const toast = useToast();
  const today = useToday();
  const qc = useQueryClient();
  const vendors = useLookup('vendors');
  const cats = useLookup('expenseCategories');
  const events = useLookup('events');
  const funds = useLookup('funds');
  const kinds = useLookup('proofKinds');
  const rules = useProofRules();
  const [proof, setProof] = useState<ProofChoice>(emptyProof);
  const [saving, setSaving] = useState(false);
  const [newVendor, setNewVendor] = useState(false);
  const [vname, setVname] = useState('');
  const [dups, setDups] = useState<{ doc_no: string; bill_date: string; status: string }[]>([]);
  const f = useForm<F>({ resolver: zodResolver(schema), defaultValues: { date: today, planned: 'planned' } });
  const [vendor, amount, date, invoice, planned] = f.watch(['vendor', 'amount', 'date', 'invoice', 'planned']);
  useEffect(() => {
    const a = parseAmount(amount ?? '');
    if (!vendor || a === null || !date) { setDups([]); return; }
    const t = setTimeout(() => { data.findDuplicates(vendor, a, date, invoice).then(setDups).catch(() => setDups([])); }, 400);
    return () => clearTimeout(t);
  }, [vendor, amount, date, invoice]);
  if (!s.can('expense.submit')) return <PageTitle title="New expense" sub="You do not have permission to submit expenses." />;

  const addVendor = async () => {
    try {
      const v = await data.saveVendor({ name: vname.trim() });
      void qc.invalidateQueries({ queryKey: ['lookup'] });
      if (v) f.setValue('vendor', v.id, { shouldValidate: true });
      setNewVendor(false);
      setVname('');
    } catch (e) { toast(e instanceof Error ? e.message : 'Failed', 'bad'); }
  };
  const submit = f.handleSubmit(async (v) => {
    if (!proof.file) { toast('Add the bill (photo or file) first', 'bad'); return; }
    setSaving(true);
    try {
      const kind = proof.kindId || kinds.rows.find((k) => k.is_active)?.id || '';
      const up = await uploadProof(proof.file, kind, s.session!.user.id, rules);
      const id = await data.submitExpense({ yearId: s.year!.id, categoryId: v.category, vendorId: v.vendor, description: v.description, amount: parseAmount(v.amount)!, invoiceNo: v.invoice, billDate: v.date, notes: v.notes });
      await data.attachProof({ kindId: kind, path: up.storage_path, fileName: up.file_name, mime: up.mime, size: up.size_bytes, sha: up.sha256, expenseId: id });
      await data.classify({ expenseId: id, planned: v.planned === 'planned', reason: v.reason, eventId: v.event, fundId: v.fund, emergency: v.emergency });
      toast('Expense submitted');
      void qc.invalidateQueries();
      r.push(`/expenses/view/?id=${id}`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Failed', 'bad'); setSaving(false); }
  });
  const err = f.formState.errors;
  return (
    <>
      <Back href="/expenses/" label="Expenses" />
      <PageTitle title="New expense" sub="Attach the bill. An approver may be needed depending on the amount." />
      <form onSubmit={submit} noValidate className="grid gap-4 lg:grid-cols-2">
        <Card className="grid content-start gap-4">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1"><Field label="Vendor" error={err.vendor?.message}><Select {...f.register('vendor')} placeholder="Choose" options={vendors.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} /></Field></div>
            {s.can('vendor.write') && <button type="button" aria-label="Add a new payee/vendor" onClick={() => setNewVendor(true)} className="mb-px h-11 rounded-2xl bg-alt px-3"><Plus size={18} /></button>}
          </div>
          <Field label="Category" error={err.category?.message}><Select {...f.register('category')} placeholder="Choose" options={cats.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} /></Field>
          <Field label="What is it for?" error={err.description?.message}><TextInput {...f.register('description')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Bill amount" error={err.amount?.message}><MoneyInput {...f.register('amount')} /></Field>
            <Field label="Bill date" error={err.date?.message}><DateInput {...f.register('date')} /></Field>
          </div>
          <Field label="Bill / invoice number" error={err.invoice?.message}><TextInput {...f.register('invoice')} /></Field>
          {dups.length > 0 && <div role="alert" className="rounded-2xl bg-warnbg p-3 text-sm text-warn">Possible duplicate of {dups.map((d) => `${d.doc_no} (${d.bill_date})`).join(', ')}. You can still submit; it will be flagged.</div>}
        </Card>
        <Card className="grid content-start gap-4">
          <ProofPicker value={proof} onChange={setProof} required label="Bill" />
          <Field label="Was it planned?"><Select {...f.register('planned')} options={[{ value: 'planned', label: 'Planned' }, { value: 'unplanned', label: 'Not planned' }]} /></Field>
          {planned === 'unplanned' && <Field label="Why was it not planned?" error={err.reason?.message}><TextArea {...f.register('reason')} /></Field>}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Event"><Select {...f.register('event')} placeholder="None" options={events.rows.filter((e) => e.year_id === s.year!.id).map((e) => ({ value: e.id, label: e.name }))} /></Field>
            <Field label="Fund"><Select {...f.register('fund')} placeholder="General" options={funds.rows.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name }))} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" {...f.register('emergency')} />Emergency</label>
          <Field label="Notes"><TextArea {...f.register('notes')} /></Field>
          <Button disabled={saving} type="submit">{saving ? 'Submitting…' : 'Submit expense'}</Button>
        </Card>
      </form>
      {newVendor && (
        <Modal title="New vendor" onClose={() => setNewVendor(false)}>
          <Field label="Name"><TextInput autoFocus value={vname} onChange={(e) => setVname(e.target.value)} /></Field>
          <div className="mt-4 flex justify-end gap-2">
            <Button tone="quiet" onClick={() => setNewVendor(false)}>Cancel</Button>
            <Button disabled={!vname.trim()} onClick={addVendor}>Add vendor</Button>
          </div>
        </Modal>
      )}
    </>
  );
}
