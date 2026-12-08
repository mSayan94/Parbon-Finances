'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { t } from '@/lib/i18n';
import { Card, Empty, ErrorBox, PageTitle, Pill, Skeleton } from '@/components/ui';

/** Where an item opens. Expenses have a detail page; everything else is worked from its own list. */
const target = (kind: string, id: string) => (kind === 'expense' || kind === 'd2v' || kind === 'returned' || kind === 'reimbursement' ? `/expenses/view/?id=${id}` : kind === 'donation' || kind === 'handover' ? '/receipts/' : '/expenses/');

export default function ActionCentre() {
  const s = useSession(); const m = s.money;
  const q = useQuery({ queryKey: ['actions', s.org?.id, s.year?.id], queryFn: () => data.actionItems(s.year?.id ?? null), enabled: !!s.org, refetchInterval: 60_000 });
  return (
    <>
      <PageTitle title={t.actions.title} sub={t.actions.sub} />
      {q.isLoading ? <Skeleton className="h-24" /> : q.error ? <ErrorBox error={q.error} /> : (q.data ?? []).length === 0 ? <Empty title={t.actions.empty} hint={t.actions.emptyHint} /> : (
        <ul className="grid gap-3">{q.data!.map((a) => (
          <li key={`${a.kind}:${a.subject_id}`}><Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2"><Pill tone={a.priority === 1 ? 'warn' : 'neutral'}>{t.actions.kinds[a.kind] ?? a.kind}</Pill>
                  {a.flag === 'over_budget' && <Pill tone="bad">{t.actions.overBudget}</Pill>}{a.flag === 'unplanned' && <Pill tone="warn">{t.actions.unplanned}</Pill>}</div>
                <p className="mt-1 truncate text-base font-semibold">{a.title}</p>
                <p className="text-xs text-muted">{[a.doc_no, a.since?.slice(0, 10)].filter(Boolean).join(' • ')}</p>
              </div>
              <div className="text-right">{a.amount !== null && <span className="num block text-xl">{m.full(a.amount)}</span>}
                <Link href={target(a.kind, a.subject_id)} className="text-xs font-semibold text-primary">{t.actions.open}</Link></div>
            </div>
          </Card></li>))}</ul>)}
    </>
  );
}
