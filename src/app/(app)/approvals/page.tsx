'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { useLookup } from '@/lib/queries';
import { Card, Empty, PageTitle, Skeleton } from '@/components/ui';
import { Button, ReasonDialog, useAction } from '@/components/form';

export default function Approvals() {
  const s = useSession(); const m = s.money; const vendors = useLookup('vendors'); const members = useLookup('members'); const cats = useLookup('expenseCategories');
  const ids = s.pending.filter((p) => p.kind === 'expense').map((p) => p.subject_id);
  const list = useQuery({ queryKey: ['expenses', s.org?.id, s.year?.id], queryFn: () => data.expenses(s.year!.id) });
  const [rej, setRej] = useState<string | null>(null);
  const approve = useAction((id: string) => data.approve(id), 'Approved');
  const reject = useAction(({ id, reason }: { id: string; reason: string }) => data.reject(id, reason), 'Rejected');
  // Never offer someone their own expense (the database refuses it too); the pending list is not trusted on its own.
  const rows = (list.data ?? []).filter((e) => ids.includes(e.id) && e.status === 'submitted' && e.requested_by !== s.session?.user.id);
  return (
    <>
      <PageTitle title="Approvals" sub="Expenses waiting for your decision. You cannot approve your own." />
      {!list.data ? <Skeleton className="h-40" /> : rows.length === 0 ? <Empty title="Nothing waiting" hint="You are all caught up." /> : (
        <div className="grid gap-3 md:grid-cols-2">{rows.map((e) => (
          <Card key={e.id}>
            <Link href={`/expenses/view/?id=${e.id}`} className="block">
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="truncate font-semibold">{e.description}</div>
                <div className="text-xs text-muted">{e.doc_no} · {vendors.name(e.vendor_id)} · {cats.name(e.category_id)}</div><div className="text-xs text-muted">by {members.name(e.requested_by)}</div></div>
                <div className="text-lg font-bold tabular-nums">{m.full(e.bill_amount)}</div></div></Link>
            <div className="mt-3 flex gap-2"><Button disabled={approve.isPending} onClick={() => approve.mutate(e.id)}>Approve</Button><Button tone="danger" onClick={() => setRej(e.id)}>Reject</Button>
              <Link href={`/expenses/view/?id=${e.id}`} className="ml-auto self-center text-sm font-semibold text-primary">Open</Link></div>
          </Card>))}</div>)}
      {rej && <ReasonDialog title="Reject this expense" confirm="Reject" onClose={() => setRej(null)} onSubmit={(reason) => reject.mutateAsync({ id: rej, reason })} />}
    </>
  );
}
