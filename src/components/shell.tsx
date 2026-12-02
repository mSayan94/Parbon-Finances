'use client';
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Ellipsis, Plus, X } from 'lucide-react';
import clsx from 'clsx';
import { useSession } from '@/lib/session';
import { NAV } from './nav';
import { Bell_ } from './bell';
import { t } from '@/lib/i18n';

function useNav() {
  const s = useSession();
  const items = NAV.filter((n) => !n.any || s.canAny(...n.any));
  const approvals = s.pending.filter((p) => p.kind.includes('expense')).length;
  return { items, badge: (n: (typeof NAV)[number]) => (n.badge === 'approvals' ? approvals : 0) };
}
const active = (path: string, href: string) => path === href || path.startsWith(href);

export function Switchers({ compact }: { compact?: boolean }) {
  const s = useSession();
  const sel = 'min-w-0 rounded-xl border border-line bg-surface px-2.5 py-1.5 text-sm font-medium';
  return (
    <div className={clsx('flex items-center gap-2', compact && 'flex-col items-stretch')}>
      {s.orgs.length > 1 && (
        <select aria-label="Organisation" className={sel} value={s.org?.id ?? ''} onChange={(e) => s.switchOrg(e.target.value)}>
          {s.orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      )}
      <select aria-label="Year" className={sel} value={s.year?.id ?? ''} onChange={(e) => s.setYear(e.target.value)}>
        {s.years.map((y) => <option key={y.id} value={y.id}>{y.label}{y.status === 'closed' ? ' (closed)' : ''}</option>)}
      </select>
    </div>
  );
}

function Rail() {
  const path = usePathname(); const { items, badge } = useNav(); const s = useSession();
  return (
    <aside className="glass fixed top-3 bottom-3 left-3 z-30 hidden w-60 flex-col p-3 lg:flex" aria-label="Main">
      <div className="px-2 pt-1 pb-4">
        <div className="text-xl font-extrabold tracking-tight text-primary">নিধি · Nidhi</div>
        <div className="truncate text-xs text-muted">{s.orgName}</div>
      </div>
      <nav className="flex flex-1 flex-col gap-1">
        {items.map((n) => {
          const b = badge(n); const on = active(path, n.href);
          return (
            <Link key={n.href} href={n.href} aria-current={on ? 'page' : undefined}
              className={clsx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition', on ? 'bg-primary text-onprimary shadow-[var(--glow)]' : 'text-muted hover:bg-alt hover:text-ink')}>
              <n.icon size={18} /><span className="flex-1">{n.label}</span>
              {b > 0 && <span className="rounded-full bg-accent px-2 text-xs font-bold text-white">{b}</span>}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-line pt-3">
        <div className="mb-3 flex items-center justify-between"><span className="text-xs text-muted">Notifications</span><Bell_ /></div>
        <Switchers compact />
        <button onClick={s.signOut} className="mt-3 w-full rounded-xl px-3 py-2 text-left text-sm text-muted hover:bg-alt">Sign out</button>
      </div>
    </aside>
  );
}

function Sheet({ onClose, title, children }: { onClose: () => void; title: string; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/40 lg:hidden" onClick={onClose} role="dialog" aria-label={title}>
      <div className="rise glass w-full rounded-b-none p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]" style={{ background: 'var(--surface)' }} onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">{title}</h2><button aria-label="Close" onClick={onClose}><X size={20} /></button></div>
        {children}
      </div>
    </div>
  );
}

function BottomBar() {
  const path = usePathname(); const { items, badge } = useNav(); const s = useSession();
  const [sheet, setSheet] = useState<'add' | 'more' | null>(null);
  const main = items.filter((n) => ['/home/', '/receipts/', '/expenses/', '/approvals/'].includes(n.href)).slice(0, 4);
  const more = items.filter((n) => !main.includes(n));
  const left = main.slice(0, 2), right = main.slice(2);
  const adds = [
    s.can('donation.record') && { href: '/receipts/new/', label: t.action.donation },
    s.can('sponsorship.record') && { href: '/receipts/sponsor-payment/', label: t.action.sponsorship },
    s.can('expense.submit') && { href: '/expenses/new/', label: t.action.expense },
  ].filter(Boolean) as { href: string; label: string }[];
  const tab = (n: (typeof NAV)[number]) => {
    const on = active(path, n.href); const b = badge(n);
    return (
      <Link key={n.href} href={n.href} aria-current={on ? 'page' : undefined} className={clsx('relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium', on ? 'text-primary' : 'text-muted')}>
        <n.icon size={22} />{n.label}
        {b > 0 && <span className="absolute top-1 right-[28%] rounded-full bg-accent px-1.5 text-[10px] font-bold text-white">{b}</span>}
      </Link>
    );
  };
  return (
    <>
      <nav aria-label="Main" className="glass fixed inset-x-2 bottom-2 z-40 flex items-center rounded-3xl pb-[env(safe-area-inset-bottom)] lg:hidden">
        {left.map(tab)}
        <div className="flex flex-1 justify-center">
          <button aria-label="Add" disabled={!adds.length} onClick={() => setSheet('add')} className="-mt-7 grid h-14 w-14 place-items-center rounded-full bg-primary text-onprimary shadow-[var(--glow)]"><Plus size={28} /></button>
        </div>
        {right.map(tab)}
        <button onClick={() => setSheet('more')} className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted"><Ellipsis size={22} />{t.nav.more}</button>
      </nav>
      {sheet === 'add' && <Sheet title="Add" onClose={() => setSheet(null)}><div className="grid gap-2">{adds.map((a) => <Link key={a.href} href={a.href} onClick={() => setSheet(null)} className="rounded-2xl bg-alt px-4 py-3 font-medium">{a.label}</Link>)}</div></Sheet>}
      {sheet === 'more' && (
        <Sheet title={t.nav.more} onClose={() => setSheet(null)}>
          <div className="grid grid-cols-3 gap-2">{more.map((n) => <Link key={n.href} href={n.href} onClick={() => setSheet(null)} className="flex flex-col items-center gap-1 rounded-2xl bg-alt py-3 text-xs font-medium"><n.icon size={22} />{n.label}</Link>)}</div>
          <div className="mt-4"><Switchers /></div>
          <button onClick={s.signOut} className="mt-3 w-full rounded-xl bg-alt py-2.5 text-sm font-medium">Sign out</button>
        </Sheet>
      )}
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const s = useSession();
  return (
    <div className="min-h-dvh lg:pl-[16.5rem]">
      <Rail />
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 backdrop-blur lg:hidden">
        <div className="min-w-0"><div className="font-extrabold tracking-tight text-primary">নিধি</div><div className="truncate text-xs text-muted">{s.orgName}</div></div>
        <div className="flex items-center gap-2"><Switchers /><Bell_ /></div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-4 pt-3 pb-32 lg:px-8 lg:pt-8 lg:pb-10">{children}</main>
      <BottomBar />
    </div>
  );
}
