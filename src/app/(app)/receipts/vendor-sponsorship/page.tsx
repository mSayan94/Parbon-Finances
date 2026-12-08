'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup, useToday } from '@/lib/queries';
import { t } from '@/lib/i18n';
import { Back, Card, PageTitle } from '@/components/ui';
import { Button, DateInput, Field, MoneyInput, Select, TextArea, TextInput, useToast } from '@/components/form';

export default function VendorSponsorship() {
  const s = useSession(); const r = useRouter(); const toast = useToast(); const today = useToday(); const sponsors = useLookup('sponsors'); const vendors = useLookup('vendors');
  const [f, setF] = useState({ sponsorship: '', vendor: '', vendorName: '', amount: '', date: '', ref: '', notes: '' }); const [busy, setBusy] = useState(false);
  const list = useQuery({ queryKey: ['spstatus', s.org?.id, s.year?.id], queryFn: () => data.sponsorshipStatus(s.year!.id), enabled: !!s.year });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  if (!s.can('sponsorship.record')) return <PageTitle title={t.vendorSponsor.title} sub="You do not have permission." />;
  const go = async () => {
    const amount = parseAmount(f.amount);
    if (!f.sponsorship || amount === null || (!f.vendor && !f.vendorName.trim())) { toast('Choose the sponsorship, the vendor and an amount', 'bad'); return; }
    setBusy(true);
    try { await data.recordVendorSponsorship({ sponsorshipId: f.sponsorship, amount, paidOn: f.date || today, vendorId: f.vendor || null, vendorName: f.vendorName.trim() || undefined, txnRef: f.ref || undefined, notes: f.notes || undefined }); toast(t.vendorSponsor.saved); r.push('/receipts/'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Failed', 'bad'); setBusy(false); }
  };
  return (
    <>
      <Back href="/receipts/" /><PageTitle title={t.vendorSponsor.title} sub={t.vendorSponsor.sub} />
      <Card className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label={t.vendorSponsor.sponsorship}><Select value={f.sponsorship} onChange={set('sponsorship')} placeholder="Choose" options={(list.data ?? []).map((x) => ({ value: x.sponsorship_id, label: `${sponsors.name(x.sponsor_id)} (${s.money.full(x.outstanding)} outstanding)` }))} /></Field></div>
        <Field label={t.vendorSponsor.vendor}><Select value={f.vendor} onChange={set('vendor')} placeholder="None" options={vendors.rows.filter((v) => v.is_active).map((v) => ({ value: v.id, label: v.name }))} /></Field>
        <Field label={t.vendorSponsor.vendorName}><TextInput value={f.vendorName} onChange={set('vendorName')} /></Field>
        <Field label={t.vendorSponsor.amount}><MoneyInput value={f.amount} onChange={set('amount')} /></Field>
        <Field label={t.vendorSponsor.paidOn}><DateInput value={f.date || today} onChange={set('date')} /></Field>
        <Field label={t.vendorSponsor.ref}><TextInput value={f.ref} onChange={set('ref')} /></Field>
        <div className="sm:col-span-2"><Field label={t.vendorSponsor.notes}><TextArea value={f.notes} onChange={set('notes')} /></Field></div>
        <div className="sm:col-span-2 flex justify-end"><Button disabled={busy} onClick={go}>{t.vendorSponsor.save}</Button></div>
      </Card>
    </>
  );
}
