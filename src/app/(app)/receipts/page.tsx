'use client';
import { t } from '@/lib/i18n';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { parseAmount, useLookup, useStatusLabel, useTab } from '@/lib/queries';
import { Card, Empty, ErrorBox, PageTitle, SearchBox, Skeleton, Stat, StatusPill, Tabs } from '@/components/ui';
import { Button, Field, Modal, MoneyInput, ReasonDialog, Select, TextArea, useAction } from '@/components/form';
import { DonorPicker, SponsorPicker } from '@/components/pickers';
import { useToday } from '@/lib/queries';
import { DonorDirectory, EntityManager } from '@/components/directory';
import { useOpenProof } from '@/components/open-proof';

const TABS = ['donations', 'promises', 'sponsors', 'donors'] as const;

export default function Receipts() {
  const s = useSession(); const [tab, setTab] = useTab<(typeof TABS)[number]>('donations', TABS); const [q, setQ] = useState('');
  const [dlg, setDlg] = useState<null | { kind: 'void-donation' | 'void-sp'; id: string } | { kind: 'pledge'; donorId?: string } | { kind: 'sponsorship' }>(null);
  const y = s.year!.id; const org = s.org!.id; const m = s.money; const label = useStatusLabel();
  const donors = useLookup('donors'); const sponsors = useLookup('sponsors'); const modes = useLookup('modes'); const events = useLookup('events');
  const donations = useQuery({ queryKey: ['donations', org, y], queryFn: () => data.donations(y) });
  const pledges = useQuery({ queryKey: ['pledges', org, y], queryFn: () => data.pledges(y) });
  const sps = useQuery({ queryKey: ['spstatus', org, y], queryFn: () => data.sponsorshipStatus(y) });
  const spp = useQuery({ queryKey: ['sppay', org, y], queryFn: () => data.sponsorPayments(y) });
  const openProof = useOpenProof(); const [manage, setManage] = useState(false);
  const proofs = useQuery({ queryKey: ['receiptproofs', org, y, donations.data?.length, spp.data?.length], queryFn: () => data.receiptProofs((donations.data ?? []).map((d) => d.id), (spp.data ?? []).map((p) => p.id)), enabled: !!donations.data && !!spp.data });
  const proofOf = (col: 'donation_payment_id' | 'sponsorship_payment_id', id: string) => (proofs.data ?? []).find((p) => p[col] === id);
  const voidD = useAction(({ id, reason }: { id: string; reason: string }) => data.voidDonation(id, reason), 'Donation voided');
  const voidS = useAction(({ id, reason }: { id: string; reason: string }) => data.voidSponsorPayment(id, reason), 'Payment voided');

  const dn = (id?: string | null) => donors.name(id); const needle = q.trim().toLowerCase();
  const posted = (donations.data ?? []).filter((d) => d.status === 'verified');
  const totalIn = posted.reduce((a, d) => a + Number(d.amount), 0) + (spp.data ?? []).filter((p) => p.status === 'verified').reduce((a, p) => a + Number(p.amount), 0);
  const dRows = useMemo(() => (donations.data ?? []).filter((d) => !needle || [d.doc_no, dn(d.pledges?.donor_id), d.txn_ref ?? ''].join(' ').toLowerCase().includes(needle)), [donations.data, needle, donors.rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const pRows = (pledges.data ?? []).filter((p) => !needle || dn(p.donor_id).toLowerCase().includes(needle));
  const sRows = (sps.data ?? []).filter((p) => !needle || sponsors.name(p.sponsor_id).toLowerCase().includes(needle));

  return (
    <>
      <PageTitle title="Receipts" sub={s.year?.label} right={<div className="flex gap-2">
        {s.can('donation.record') && <Link href="/receipts/new/" className="rounded-2xl bg-primary px-4 py-2.5 text-sm font-semibold text-onprimary shadow-[var(--glow)]">Donation</Link>}
        {s.can('sponsorship.record') && <Link href="/receipts/sponsor-payment/" className="rounded-2xl bg-alt px-4 py-2.5 text-sm font-semibold">Sponsor payment</Link>}
        {s.can('sponsorship.record') && <Link href="/receipts/vendor-sponsorship/" className="rounded-2xl bg-alt px-4 py-2.5 text-sm font-semibold">{t.vendorSponsor.link}</Link>}</div>} />
      <div className="mb-4 grid grid-cols-3 gap-3"><Stat label="Received this year" value={m.full(totalIn)} tone="good" />
        <Stat label="Promised by donors" value={m.full((pledges.data ?? []).reduce((a, p) => a + Number(p.committed_amount), 0))} />
        <Stat label="Sponsors outstanding" value={m.full((sps.data ?? []).reduce((a, p) => a + Number(p.outstanding), 0))} tone="warn" /></div>
      <Tabs value={tab} onChange={setTab} items={[{ id: 'donations', label: 'Donations' }, { id: 'promises', label: 'Donor promises' }, { id: 'sponsors', label: 'Sponsors' }, { id: 'donors', label: 'Donors' }]} />
      {tab !== 'donors' && <div className="mb-3 flex gap-2"><SearchBox value={q} onChange={setQ} placeholder="Search" />
        {tab === 'promises' && s.can('donor.write') && <Button onClick={() => setDlg({ kind: 'pledge' })}>Set promise</Button>}
        {tab === 'sponsors' && s.can('sponsorship.record') && <><Button tone="quiet" onClick={() => setManage(true)}>Sponsors</Button><Button onClick={() => setDlg({ kind: 'sponsorship' })}>New sponsorship</Button></>}</div>}
      {tab === 'donors' && <DonorDirectory />}

      {tab === 'donations' && (donations.error ? <ErrorBox error={donations.error} /> : !donations.data ? <Skeleton className="h-40" /> : dRows.length === 0 ? <Empty title="No donations yet" /> :
        <Card className="divide-y divide-line !p-0">{dRows.map((d) => (
          <div key={d.id} className="flex items-center justify-between gap-3 p-4">
            <div className="min-w-0"><div className="truncate font-semibold">{dn(d.pledges?.donor_id)}</div>
              <div className="text-xs text-muted">{d.doc_no} · {d.received_on} · {modes.name(d.mode_id)}{d.txn_ref ? ` · ${d.txn_ref}` : ''}</div></div>
            <div className="text-right"><div className="font-bold tabular-nums">{m.full(d.amount)}</div>
              <div className="mt-1 flex items-center justify-end gap-2">{proofOf('donation_payment_id', d.id) && <button className="text-xs underline" onClick={() => openProof(proofOf('donation_payment_id', d.id)!.storage_path)}>Proof</button>}<StatusPill status={d.status} label={label(d.status)} />
                {d.status === 'verified' && s.can('donation.void') && <button className="text-xs text-bad underline" onClick={() => setDlg({ kind: 'void-donation', id: d.id })}>Void</button>}</div></div>
          </div>))}</Card>)}

      {tab === 'promises' && (!pledges.data ? <Skeleton className="h-40" /> : pRows.length === 0 ? <Empty title="No promises yet" hint="Set what a donor has promised, then record each payment against it." /> :
        <Card className="divide-y divide-line !p-0">{pRows.map((p) => (
          <button key={p.pledge_id} onClick={() => s.can('donor.write') && setDlg({ kind: 'pledge', donorId: p.donor_id })} className="flex w-full items-center justify-between gap-3 p-4 text-left">
            <div className="min-w-0"><div className="truncate font-semibold">{dn(p.donor_id)}</div>
              <div className="text-xs text-muted">Promised {m.full(p.committed_amount)} · received {m.full(p.received)}{Number(p.via_donor_payment) > 0 ? ` (incl. ${m.full(p.via_donor_payment)} paid to vendors)` : ''}</div></div>
            <div className="text-right"><div className={Number(p.balance_due) < 0 ? 'font-bold text-warn tabular-nums' : 'font-bold tabular-nums'}>{Number(p.balance_due) < 0 ? `+${m.full(-Number(p.balance_due))}` : m.full(p.balance_due)}</div>
              <StatusPill status={p.status} label={label(p.status)} /></div></button>))}</Card>)}

      {tab === 'sponsors' && (!sps.data ? <Skeleton className="h-40" /> : sRows.length === 0 ? <Empty title="No sponsorships yet" /> : <div className="grid gap-3">{sRows.map((p) => (
        <Card key={p.sponsorship_id}>
          <div className="flex items-start justify-between gap-3"><div><div className="font-semibold">{sponsors.name(p.sponsor_id)}</div>
            <div className="text-xs text-muted">{p.event_id ? events.name(p.event_id) : 'General'} · promised {m.full(p.committed_amount)}</div></div><StatusPill status={p.status} label={label(p.status)} /></div>
          <div className="mt-3 grid grid-cols-3 gap-2"><Stat label="Paid to us" value={m.full(p.paid_to_us)} tone="good" /><Stat label="Paid to vendors" value={m.full(p.paid_to_vendors)} /><Stat label="Outstanding" value={m.full(p.outstanding)} tone="warn" /></div>
          {s.can('sponsorship.record') && <Link href={`/receipts/sponsor-payment/?sponsorship=${p.sponsorship_id}`} className="mt-3 inline-block text-sm font-semibold text-primary">Record a payment →</Link>}
          <div className="mt-2 divide-y divide-line text-sm">{(spp.data ?? []).filter((x) => x.sponsorship_id === p.sponsorship_id).map((x) => (
            <div key={x.id} className="flex items-center justify-between py-2"><span>{x.doc_no} · {x.received_on} · {modes.name(x.mode_id)}</span>
              <span className="flex items-center gap-2"><b className="tabular-nums">{m.full(x.amount)}</b>{proofOf('sponsorship_payment_id', x.id) && <button className="text-xs underline" onClick={() => openProof(proofOf('sponsorship_payment_id', x.id)!.storage_path)}>Proof</button>}<StatusPill status={x.status} label={label(x.status)} />
                {x.status === 'verified' && s.can('sponsorship.void') && <button className="text-xs text-bad underline" onClick={() => setDlg({ kind: 'void-sp', id: x.id })}>Void</button>}</span></div>))}</div>
        </Card>))}</div>)}

      {dlg?.kind === 'void-donation' && <ReasonDialog title="Void this donation" confirm="Void donation" onClose={() => setDlg(null)} onSubmit={(reason) => voidD.mutateAsync({ id: dlg.id, reason })} />}
      {dlg?.kind === 'void-sp' && <ReasonDialog title="Void this payment" confirm="Void payment" onClose={() => setDlg(null)} onSubmit={(reason) => voidS.mutateAsync({ id: dlg.id, reason })} />}
      {dlg?.kind === 'pledge' && <PledgeDialog donorId={dlg.donorId} onClose={() => setDlg(null)} />}
      {dlg?.kind === 'sponsorship' && <SponsorshipDialog onClose={() => setDlg(null)} />}
      {manage && <EntityManager kind="sponsor" onClose={() => setManage(false)} />}
    </>
  );
}

function PledgeDialog({ donorId, onClose }: { donorId?: string; onClose: () => void }) {
  const s = useSession(); const cats = useLookup('donorCategories');
  const [donor, setDonor] = useState(donorId ?? ''); const [amount, setAmount] = useState(''); const [cat, setCat] = useState('');
  const act = useAction(() => data.setPledge(s.year!.id, donor, parseAmount(amount)!, cat || null), 'Promise saved');
  return (
    <Modal title="Donor's promise" onClose={onClose}>
      <div className="grid gap-3"><DonorPicker value={donor} onChange={setDonor} />
        <Field label="Promised for the year" hint="Replaces the earlier promise; payments are not affected"><MoneyInput value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Category"><Select value={cat} onChange={(e) => setCat(e.target.value)} placeholder="Keep current" options={cats.rows.filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.name }))} /></Field></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button>
        <Button disabled={!donor || parseAmount(amount) === null || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Save</Button></div>
    </Modal>
  );
}
function SponsorshipDialog({ onClose }: { onClose: () => void }) {
  const s = useSession(); const pk = useLookup('packages'); const ev = useLookup('events'); const today = useToday(); void today;
  const [sp, setSp] = useState(''); const [amount, setAmount] = useState(''); const [pack, setPack] = useState(''); const [event, setEvent] = useState(''); const [benefits, setBenefits] = useState('');
  const act = useAction(() => data.createSponsorship({ yearId: s.year!.id, sponsorId: sp, committed: parseAmount(amount)!, packageId: pack || null, eventId: event || null, benefits }), 'Sponsorship created');
  return (
    <Modal title="New sponsorship" onClose={onClose}>
      <div className="grid gap-3"><SponsorPicker value={sp} onChange={setSp} />
        <Field label="Package"><Select value={pack} onChange={(e) => { setPack(e.target.value); const p = pk.byId.get(e.target.value); if (p?.default_amount && !amount) setAmount(String(p.default_amount)); }} placeholder="None" options={pk.rows.filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.name }))} /></Field>
        <Field label="Amount promised"><MoneyInput value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Event"><Select value={event} onChange={(e) => setEvent(e.target.value)} placeholder="General" options={ev.rows.filter((e2) => e2.year_id === s.year!.id).map((e2) => ({ value: e2.id, label: e2.name }))} /></Field>
        <Field label="Benefits"><TextArea value={benefits} onChange={(e) => setBenefits(e.target.value)} /></Field></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button>
        <Button disabled={!sp || parseAmount(amount) === null || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Create</Button></div>
    </Modal>
  );
}
