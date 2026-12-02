'use client';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { usePhoneFrame, setPhoneFrame } from '@/lib/frame';
import { usePersona } from '@/lib/persona';
import { t } from '@/lib/i18n';
import type { IconName } from '@/lib/icons';
import { Icon, Segmented, Sheet } from './m3';
import { FinanceProvider, useFinance } from './finance';
import { ThemePicker, ThemeToggle } from './theme-toggle';
import { ViewAsBanner } from './view-as';
import { QuickLog, type LogType } from './quick-log';
import { Guide } from './guide';
import { NAV } from './nav';

interface ShellApi { openLog: (type?: LogType) => void; openGuide: () => void; openMenu: () => void }
const Ctx = createContext<ShellApi>({ openLog: () => {}, openGuide: () => {}, openMenu: () => {} });
export const useShell = () => useContext(Ctx);

interface Tab { href: string; label: string; icon: IconName; need?: string }
export const TABS: Tab[] = [
  { href: '/home/', label: t.tabs.home, icon: 'home' },
  { href: '/ledger/', label: t.tabs.ledger, icon: 'donut_small' },
  { href: '/events/', label: t.tabs.events, icon: 'festival' },
  { href: '/approvals/', label: t.tabs.approvals, icon: 'verified_user', need: 'expense.approve' },
];
const onTab = (path: string, href: string) => path === href || path.startsWith(href);

function useTabs() {
  const s = useSession(); const items = TABS.filter((x) => !x.need || s.can(x.need));
  return { items, badge: (x: Tab) => (x.href === '/approvals/' ? s.pending.length : 0) };
}

/** Top utility bar: preview as another role (admins only) and the desktop view of the phone layout. */
function PreviewBar() {
  const s = useSession(); const phone = usePhoneFrame();
  const people = useQuery({ queryKey: ['view-as', s.org?.id], queryFn: data.viewAsCandidates, enabled: s.canViewAs, staleTime: 60_000 });
  const roles = useMemo(() => {
    const seen = new Map<string, { id: string; name: string; email: string | null; roles: string[]; perms: string[] }>();
    (people.data ?? []).filter((c) => c.userId !== s.session?.user.id && c.status === 'active').forEach((c) => c.roles.forEach((r) => { if (!seen.has(r)) seen.set(r, { id: c.userId, name: c.name, email: c.email, roles: c.roles, perms: c.perms }); }));
    return [...seen.entries()].map(([role, u]) => ({ role, u }));
  }, [people.data, s.session?.user.id]);
  const current = s.viewAs ? (s.viewAs.roles[0] ?? 'me') : 'me';
  if (!s.canViewAs && true) return <div className="hidden w-full max-w-5xl justify-end px-4 pt-2.5 pb-2 lg:flex"><ViewportSwitch phone={phone} /></div>;
  return (
    <div className="flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 px-3 pt-2.5 pb-2 sm:px-4">
      <div className="flex min-w-0 items-center gap-2"><span className="hidden text-xs font-medium text-muted sm:inline">Preview as</span>
        <div className="no-scrollbar max-w-full overflow-x-auto">
          <Segmented small label="Preview as" value={current} onChange={(v) => { if (v === 'me') s.stopViewAs(); else { const r = roles.find((x) => x.role === v); if (r) s.startViewAs({ userId: r.u.id, name: r.u.name, email: r.u.email, roles: r.u.roles, perms: r.u.perms }); } }}
            items={[{ id: 'me', label: 'Me', icon: 'admin_panel_settings' as IconName }, ...roles.map((r) => ({ id: r.role, label: r.role.charAt(0).toUpperCase() + r.role.slice(1) }))]} />
        </div></div>
      <ViewportSwitch phone={phone} />
    </div>
  );
}
function ViewportSwitch({ phone }: { phone: boolean }) {
  return (
    <div className="hidden lg:block"><Segmented small label="Viewport" value={phone ? 'mobile' : 'desktop'} onChange={(v) => setPhoneFrame(v === 'mobile')}
      items={[{ id: 'desktop', label: 'Desktop view', icon: 'desktop_windows' }, { id: 'mobile', label: 'Mobile app (390 px)', icon: 'smartphone' }]} /></div>
  );
}

function StatusBar() {
  const [now, setNow] = useState(() => new Date()); const [online, setOnline] = useState(true);
  useEffect(() => { const i = setInterval(() => setNow(new Date()), 30_000); const on = () => setOnline(navigator.onLine); window.addEventListener('online', on); window.addEventListener('offline', on); on(); return () => { clearInterval(i); window.removeEventListener('online', on); window.removeEventListener('offline', on); }; }, []);
  return (
    <div className="flex shrink-0 items-center justify-between bg-espresso px-5 pt-2.5 pb-1 text-[11px] font-medium text-onespresso select-none">
      <div className="flex items-center gap-2"><span className="tabular-nums font-semibold">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><span className="rounded bg-scont px-1.5 text-[9px] font-bold tracking-wider text-onscont">PWA</span></div>
      <div className="h-4 w-20 rounded-full bg-black" />
      <div className="flex items-center gap-1 text-onespresso/90"><Icon name={online ? 'signal_cellular_alt' : 'cloud_off'} size={14} /><Icon name="wifi" size={14} /><Icon name="battery_full" size={14} /></div>
    </div>
  );
}

function greeting(h: number) { return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }
const SUBTITLE = { manager: 'Finance command centre', contributor: 'Committee volunteer', viewer: 'Read-only transparency view' } as const;

function Header({ api }: { api: ShellApi }) {
  const s = useSession(); const persona = usePersona();
  const me = useQuery({ queryKey: ['profile', s.session?.user.id], queryFn: () => data.profile(s.session!.user.id), enabled: !!s.session, staleTime: 5 * 60_000 });
  const first = (s.viewAs?.name ?? me.data?.full_name ?? '').trim().split(/\s+/)[0] ?? '';
  const pending = s.pending.length;
  const btn = 'm3-state relative grid h-10 w-10 place-items-center rounded-full bg-white/10 text-onespresso';
  return (
    <header className="shrink-0 bg-espresso px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-2.5 text-onespresso sm:px-7">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-oat text-lg font-bold text-ink shadow-[var(--shadow)]">নিধি</div>
          <div className="min-w-0">
            <h1 className="truncate text-base font-medium tracking-tight sm:text-lg">{greeting(new Date().getHours())}{first ? `, ${first}` : ''}</h1>
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[11px] text-onespressomuted">{s.orgName}</span>
              <label className="relative inline-flex shrink-0 items-center rounded-full bg-white/10 pr-5 pl-2.5 text-[10px] font-medium">
                <span className="sr-only">Year</span>
                <select aria-label="Year" value={s.year?.id ?? ''} onChange={(e) => s.setYear(e.target.value)} className="max-w-28 cursor-pointer appearance-none bg-transparent py-0.5 text-[10px] font-medium text-onespresso outline-none">
                  {s.years.map((y) => <option key={y.id} value={y.id} className="text-ink">{y.label}{y.status === 'closed' ? ' (closed)' : ''}</option>)}
                </select><span className="pointer-events-none absolute right-1"><Icon name="expand_more" size={14} /></span>
              </label>
            </div>
            <p className="truncate text-[11px] text-onespressomuted">{SUBTITLE[persona]}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" className={btn} onClick={api.openGuide} aria-label="Beginner guide" title="Beginner guide"><Icon name="help" size={20} /></button>
          {persona === 'manager' && (
            <Link href="/approvals/" className={btn} aria-label={pending ? `Approvals, ${pending} waiting` : 'Approvals'} title="Approvals"><Icon name="notifications" size={20} />
              {pending > 0 && <span className="absolute -top-0.5 -right-0.5 grid min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-white tabular-nums">{pending}</span>}</Link>)}
          <span className="hidden sm:contents"><ThemeToggle className="!h-10 !w-10 !bg-white/10 !text-onespresso" /></span>
          <button type="button" className={btn} onClick={api.openMenu} aria-label="More screens and settings" title="More"><Icon name="apps" size={20} /></button>
        </div>
      </div>
    </header>
  );
}

/** Precision cutout: horizontal stadium-pill notches and a detached floating pill carry the espresso header into the oatmeal hero. */
function Cutout() {
  const oat = { fill: 'var(--oat)' }; const esp = { fill: 'var(--espresso)' };
  return (
    <div aria-hidden className="-mt-px w-full shrink-0 overflow-hidden bg-espresso leading-none select-none">
      <svg viewBox="0 0 400 62" fill="none" className="block h-11 w-full sm:h-14" preserveAspectRatio="none">
        <rect width="400" height="62" style={esp} /><rect x="302" y="10" width="78" height="22" rx="11" style={oat} />
        <path style={oat} d="M 0 22 C 0 11, 10 4, 24 4 L 96 4 C 110 4, 118 11, 118 19 C 118 26, 110 31, 98 31 L 64 31 C 55 31, 49 36, 49 42 C 49 48, 55 52, 64 52 L 146 52 C 158 52, 165 46, 165 36 L 165 20 C 165 9, 174 2, 190 2 L 234 2 C 250 2, 258 9, 258 20 L 258 34 C 258 45, 267 52, 282 52 L 378 52 C 391 52, 400 56, 400 62 L 0 62 Z" />
      </svg>
    </div>
  );
}

function Hero({ api }: { api: ShellApi }) {
  const f = useFinance(); const s = f.s; const m = s.money; const persona = usePersona();
  if (!f.totals.data) return <section className="shrink-0 rounded-b-[28px] bg-oat px-4 pt-1 pb-6 sm:px-7"><div className="sk h-40" /></section>;
  const types = [...f.byType.entries()];
  const tile = 'm3-state flex h-16 flex-col items-center justify-center gap-1 rounded-2xl border border-line bg-surface text-ink shadow-[var(--shadow)]';
  const contrib = persona === 'contributor';
  const canRecord = s.can('donation.record'); const canSpend = s.can('expense.submit'); const canPledge = s.canAny('sponsorship.record', 'donor.write');
  return (
    <section className="shrink-0 rounded-b-[28px] border-b border-line bg-oat px-4 pt-1 pb-6 text-ink sm:px-7">
      <div className="space-y-4 stagger">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium shadow-[var(--shadow)]">
            <Icon name="verified" filled size={16} className="text-good" /><span>{f.full ? (f.unreconciledCount > 0 ? `Actual money held · ${f.unreconciledCount} to reconcile` : 'Actual money held · reconciled') : 'Actual money held'}</span></span>
          <span className="text-[11px] font-semibold tracking-wider text-muted uppercase">{String(s.settings['currency.code'] ?? '')} • {s.year?.label}</span>
        </div>
        <div>
          <div className="flex items-baseline gap-1"><span className="text-2xl font-normal text-muted sm:text-3xl">{m.symbol}</span><span className="num text-[44px] leading-none sm:text-[52px]" aria-label={`Actual money ${m.full(f.cash)}`}>{m.digits(f.cash)}</span></div>
          <p className="mt-2 text-xs font-medium text-muted">Real money in your bank and cash accounts. Promises and budgets are kept apart below.</p>
          {types.length > 0 && <p className="mt-1 text-xs font-medium tabular-nums text-muted capitalize">{types.map(([ty, v]) => `${ty.replace(/_/g, ' ')} ${m.whole(v)}`).join(' • ')}</p>}
        </div>
        {persona === 'viewer' ? (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-xs"><span className="flex items-center gap-2 font-medium"><Icon name="visibility" filled size={18} className="text-primary" />Transparency view · verified committee ledger</span>
            <span className="shrink-0 rounded-full bg-pcont px-2.5 py-0.5 text-[10px] font-semibold text-onpcont">Read only</span></div>
        ) : (
          <div className="grid grid-cols-5 gap-2.5 pt-1">
            {canRecord && <button type="button" onClick={() => api.openLog('receive')} className={clsx(tile, 'col-span-1')}><Icon name="south_west" /><span className="text-[11px] font-medium">{contrib ? 'Cash in' : 'Receive'}</span></button>}
            {canSpend && <button type="button" onClick={() => api.openLog('expense')} className={clsx(tile, 'col-span-1')}><Icon name="north_east" /><span className="text-[11px] font-medium">{contrib ? 'Log bill' : 'Expense'}</span></button>}
            {!contrib && canPledge && <button type="button" onClick={() => api.openLog('pledge')} className={clsx(tile, 'col-span-1')}><Icon name="add" /><span className="text-[11px] font-medium">Pledge</span></button>}
            <Link href="/ledger/" className="m3-state col-span-2 ml-auto flex h-16 w-full flex-col items-center justify-center gap-1 rounded-2xl bg-espresso text-onespresso shadow-[var(--shadow)] first:col-span-5"><Icon name="apps" /><span className="text-[11px] font-medium">{contrib ? 'View ledger' : 'Analytics & Ledger'}</span></Link>
          </div>)}
      </div>
    </section>
  );
}

function DesktopNav() {
  const path = usePathname(); const { items, badge } = useTabs();
  return (
    <nav aria-label="Main" className="sticky top-0 z-20 hidden shrink-0 border-b border-line/70 bg-bg/90 px-7 py-3 backdrop-blur-md lg:block">
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
        {items.map((x) => { const on = onTab(path, x.href); const b = badge(x); return (
          <Link key={x.href} href={x.href} aria-current={on ? 'page' : undefined}
            className={clsx('m3-state flex h-10 items-center gap-2 rounded-full px-4 text-xs font-medium whitespace-nowrap', on ? 'bg-pcont font-semibold text-onpcont' : 'text-muted hover:text-ink')}>
            <Icon name={x.icon} filled={on} size={18} /><span>{x.label}</span>
            {b > 0 && <span className={clsx('rounded-full px-1.5 text-[10px] font-bold', on ? 'bg-primary text-onprimary' : 'bg-accent text-white')}>{b}</span>}
          </Link>); })}
      </div>
    </nav>
  );
}

function BottomNav({ phone }: { phone: boolean }) {
  const path = usePathname(); const { items, badge } = useTabs();
  return (
    <nav aria-label="Main" className={clsx('z-30 flex h-20 shrink-0 items-center justify-around border-t border-line bg-alt px-2 pb-[env(safe-area-inset-bottom)]', phone ? 'absolute inset-x-0 bottom-0' : 'fixed inset-x-0 bottom-0 lg:hidden')}>
      {items.map((x) => { const on = onTab(path, x.href); const b = badge(x); return (
        <Link key={x.href} href={x.href} aria-current={on ? 'page' : undefined} className="group flex flex-1 flex-col items-center justify-center gap-1 py-1.5 outline-none">
          <span className="relative grid h-8 w-16 place-items-center">
            <span aria-hidden className={clsx('absolute inset-0 rounded-full bg-pcont transition-all duration-300 ease-[cubic-bezier(.2,0,0,1)]', on ? 'scale-x-100 opacity-100' : 'scale-x-50 opacity-0 group-hover:scale-x-100 group-hover:opacity-50')} />
            <span className={clsx('relative transition-colors', on ? 'text-onpcont' : 'text-muted')}><Icon name={x.icon} filled={on} /></span>
            {b > 0 && <span className="absolute -top-1 right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[9px] font-bold text-white tabular-nums">{b}</span>}
          </span>
          <span className={clsx('text-[12px] leading-4 tracking-tight transition-colors', on ? 'font-semibold text-ink' : 'font-medium text-muted')}>{x.label}</span>
        </Link>); })}
    </nav>
  );
}

function MenuSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useSession(); const items = NAV.filter((n) => !TABS.some((x) => x.href === n.href) && (!n.any || s.canAny(...n.any)));
  return (
    <Sheet open={open} onClose={onClose} title="More">
      <div className="grid gap-4">
        <div className="grid grid-cols-3 gap-2">{items.map((n) => (
          <Link key={n.href} href={n.href} onClick={onClose} className="m3-state flex flex-col items-center gap-1.5 rounded-2xl bg-alt py-3 text-center text-xs font-medium"><n.icon size={20} />{n.label}</Link>))}</div>
        {s.orgs.length > 1 && <label className="grid gap-1 text-xs font-medium text-muted">Organisation
          <select aria-label="Organisation" className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink" value={s.org?.id ?? ''} onChange={(e) => s.switchOrg(e.target.value)}>{s.orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}
        <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">Appearance</span><ThemePicker /></div>
        <p className="rounded-2xl bg-alt p-3 text-xs text-muted">The screens above keep their earlier design until the next phases of the redesign.</p>
        <button type="button" onClick={s.signOut} className="m3-state rounded-full bg-alt py-2.5 text-sm font-medium">Sign out</button>
      </div>
    </Sheet>
  );
}

function Fab({ phone, onClick }: { phone: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={clsx('m3-state z-30 flex h-14 items-center gap-2.5 rounded-2xl border border-primary/15 bg-pcont px-5 text-sm font-medium text-onpcont shadow-[var(--glow)] bottom-24 right-4 sm:right-6 lg:bottom-6', phone ? 'absolute' : 'fixed lg:right-[max(1.5rem,calc(50vw-32rem+1.5rem))]')}>
      <Icon name="add" filled /><span>Quick Log</span>
    </button>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const s = useSession(); const path = usePathname(); const phone = usePhoneFrame();
  const [sheet, setSheet] = useState<null | 'log' | 'guide' | 'menu'>(null); const [logType, setLogType] = useState<LogType | undefined>();
  const api = useMemo<ShellApi>(() => ({ openLog: (ty) => { setLogType(ty); setSheet('log'); }, openGuide: () => setSheet('guide'), openMenu: () => setSheet('menu') }), []);
  const isTab = TABS.some((x) => onTab(path, x.href));
  const canLog = s.canAny('expense.submit', 'donation.record', 'sponsorship.record');
  return (
    <Ctx.Provider value={api}>
      <FinanceProvider active={isTab}>
        <div className="flex min-h-dvh flex-col items-center" style={{ ['--banner-h' as string]: s.viewAs ? '2rem' : '0px' }}>
          <PreviewBar />
          <div className={clsx('relative flex flex-col bg-bg', phone ? 'phone-frame' : 'w-full flex-1 max-w-5xl lg:rounded-t-[28px] lg:border lg:border-b-0 lg:border-line lg:shadow-[var(--shadow-2)]')}>
            {phone && <StatusBar />}
            <div id="frameScrollArea" className={clsx('flex flex-1 flex-col', phone && 'min-h-0 overflow-x-hidden overflow-y-auto')}>
              <ViewAsBanner />
              <Header api={api} />
              <Cutout />
              {isTab && <Hero api={api} />}
              {!phone && <DesktopNav />}
              <main key={path} className="route-in flex-1 px-4 py-5 pb-28 sm:px-7 lg:pb-10">{children}</main>
            </div>
            <div className={clsx(phone ? 'contents' : 'lg:hidden')}><BottomNav phone={phone} /></div>
            {canLog && <Fab phone={phone} onClick={() => api.openLog()} />}
            <QuickLog open={sheet === 'log'} initial={logType} onClose={() => setSheet(null)} />
            <Guide open={sheet === 'guide'} onClose={() => setSheet(null)} />
            <MenuSheet open={sheet === 'menu'} onClose={() => setSheet(null)} />
          </div>
        </div>
      </FinanceProvider>
    </Ctx.Provider>
  );
}
