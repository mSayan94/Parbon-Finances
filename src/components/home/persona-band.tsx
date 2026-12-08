'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { t } from '@/lib/i18n';
import { Icon } from '@/components/m3';

/** The top of Home for each persona: what is waiting for this person, or a plain note that the view is read only. */
export function PersonaBand() {
  const s = useSession();
  const p = useQuery({ queryKey: ['persona', s.org?.id], queryFn: data.myPersona, enabled: !!s.org });
  const a = useQuery({ queryKey: ['actions', s.org?.id, s.year?.id], queryFn: () => data.actionItems(s.year?.id ?? null), enabled: !!s.org, staleTime: 30_000 });
  // While previewing another user, the database still answers for the signed-in person, so work the persona out from the previewed permissions.
  const previewed = s.viewAs ? (s.can('expense.approve') ? 'admin_treasurer' : s.canAny('expense.submit', 'expense.d2v_submit', 'donation.record', 'sponsorship.record') ? 'volunteer' : 'member_auditor') : null;
  const persona = previewed ?? p.data?.persona; const n = s.viewAs ? 0 : (a.data?.length ?? 0);
  if (!persona) return null;
  const readOnly = persona === 'member_auditor';
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-line bg-pcont p-4 text-onpcont" aria-label={t.band.title}>
      <div className="flex items-center gap-3"><Icon name={readOnly ? 'visibility' : 'verified_user'} filled />
        <div><div className="text-sm font-semibold">{(t.band as Record<string, string>)[persona] ?? t.band.title}{!s.viewAs && p.data?.designation ? ` • ${p.data.designation}` : ''}</div>
          <div className="text-xs">{readOnly ? t.band.readOnly : persona === 'volunteer' ? t.band.myEntries : `${n} ${t.band.waiting}`}</div></div></div>
      {!readOnly && <Link href="/actions/" className="m3-state inline-flex h-10 items-center rounded-ctl bg-primary px-4 text-xs font-medium text-onprimary">{t.band.open}{n > 0 ? ` (${n})` : ''}</Link>}
    </section>
  );
}
