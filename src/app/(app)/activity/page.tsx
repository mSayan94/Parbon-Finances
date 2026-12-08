'use client';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { useLookup } from '@/lib/queries';
import { t } from '@/lib/i18n';
import { Card, CardTitle, Empty, ErrorBox, PageTitle, Skeleton } from '@/components/ui';

/** A volunteer sees only their own row; people who can read reports see everyone (the database decides which). */
export default function Activity() {
  const s = useSession(); const m = s.money; const members = useLookup('members'); const me = s.session?.user.id;
  const q = useQuery({ queryKey: ['activity', s.org?.id, s.year?.id], queryFn: () => data.volunteerActivity(s.year!.id), enabled: !!s.org && !!s.year });
  const rows = q.data ?? [];
  const stat = (label: string, v: string | number) => <div><span className="block text-[11px] text-muted">{label}</span><span className="num text-lg">{v}</span></div>;
  return (
    <>
      <PageTitle title={t.activity.title} sub={t.activity.sub} />
      {q.isLoading ? <Skeleton className="h-24" /> : q.error ? <ErrorBox error={q.error} /> : rows.length === 0 ? <Empty title={t.activity.none} /> : (
        <div className="grid gap-3 lg:grid-cols-2">{rows.map((r) => (
          <Card key={r.user_id}>
            <CardTitle>{r.user_id === me ? t.activity.title : members.name(r.user_id) || t.activity.volunteers}</CardTitle>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {stat(t.activity.donations, `${r.donations} • ${m.full(r.donations_amount)}`)}{stat(t.activity.validated, r.validated)}
              {stat(t.activity.pending, r.pending)}{stat(t.activity.expenses, `${r.expenses} • ${m.full(r.expenses_amount)}`)}
            </div>
          </Card>))}</div>)}
    </>
  );
}
