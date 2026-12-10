'use client';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { usePhoneFrame, setPhoneFrame } from '@/lib/frame';
import { usePersona, personaOfPerms } from '@/lib/persona';
import { t } from '@/lib/i18n';
import type { IconName } from '@/lib/icons';
import { Icon, Sheet } from './m3';
import { Combo } from './m3/combo';
import { OrgLogo } from './logo';
import { HeaderArt } from './header-art';
import { FinanceProvider, useFinance } from './finance';
import { ThemePicker, ThemeToggle } from './theme-toggle';
import { ViewAsBanner } from './view-as';
import { QuickLog, type LogPreset, type LogType } from './quick-log';
import { Guide } from './guide';
import { NAV } from './nav';

interface ShellApi { openLog: (type?: LogType, preset?: LogPreset) => void; openGuide: () => void; openMenu: () => void }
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

/** Developer preview, shown only to the person named in settings while ui.role_preview is 1. One dropdown holds every view:
 *  which role to look at (read only) and, on a wide screen, the phone-sized frame. */
const ARCHIVE = '__archive';
const ORDER = ['admin_treasurer', 'volunteer', 'member_auditor'];
function PreviewBar() {
  const s = useSession(); const phone = usePhoneFrame();
  const people = useQuery({ queryKey: ['view-as', s.org?.id], queryFn: data.viewAsCandidates, enabled: s.canViewAs, staleTime: 60_000 });
  // One entry per persona (Treasurer, Volunteer, Member / Auditor), previewed through the first active person who has it. Roles are only bundles of permissions.
  const roles = useMemo(() => {
    const seen = new Map<string, { id: string; name: string; email: string | null; roles: string[]; perms: string[] }>();
    (people.data ?? []).filter((c) => c.userId !== s.session?.user.id && c.status === 'active').forEach((c) => { const k = personaOfPerms(c.perms); if (!seen.has(k)) seen.set(k, { id: c.userId, name: c.name, email: c.email, roles: c.roles, perms: c.perms }); });
    return ORDER.filter((k) => seen.has(k)).map((role) => ({ role, u: seen.get(role)!, label: t.committee.personaLabels[role] ?? role }));
  }, [people.data, s.session?.user.id]);
  if (!s.canViewAs) return null;
  const current = s.viewAs ? `role:${personaOfPerms(s.viewAs.perms)}` : 'me';
  const value = phone ? `${current}|phone` : `${current}|full`;
  const opts = [
    { value: 'me|full', label: 'Me · Desktop view', hint: 'Your own view' },
    ...roles.map((r) => ({ value: `role:${r.role}|full`, label: `${r.label} · Desktop view`, hint: `Read only, as ${r.u.name}` })),
    { value: 'me|phone', label: 'Me · Mobile app (390 px)', hint: 'Phone-sized frame' },
    ...roles.map((r) => ({ value: `role:${r.role}|phone`, label: `${r.label} · Mobile app (390 px)`, hint: `Read only, as ${r.u.name}` })),
  ];
  const pick = (v: string) => {
    const [who, layout] = v.split('|'); setPhoneFrame(layout === 'phone');
    if (who === 'me') { if (s.viewAs) s.stopViewAs(); return; }
    const r = roles.find((x) => `role:${x.role}` === who); if (r) s.startViewAs({ userId: r.u.id, name: r.u.name, email: r.u.email, roles: r.u.roles, perms: r.u.perms });
  };
  return (
    <div className="flex w-full max-w-[1920px] items-center justify-end gap-2 px-3 pt-2.5 pb-2 sm:px-4">
      <span className="text-xs font-medium text-muted">View</span>
      <div className="w-64 max-w-[70vw]"><Combo look="field" ariaLabel="View as" popover value={value} onChange={pick} options={opts} /></div>
    </div>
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
  const s = useSession(); const persona = usePersona(); const phone = usePhoneFrame();
  const me = useQuery({ queryKey: ['profile', s.session?.user.id], queryFn: () => data.profile(s.session!.user.id), enabled: !!s.session, staleTime: 5 * 60_000 });
  const first = (s.viewAs?.name ?? me.data?.full_name ?? '').trim().split(/\s+/)[0] ?? '';
  const pending = s.pending.length;
  // The selector offers the current and previous year; older editions sit behind "Older years" (spec: archive route). Records are never hidden from reports.
  const [older, setOlder] = useState(false); const sorted = [...s.years].sort((x, y) => y.start_date.localeCompare(x.start_date));
  const recent = new Set(sorted.slice(0, 2).map((y) => y.id)); const shown = older ? sorted : sorted.filter((y) => recent.has(y.id) || y.id === s.year?.id); const hidden = sorted.length - shown.length;
  const btn = 'm3-state relative grid h-10 w-10 place-items-center rounded-ctl bg-white/10 text-onespresso';
  return (
    <header className="shrink-0 bg-espresso px-4 pt-[max(1rem,env(safe-area-inset-top))] text-onespresso sm:px-7 lg:px-12 2xl:px-16">
      <div className="flex items-stretch gap-3.5">
        <OrgLogo size={128} />
        <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
          <div className="flex shrink-0 items-center justify-end gap-1.5">
            <Link href="/search/" className={btn} aria-label="Search" title="Search"><Icon name="search" size={20} /></Link>
            <button type="button" className={btn} onClick={api.openGuide} aria-label="Beginner guide" title="Beginner guide"><Icon name="help" size={20} /></button>
            {persona === 'manager' && (
              <Link href="/approvals/" className={btn} aria-label={pending ? `Approvals, ${pending} waiting` : 'Approvals'} title="Approvals"><Icon name="notifications" size={20} />
                {pending > 0 && <span className="absolute -top-0.5 -right-0.5 grid min-w-[18px] place-items-center rounded-ctl-sm bg-accent px-1 text-[10px] font-bold text-white tabular-nums">{pending}</span>}</Link>)}
            <span className="hidden sm:contents"><ThemeToggle className="!h-10 !w-10 !bg-white/10 !text-onespresso" /></span>
            <button type="button" className={clsx(btn, 'hidden', !phone && 'lg:grid')} onClick={api.openMenu} aria-label="More screens and settings" title="More"><Icon name="apps" size={20} /></button>
          </div>
          <div className="min-w-0 pb-1">
            <h1 className="truncate text-base font-medium tracking-tight sm:text-lg">{greeting(new Date().getHours())}{first ? `, ${first}` : ''}</h1>
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[11px] text-onespressomuted">{s.orgName}</span>
              <Combo look="pill" popover ariaLabel="Year" value={s.year?.id ?? ''} onChange={(v) => (v === ARCHIVE ? setOlder(true) : s.setYear(v))} searchAt={99}
                options={[...shown.map((y) => ({ value: y.id, label: `${y.label}${y.status === 'closed' ? ' (closed)' : ''}` })), ...(hidden > 0 && !older ? [{ value: ARCHIVE, label: `Older years (${hidden})…` }] : [])]} />
            </div>
            <p className="truncate text-[11px] text-onespressomuted">{SUBTITLE[persona]}</p>
          </div>
        </div>
      </div>
    </header>
  );
}

function Hero({ api }: { api: ShellApi }) {
  const f = useFinance(); const s = f.s; const m = s.money; const persona = usePersona();
  if (s.can('totals.read') && !f.totals.data) return <section className="shrink-0 rounded-b-[28px] bg-oat px-4 pt-1 pb-6 sm:px-7"><div className="sk h-40" /></section>;
  const types = [...f.byType.entries()];
  const tile = 'm3-state flex h-16 flex-col items-center justify-center gap-1 rounded-ctl border border-line bg-surface lg:h-20 text-ink shadow-[var(--shadow)]';
  const contrib = persona === 'contributor';
  const canRecord = s.can('donation.record'); const canSpend = s.can('expense.submit'); const canPledge = s.canAny('sponsorship.record', 'donor.write');
  return (
    <section className="shrink-0 rounded-b-[28px] border-b border-line bg-oat px-4 pt-1 pb-6 text-ink sm:px-7 lg:px-12 2xl:px-16">
      <div className="stagger grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(420px,720px)] lg:items-end lg:gap-x-12">
        {!s.can('totals.read') ? <div className="grid gap-1 lg:col-span-1"><span className="text-[11px] font-semibold tracking-wider text-muted uppercase">{s.year?.label}</span><p className="text-base font-medium">{t.band.myEntries}</p><p className="text-xs text-muted">{t.band.noTotals}</p></div> : <div className="grid gap-4 lg:col-span-1"><div className="flex flex-wrap items-center justify-between gap-2 lg:justify-start lg:gap-4">
          <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium shadow-[var(--shadow)]">
            <Icon name="verified" filled size={16} className="text-good" /><span>{f.full ? (f.unreconciledCount > 0 ? `Actual money held · ${f.unreconciledCount} to reconcile` : 'Actual money held · reconciled') : 'Actual money held'}</span></span>
          <span className="text-[11px] font-semibold tracking-wider text-muted uppercase">{String(s.settings['currency.code'] ?? '')} • {s.year?.label}</span>
        </div>
        <div>
          <div className="flex items-baseline gap-1"><span className="text-2xl font-normal text-muted sm:text-3xl">{m.symbol}</span><span className="num text-[44px] leading-none sm:text-[52px] lg:text-[64px]" aria-label={`Actual money ${m.full(f.cash)}`}>{m.digits(f.cash)}</span></div>
          <p className="mt-2 text-xs font-medium text-muted">Real money in your bank and cash accounts. Promises and budgets are kept apart below.</p>
          {types.length > 0 && <p className="mt-1 text-xs font-medium tabular-nums text-muted capitalize">{types.map(([ty, v]) => `${ty.replace(/_/g, ' ')} ${m.whole(v)}`).join(' • ')}</p>}
        </div></div>}
        {persona === 'viewer' ? (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-xs"><span className="flex items-center gap-2 font-medium"><Icon name="visibility" filled size={18} className="text-primary" />Transparency view · verified committee ledger</span>
            <span className="shrink-0 rounded-ctl-sm bg-pcont px-2.5 py-0.5 text-[10px] font-semibold text-onpcont">Read only</span></div>
        ) : (
          <div className="grid grid-cols-5 gap-2.5 pt-1">
            {canRecord && <button type="button" onClick={() => api.openLog('receive')} className={clsx(tile, 'col-span-1')}><Icon name="south_west" /><span className="text-[11px] font-medium">{contrib ? 'Cash in' : 'Receive'}</span></button>}
            {canSpend && <button type="button" onClick={() => api.openLog('expense')} className={clsx(tile, 'col-span-1')}><Icon name="north_east" /><span className="text-[11px] font-medium">{contrib ? 'Log bill' : 'Expense'}</span></button>}
            {canPledge && <button type="button" onClick={() => api.openLog('pledge')} className={clsx(tile, 'col-span-1')}><Icon name="add" /><span className="text-[11px] font-medium">Pledge</span></button>}
            <Link href="/ledger/" className="m3-state col-span-2 ml-auto flex h-16 w-full flex-col items-center justify-center gap-1 rounded-ctl bg-espresso lg:h-20 text-onespresso shadow-[var(--shadow)] first:col-span-5"><Icon name="apps" /><span className="text-[11px] font-medium">{contrib ? 'View ledger' : 'Analytics & Ledger'}</span></Link>
          </div>)}
      </div>
    </section>
  );
}

function DesktopNav() {
  const path = usePathname(); const { items, badge } = useTabs();
  return (
    <nav aria-label="Main" className="sticky top-0 z-20 hidden shrink-0 border-b border-line/70 bg-bg/90 px-7 py-3 backdrop-blur-md lg:block lg:px-12 2xl:px-16">
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
        {items.map((x) => { const on = onTab(path, x.href); const b = badge(x); return (
          <Link key={x.href} href={x.href} aria-current={on ? 'page' : undefined}
            className={clsx('m3-state flex h-10 items-center gap-2 rounded-ctl px-4 text-xs font-medium whitespace-nowrap', on ? 'bg-pcont font-semibold text-onpcont' : 'text-muted hover:text-ink')}>
            <Icon name={x.icon} filled={on} size={18} /><span>{x.label}</span>
            {b > 0 && <span className={clsx('rounded-ctl-sm px-1.5 text-[10px] font-bold', on ? 'bg-primary text-onprimary' : 'bg-accent text-white')}>{b}</span>}
          </Link>); })}
      </div>
    </nav>
  );
}

function BottomNav({ phone, api }: { phone: boolean; api: ShellApi }) {
  const path = usePathname(); const { items, badge } = useTabs();
  return (
    <nav aria-label="Main" className={clsx('z-30 flex h-20 shrink-0 items-center justify-around border-t border-line bg-alt px-2 pb-[env(safe-area-inset-bottom)]', phone ? 'absolute inset-x-0 bottom-0' : 'fixed inset-x-0 bottom-0 lg:hidden')}>
      {items.map((x) => { const on = onTab(path, x.href); const b = badge(x); return (
        <Link key={x.href} href={x.href} aria-current={on ? 'page' : undefined} className="group flex flex-1 flex-col items-center justify-center gap-1 py-1.5 outline-none">
          <span className="relative grid h-8 w-16 place-items-center">
            <span aria-hidden className={clsx('absolute inset-0 rounded-ctl-sm bg-pcont transition-all duration-300 ease-[cubic-bezier(.2,0,0,1)]', on ? 'scale-x-100 opacity-100' : 'scale-x-50 opacity-0 group-hover:scale-x-100 group-hover:opacity-50')} />
            <span className={clsx('relative transition-colors', on ? 'text-onpcont' : 'text-muted')}><Icon name={x.icon} filled={on} /></span>
            {b > 0 && <span className="absolute -top-1 right-2.5 grid h-4 min-w-4 place-items-center rounded-ctl-sm bg-accent px-1 text-[9px] font-bold text-white tabular-nums">{b}</span>}
          </span>
          <span className={clsx('text-[12px] leading-4 tracking-tight transition-colors', on ? 'font-semibold text-ink' : 'font-medium text-muted')}>{x.label}</span>
        </Link>); })}
      <button type="button" onClick={api.openMenu} className="group flex flex-1 flex-col items-center justify-center gap-1 py-1.5 outline-none" aria-label="More screens and settings">
        <span className="relative grid h-8 w-16 place-items-center"><span className="relative text-muted"><Icon name="apps" /></span></span>
        <span className="text-[12px] leading-4 tracking-tight font-medium text-muted">{t.nav.more}</span>
      </button>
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
        {s.orgs.length > 1 && <div className="grid gap-1 text-xs font-medium text-muted">Organisation
          <Combo ariaLabel="Organisation" value={s.org?.id ?? ''} onChange={s.switchOrg} options={s.orgs.map((o) => ({ value: o.id, label: o.name }))} /></div>}
        <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">Appearance</span><ThemePicker /></div>
        <p className="rounded-2xl bg-alt p-3 text-xs text-muted">The screens above keep their earlier design until the next phases of the redesign.</p>
        <button type="button" onClick={s.signOut} className="m3-state rounded-ctl bg-alt py-2.5 text-sm font-medium">Sign out</button>
      </div>
    </Sheet>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const s = useSession(); const path = usePathname(); const phone = usePhoneFrame();
  const [sheet, setSheet] = useState<null | 'log' | 'guide' | 'menu'>(null); const [logType, setLogType] = useState<LogType | undefined>(); const [logPreset, setLogPreset] = useState<LogPreset | undefined>();
  const api = useMemo<ShellApi>(() => ({ openLog: (ty, preset) => { setLogType(ty); setLogPreset(preset); setSheet('log'); }, openGuide: () => setSheet('guide'), openMenu: () => setSheet('menu') }), []);
  const isTab = TABS.some((x) => onTab(path, x.href));
  return (
    <Ctx.Provider value={api}>
      <FinanceProvider active={isTab}>
        <div className="flex min-h-dvh flex-col items-center" style={{ ['--banner-h' as string]: s.viewAs ? '2rem' : '0px' }}>
          <PreviewBar />
          <div className={clsx('relative flex flex-col bg-bg', phone ? 'phone-frame' : 'mx-auto w-full flex-1 max-w-[1920px]')}>
            {phone && <StatusBar />}
            <div id="frameScrollArea" className={clsx('flex flex-1 flex-col', phone && 'min-h-0 overflow-x-hidden overflow-y-auto')}>
              <ViewAsBanner />
              <Header api={api} />
              <HeaderArt />
              {isTab ? <Hero api={api} /> : <div aria-hidden data-header-join className="pointer-events-none relative -mb-16 h-16 shrink-0" style={{ background: 'linear-gradient(to bottom, var(--oat) 0%, color-mix(in srgb, var(--oat) 70%, var(--bg)) 30%, color-mix(in srgb, var(--oat) 25%, var(--bg)) 70%, var(--bg) 100%)' }} />}
              {!phone && <DesktopNav />}
              <main key={path} className="route-in relative min-w-0 flex-1 px-4 py-5 pb-44 sm:px-7 lg:px-12 lg:pb-24 2xl:px-16">{children}</main>
            </div>
            <div className={clsx(phone ? 'contents' : 'lg:hidden')}><BottomNav phone={phone} api={api} /></div>
            <QuickLog open={sheet === 'log'} initial={logType} preset={logPreset} onClose={() => setSheet(null)} />
            <Guide open={sheet === 'guide'} onClose={() => setSheet(null)} />
            <MenuSheet open={sheet === 'menu'} onClose={() => setSheet(null)} />
          </div>
        </div>
      </FinanceProvider>
    </Ctx.Provider>
  );
}
