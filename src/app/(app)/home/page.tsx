'use client';
import { useRef, useState } from 'react';
import Link from 'next/link';
import { t } from '@/lib/i18n';
import { MyActivityCard } from '@/components/home/my-activity';
import clsx from 'clsx';
import { useQueryClient } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { usePersona } from '@/lib/persona';
import { shareNodeAsImage } from '@/lib/share';
import { useToday } from '@/lib/queries';
import { useFinance } from '@/components/finance';
import { useShell } from '@/components/shell';
import { Icon, Linear } from '@/components/m3';
import { useToast } from '@/components/form';
import { StatusPill } from '@/components/ui';
import { ActivityList, AlertList, AttentionList, HealthBox, KpiCard } from '@/components/home/sections';
import { useStatusLabel } from '@/lib/queries';
import { PersonaBand } from '@/components/home/persona-band';

const Panel = ({ title, sub, right, children, flush, className }: { title: string; sub?: string; right?: React.ReactNode; children: React.ReactNode; flush?: boolean; className?: string }) => (
  <section className={`min-w-0 overflow-hidden rounded-[28px] border border-line bg-surface shadow-[var(--shadow)] ${className ?? ''}`}>
    <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4"><div><h2 className="text-base font-medium">{title}</h2>{sub && <p className="text-xs text-muted">{sub}</p>}</div>{right}</div>
    <div className={flush ? '' : 'p-4'}>{children}</div>
  </section>
);

export default function Home() {
  const f = useFinance(); const s = f.s; const m = s.money; const persona = usePersona(); const shell = useShell(); const toast = useToast(); const qc = useQueryClient(); const label = useStatusLabel();
  const [busy, setBusy] = useState<string | null>(null); const capture = useRef<HTMLDivElement>(null); const [sharing, setSharing] = useState(false); const today = useToday();
  if (!s.can('totals.read')) return <div className="rounded-[28px] border border-line bg-surface p-6"><h2 className="text-lg font-medium">{s.orgName}</h2><p className="text-sm text-muted">Your entries for this year.</p><MyActivityCard /><div className="mt-4 flex flex-wrap gap-2"><Link href="/activity/" className="m3-state rounded-ctl bg-primary px-4 py-2 text-sm font-medium text-onprimary">{t.nav.activity}</Link>{s.canAny('expense.submit', 'expense.d2v_submit') && <Link href="/expenses/?tab=reimbursements" className="m3-state rounded-ctl border border-line px-4 py-2 text-sm font-medium">{t.nav.claims}</Link>}</div></div>;
  if (!f.totals.data) return <div className="grid gap-4"><div className="sk h-40" /><div className="sk h-32" /><div className="sk h-48" /></div>;

  const uid = s.session!.user.id; const fund = f.f;
  const evs = f.events.data ?? []; const alloc = evs.reduce((a, e) => a + Number(e.allocated), 0); const used = evs.reduce((a, e) => a + Number(e.spent) + Number(e.committed), 0);
  const cap = alloc > 0 ? alloc : Number(fund?.budget_total ?? 0); const usedAll = alloc > 0 ? used : Number(fund?.spent ?? 0) + Number(fund?.committed ?? 0);
  const left = Math.max(0, cap - usedAll); const usedPct = cap > 0 ? Math.round((usedAll / cap) * 100) : 0;
  const prev = f.prev; const delta = f.cur && prev && Number(prev.income) > 0 ? Math.round(((f.collected - Number(prev.income)) / Number(prev.income)) * 100) : null;
  const unpPct = f.plannedSum + f.unplannedSum > 0 ? Math.round((f.unplannedSum / (f.plannedSum + f.unplannedSum)) * 100) : null;
  const mine = (f.raw.advances.data ?? []).filter((a) => a.holder_id === uid);
  const adv = mine.reduce((a, r) => ({ given: a.given + Number(r.issued), spent: a.spent + Number(r.spent) + Number(r.returned), left: a.left + Number(r.remaining) }), { given: 0, spent: 0, left: 0 });
  const myBills = (f.raw.exps.data ?? []).filter((e) => e.requested_by === uid).slice(0, 5);
  const waiting = (f.raw.exps.data ?? []).filter((e) => e.status === 'submitted' && e.requested_by !== uid && s.pending.some((p) => p.subject_id === e.id)).slice(0, 3);
  const hasAtt = persona === 'manager' && (f.attention.length > 0 || waiting.length > 0); const sideBySide = (persona === 'manager' && f.alerts.length > 0) || (persona === 'contributor' && myBills.length > 0);
  const approve = async (id: string) => { setBusy(id); try { await data.approve(id); toast('Approved'); void qc.invalidateQueries(); } catch (e) { toast(e instanceof Error ? e.message : 'Failed', 'bad'); } setBusy(null); };

  const share = async () => {
    if (!capture.current) return; setSharing(true);
    try { const r = await shareNodeAsImage(capture.current, `${s.orgName || 'dashboard'}-${s.year?.label ?? ''}-${today}.png`.replace(/\s+/g, '-'), `${s.orgName} · ${s.year?.label}`); if (r === 'downloaded') toast('Picture saved to your downloads'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not share', 'bad'); }
    setSharing(false);
  };
  return (
    <div ref={capture} className="stagger grid min-w-0 gap-6 bg-bg xl:grid-cols-12 [&>*]:min-w-0 xl:[&>*]:col-span-12">
      <div data-no-capture className="-mb-2 flex justify-end"><button type="button" onClick={share} disabled={sharing} className="m3-state flex h-10 items-center gap-1.5 rounded-ctl bg-oat px-4 text-xs font-semibold"><Icon name="upload_file" size={16} />{sharing ? '…' : 'Share'}</button></div>
      <PersonaBand />
      {persona === 'viewer' && <div className="flex items-center gap-3 rounded-[20px] border border-line bg-pcont p-4 text-onpcont"><Icon name="verified_user" filled /><div className="text-sm"><div className="font-semibold">Verified transparency summary</div><div className="text-xs opacity-80">You can see how the community's money is held and used. Nothing here can be changed.</div></div></div>}

      {persona === 'contributor' && mine.length > 0 && (
        <section className="grid gap-4 rounded-[28px] border border-primary/20 bg-pcont/60 p-5">
          <div className="flex items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary text-onprimary"><Icon name="account_balance_wallet" filled /></span>
            <div><h2 className="text-base font-semibold text-onpcont">Cash advance from the treasurer</h2><p className="mt-0.5 text-xs leading-relaxed text-onpcont/80">Money handed to you upfront, so you never pay from your own pocket.</p></div></div>
            <span className="shrink-0 rounded-ctl-sm bg-surface px-2.5 py-1 text-[11px] font-semibold tabular-nums text-onpcont">{adv.given > 0 ? Math.round((adv.spent / adv.given) * 100) : 0}% settled</span></div>
          <div className="grid grid-cols-3 gap-2.5 text-center">
            {[['Given upfront', adv.given, 'bg-surface'], ['Bills and returns', adv.spent, 'bg-surface'], ['Cash left with you', adv.left, 'bg-scont']].map(([l, v, bg]) => (
              <div key={l as string} className={clsx('rounded-2xl border border-line p-3', bg as string)}><span className="block text-[11px] text-muted">{l as string}</span><span className="num mt-0.5 block text-base">{m.whole(v as number)}</span></div>))}
          </div>
          <Linear pct={adv.given > 0 ? (adv.spent / adv.given) * 100 : 0} label="Advance settled" />
          {s.can('expense.submit') && <button type="button" onClick={() => shell.openLog('expense')} className="m3-state flex h-10 items-center justify-center gap-1.5 rounded-ctl bg-primary text-xs font-medium text-onprimary"><Icon name="receipt_long" size={18} />Submit a bill</button>}
        </section>)}

      {persona === 'manager' && (f.attention.length > 0 || waiting.length > 0) && (
        <Panel className="xl:col-span-4!" title="Needs your attention" sub="Decisions and follow-ups waiting for you">
          {waiting.length > 0 && <div className="mb-3 grid gap-2.5">{waiting.map((e) => (
            <div key={e.id} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-alt p-3">
              <Link href={`/expenses/view/?id=${e.id}`} className="min-w-0"><div className="truncate text-sm font-semibold">{e.description}</div><div className="text-xs text-muted">{e.doc_no} · {e.bill_date}</div></Link>
              <div className="flex shrink-0 items-center gap-2"><span className="num text-sm">{m.full(e.bill_amount)}</span>
                <button type="button" disabled={busy === e.id} onClick={() => approve(e.id)} className="m3-state inline-flex h-10 items-center rounded-ctl bg-primary px-4 text-xs font-medium text-onprimary">{busy === e.id ? '…' : 'Approve'}</button></div></div>))}</div>}
          <AttentionList items={f.attention.filter((a) => a.id !== 'appr' || waiting.length === 0)} fmt={m.full} />
        </Panel>)}

      <div className={`grid gap-4 md:grid-cols-3 ${hasAtt ? "xl:col-span-8!" : ""}`} aria-label="Key figures">
        <KpiCard icon="volunteer_activism" tone="pcont" label="Income received" value={m.whole(f.collected)} chip={delta === null ? undefined : `${delta > 0 ? '+' : ''}${delta}% vs ${prev?.year_label}`} foot="Donations and sponsorships received" href="/ledger/" />
        <KpiCard icon="receipt_long" tone="tcont" label="Total spent" value={m.whole(f.spent)} chip={unpPct === null ? undefined : `${unpPct}% unplanned`} chipTone="bad" foot={`Planned ${m.whole(f.plannedSum)} • Unplanned ${m.whole(f.unplannedSum)}`} href="/ledger/" />
        <KpiCard icon="pie_chart" tone="scont" label="Event budget left" value={m.whole(left)} chip={cap > 0 ? `${usedPct}% used` : undefined} chipTone="primary" bar={cap > 0 ? { pct: usedPct, label: 'Event budget used' } : undefined} foot={cap > 0 ? `Of ${m.whole(cap)} planned` : 'No budget set yet'} href="/events/" />
      </div>

      <section className="grid gap-3 rounded-[28px] border border-line bg-alt p-4 sm:p-5">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Fund health in four lines</h2>
          <button type="button" onClick={shell.openGuide} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"><Icon name="info" size={16} />What do these mean?</button></div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <HealthBox label="Actual money held" value={m.whole(f.cash)} note="Bank and cash in hand" tone="" />
          <HealthBox label="Net surplus" value={`${f.net < 0 ? '−' : '+'}${m.whole(Math.abs(f.net))}`} note="Received minus spent" tone={f.net < 0 ? 'text-bad' : 'text-primary'} />
          <HealthBox label="Expected promises" value={m.whole(f.pledgeDue + f.sponsorDue)} note="Promised, not yet received" tone="text-warn" />
          <HealthBox label="Unpaid bills" value={m.whole(f.due)} note="Vendor dues to clear" tone="text-bad" />
        </div>
      </section>

      {persona === 'manager' && f.alerts.length > 0 && <Panel className="xl:col-span-6!" title={`Alerts (${f.alerts.length})`} sub="Based on your own budgets and records"><AlertList items={f.alerts} /></Panel>}

      {persona === 'contributor' && myBills.length > 0 && (
        <Panel className="xl:col-span-6!" title="My submitted bills" flush>
          <ul className="divide-y divide-line/70">{myBills.map((e) => (
            <li key={e.id}><Link href={`/expenses/view/?id=${e.id}`} className="m3-state flex items-center justify-between gap-3 px-5 py-3"><div className="min-w-0"><div className="truncate text-sm font-medium">{e.description}</div><div className="text-xs text-muted">{e.doc_no} · {e.bill_date}</div></div>
              <div className="flex shrink-0 flex-col items-end gap-1"><span className="num text-sm">{m.full(e.bill_amount)}</span><StatusPill status={e.status} label={label(e.status)} /></div></Link></li>))}</ul>
        </Panel>)}

      <Panel className={sideBySide ? "xl:col-span-6!" : ""} title="Recent financial activity" sub="Latest money in and out" flush right={<Link href="/ledger/" className="m3-state inline-flex h-10 items-center rounded-ctl bg-pcont px-4 text-xs font-medium text-onpcont">See full ledger</Link>}>
        <ActivityList rows={f.feed.slice(0, 6)} fmt={m.full} />
      </Panel>
    </div>
  );
}
