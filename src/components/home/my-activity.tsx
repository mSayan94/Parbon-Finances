'use client';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { t } from '@/lib/i18n';

/** The volunteer's own numbers for the year: what they entered, what was validated, what is still waiting. */
export function MyActivityCard() {
  const s = useSession(); const m = s.money; const me = s.session?.user.id;
  const q = useQuery({ queryKey: ['activity', s.org?.id, s.year?.id], queryFn: () => data.volunteerActivity(s.year!.id), enabled: !!s.org && !!s.year });
  const r = (q.data ?? []).find((x) => x.user_id === me);
  if (!r) return null;
  const stat = (label: string, v: string | number) => <div><span className="block text-[11px] text-muted">{label}</span><span className="num text-lg">{v}</span></div>;
  return (
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {stat(t.activity.donations, `${r.donations} • ${m.full(r.donations_amount)}`)}{stat(t.activity.validated, r.validated)}
      {stat(t.activity.pending, r.pending)}{stat(t.activity.expenses, `${r.expenses} • ${m.full(r.expenses_amount)}`)}
    </div>
  );
}
