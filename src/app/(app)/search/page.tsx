'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { t } from '@/lib/i18n';
import { Card, Empty, ErrorBox, PageTitle } from '@/components/ui';
import { TextInput } from '@/components/form';

const href = (kind: string, id: string) => (kind === 'expense' ? `/expenses/view/?id=${id}` : kind === 'donor' ? '/receipts/' : kind === 'donation' ? '/receipts/' : '/home/');

export default function Search() {
  const router = useRouter(); const s = useSession(); const [text, setText] = useState(''); const [term, setTerm] = useState('');
  useEffect(() => { const h = setTimeout(() => setTerm(text.trim()), 300); return () => clearTimeout(h); }, [text]);
  const q = useQuery({ queryKey: ['search', s.org?.id, s.year?.id, term], queryFn: () => data.search(term, s.year?.id ?? null), enabled: !!s.org && term.length >= 2 });
  return (
    <>
      <PageTitle title={t.search.title} right={<button type="button" onClick={() => (window.history.length > 1 ? router.back() : router.push('/home/'))} aria-label={t.search.close} title={t.search.close} className="m3-state grid h-10 w-10 place-items-center rounded-ctl bg-alt text-muted"><X size={20} /></button>} />
      <TextInput autoFocus type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t.search.placeholder} aria-label={t.search.title} />
      <div className="mt-3 grid gap-2">
        {term.length < 2 ? <p className="text-xs text-muted">{t.search.hint}</p> : q.error ? <ErrorBox error={q.error} /> : q.data && q.data.length === 0 ? <Empty title={t.search.none} /> :
          (q.data ?? []).map((h) => (
            <Card key={`${h.kind}:${h.id}`}><Link href={href(h.kind, h.id)} className="flex items-center justify-between gap-3">
              <span className="min-w-0"><span className="block text-[11px] font-semibold uppercase text-muted">{t.search.kinds[h.kind] ?? h.kind}</span>
                <span className="block truncate text-sm font-semibold">{h.label}</span>{h.detail && <span className="block truncate text-xs text-muted">{h.detail}</span>}</span>
              {h.amount !== null && <span className="num text-base">{s.money.full(h.amount)}</span>}</Link></Card>))}
      </div>
    </>
  );
}
