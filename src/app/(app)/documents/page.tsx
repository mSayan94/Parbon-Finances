'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { FileText, Image as ImageIcon } from 'lucide-react';
import { data } from '@/lib/data';
import type { DocRow } from '@/lib/data/expenses';
import { useSession } from '@/lib/session';
import { useLookup } from '@/lib/queries';
import { Card, Empty, ErrorBox, PageTitle, Pill, SearchBox, Skeleton, Tabs } from '@/components/ui';
import { useOpenProof } from '@/components/open-proof';

type Kind = 'all' | 'bills' | 'donations' | 'sponsors' | 'payments';
const kindOf = (d: DocRow): Exclude<Kind, 'all'> => (d.donation_payment_id ? 'donations' : d.sponsorship_payment_id ? 'sponsors' : d.expense_payment_id ? 'payments' : 'bills');
const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** What a document belongs to, and where to go to see it. */
function target(d: DocRow): { label: string; href: string } {
  if (d.expenses) return { label: `${d.expenses.doc_no} · ${d.expenses.description}`, href: `/expenses/view/?id=${d.expense_id}` };
  if (d.expense_payments?.expenses) return { label: `${d.expense_payments.expenses.doc_no} payment · ${d.expense_payments.expenses.description}`, href: `/expenses/view/?id=${d.expense_payments.expenses.id}` };
  if (d.donation_payments) return { label: `Donation ${d.donation_payments.doc_no}`, href: '/receipts/' };
  if (d.sponsorship_payments) return { label: `Sponsor payment ${d.sponsorship_payments.doc_no}`, href: '/receipts/?tab=sponsors' };
  return { label: '', href: '/documents/' };
}

export default function Documents() {
  const s = useSession(); const kinds = useLookup('proofKinds'); const members = useLookup('members'); const open = useOpenProof();
  const [kind, setKind] = useState<Kind>('all'); const [q, setQ] = useState('');
  const docs = useQuery({ queryKey: ['documents', s.org?.id], queryFn: data.documents });
  const needle = q.trim().toLowerCase();
  const rows = useMemo(() => (docs.data ?? []).filter((d) => (kind === 'all' || kindOf(d) === kind) && (!needle || `${d.file_name} ${target(d).label} ${kinds.name(d.kind_id)}`.toLowerCase().includes(needle))), [docs.data, kind, needle, kinds]);
  const count = (k: Kind) => (docs.data ?? []).filter((d) => k === 'all' || kindOf(d) === k).length;
  return (
    <>
      <PageTitle title="Documents" sub="Every bill and proof, with the record it belongs to. Files are private and open through a short-lived link." />
      <Tabs value={kind} onChange={setKind} items={[{ id: 'all', label: `All (${count('all')})` }, { id: 'bills', label: `Bills (${count('bills')})` }, { id: 'payments', label: `Payment proofs (${count('payments')})` },
        { id: 'donations', label: `Donations (${count('donations')})` }, { id: 'sponsors', label: `Sponsors (${count('sponsors')})` }]} />
      <div className="mb-3"><SearchBox value={q} onChange={setQ} placeholder="Search by file, record or type" /></div>
      {docs.error ? <ErrorBox error={docs.error} /> : !docs.data ? <Skeleton className="h-48" /> : rows.length === 0 ? <Empty title="No documents here" /> : (
        <Card className="divide-y divide-line !p-0">{rows.map((d) => { const t = target(d); return (
          <div key={d.id} className="flex items-center gap-3 p-4">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-alt text-primary">{d.mime.startsWith('image/') ? <ImageIcon size={18} /> : <FileText size={18} />}</div>
            <div className="min-w-0 flex-1"><div className="truncate font-medium">{d.file_name}</div>
              <div className="truncate text-xs text-muted">{t.label && <Link href={t.href} className="underline">{t.label}</Link>} · {d.uploaded_at.slice(0, 10)}{members.name(d.uploaded_by) ? ` · ${members.name(d.uploaded_by)}` : ''} · {size(d.size_bytes)}</div></div>
            <Pill>{kinds.name(d.kind_id)}</Pill>
            <button className="text-sm font-semibold text-primary" onClick={() => open(d.storage_path)}>Open</button>
          </div>); })}</Card>)}
    </>
  );
}
