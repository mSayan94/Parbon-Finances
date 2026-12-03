'use client';
import { useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useFinance } from '@/components/finance';
import { useLookup } from '@/lib/queries';
import { Icon } from '@/components/m3';
import { ReasonDialog, useAction } from '@/components/form';

export default function Approvals() {
  const f = useFinance(); const s = f.s; const m = s.money; const vendors = useLookup('vendors'); const members = useLookup('members'); const cats = useLookup('expenseCategories'); const events = useLookup('events');
  const people = useQuery({ queryKey: ['view-as', s.org?.id], queryFn: data.viewAsCandidates, staleTime: 60_000 });
  const [rej, setRej] = useState<string | null>(null);
  const approve = useAction((id: string) => data.approve(id), 'Approved and posted');
  const reject = useAction(({ id, reason }: { id: string; reason: string }) => data.reject(id, reason), 'Rejected');
  if (!s.can('expense.approve')) return <div className="rounded-[28px] border border-line bg-surface p-6"><h2 className="text-lg font-medium">Approvals and people</h2><p className="text-sm text-muted">This page is for the people who approve spending.</p></div>;
  const me = s.session?.user.id; const ids = s.pending.filter((p) => p.kind === 'expense').map((p) => p.subject_id);
  const cls = new Map((f.raw.cls.data ?? []).map((c) => [c.expense_id, c]));
  // Never offer someone their own bill: the database refuses it too, and the pending list is not trusted on its own.
  const queue = (f.raw.exps.data ?? []).filter((e) => ids.includes(e.id) && e.status === 'submitted' && e.requested_by !== me);
  const threshold = typeof s.settings['approval.threshold'] === 'number' ? (s.settings['approval.threshold'] as number) : null; const need = typeof s.settings['approval.required_count'] === 'number' ? (s.settings['approval.required_count'] as number) : 1;
  const level = (perms: string[]) => (perms.includes('expense.approve') ? 'Can approve spending' : perms.some((p) => ['expense.submit', 'donation.record', 'sponsorship.record'].includes(p)) ? 'Can record entries' : 'View only');
  return (
    <div className="stagger grid min-w-0 gap-6 [&>*]:min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-medium">Approval queue</h2><p className="text-xs text-muted">Bills waiting for a decision. You cannot approve your own.</p></div>
        <span className="rounded-ctl-sm bg-pcont px-3 py-1 text-xs font-semibold text-onpcont tabular-nums">{queue.length} pending</span></div>

      {queue.length === 0 ? <div className="rounded-[28px] border border-line bg-surface p-10 text-center shadow-[var(--shadow)]"><span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-goodbg text-good"><Icon name="check_circle" filled /></span><h3 className="mt-2 text-base font-medium">All caught up</h3><p className="text-xs text-muted">Nothing is waiting for approval.</p></div> : (
        <div className="grid gap-3.5 xl:grid-cols-2">{queue.map((e) => { const c = cls.get(e.id); const unplanned = c?.is_planned === false; return (
          <article key={e.id} className="grid gap-4 rounded-[28px] border border-line bg-surface p-5 shadow-[var(--shadow)]">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
              <div className="grid min-w-0 gap-1.5">
                <div className="flex flex-wrap items-center gap-2"><span className={clsx('rounded-ctl-sm px-2.5 py-0.5 text-[10px] font-semibold uppercase', unplanned ? 'bg-tcont text-ontcont' : 'bg-scont text-onscont')}>{unplanned ? 'Unplanned' : 'Planned'}</span>
                  <span className="text-xs text-muted">{[events.name(c?.event_id), cats.name(e.category_id)].filter(Boolean).join(' • ')}</span></div>
                <Link href={`/expenses/view/?id=${e.id}`} className="text-base font-semibold hover:underline">{e.description}</Link>
                <p className="text-xs text-muted">Vendor <strong className="text-ink">{vendors.name(e.vendor_id)}</strong>{unplanned && c?.unplanned_reason ? <> • Reason: “{c.unplanned_reason}”</> : null}</p>
                <p className="text-[11px] text-muted">{e.doc_no} • sent by {members.name(e.requested_by)} • {e.bill_date}</p></div>
              <div className="shrink-0 sm:text-right"><span className="block text-[11px] text-muted">Bill amount</span><span className="num text-2xl">{m.full(e.bill_amount)}</span></div>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
              <button type="button" disabled={approve.isPending} onClick={() => approve.mutate(e.id)} className="m3-state flex h-10 items-center gap-1.5 rounded-ctl bg-primary px-5 text-xs font-medium text-onprimary"><Icon name="check" size={18} />Approve</button>
              <button type="button" onClick={() => setRej(e.id)} className="m3-state flex h-10 items-center gap-1.5 rounded-ctl border border-accent px-4 text-xs font-medium text-accent"><Icon name="close" size={18} />Reject</button>
              <Link href={`/expenses/view/?id=${e.id}`} className="ml-auto text-xs font-semibold text-primary">Open the bill</Link></div>
          </article>); })}</div>)}

      {rej && <ReasonDialog title="Reject this expense" confirm="Reject" onClose={() => setRej(null)} onSubmit={(reason) => reject.mutateAsync({ id: rej, reason })} />}
      <section className="grid gap-2 rounded-[28px] border border-line bg-alt p-5"><h3 className="flex items-center gap-2 text-sm font-semibold"><Icon name="policy" size={18} />How approval works here</h3>
        <p className="text-xs leading-relaxed text-muted">{threshold !== null ? <>Bills above <strong className="text-ink">{m.full(threshold)}</strong> need {need} approver{need > 1 ? 's' : ''}; smaller ones are recorded without sign-off. </> : null}An approver can never approve a bill they sent themselves. Each organisation's own approval rules, set in Admin, decide the rest.</p></section>

      <section className="overflow-hidden rounded-[28px] border border-line bg-surface shadow-[var(--shadow)]">
        <div className="border-b border-line px-5 py-4"><h3 className="text-base font-medium">People and roles</h3><p className="text-xs text-muted">Who can do what in {s.orgName}</p></div>
        {!people.data ? <div className="sk m-4 h-24" /> : people.data.length === 0 ? <p className="p-6 text-center text-xs text-muted">The list of people is visible to admins only.</p> : (
          <ul className="divide-y divide-line/70">{people.data.map((p) => (
            <li key={p.userId} className="flex items-center justify-between gap-3 px-5 py-3.5"><div className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-oat text-sm font-semibold">{p.name.charAt(0).toUpperCase()}</span>
              <div className="min-w-0"><div className="truncate text-sm font-medium">{p.name}</div><div className="truncate text-xs text-muted">{level(p.perms)}{p.email ? ` • ${p.email}` : ''}</div></div></div>
              <div className="flex shrink-0 flex-wrap justify-end gap-1">{p.roles.map((r) => <span key={r} className="rounded-ctl-sm bg-pcont px-2.5 py-0.5 text-[10px] font-semibold text-onpcont capitalize">{r}</span>)}{p.status !== 'active' && <span className="rounded-ctl-sm bg-tcont px-2.5 py-0.5 text-[10px] font-semibold text-ontcont">{p.status}</span>}</div></li>))}</ul>)}
      </section>
    </div>
  );
}
