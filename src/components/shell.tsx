'use client';
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { type Activity, core, type FinanceEvent, type Profile } from '@/lib/data/home';
import { dateLabel, roles, selectEvent, taskGroup, today } from '@/lib/finance';
import { useSession } from '@/lib/session';
import { EntryForm, QuickMenu } from './add-menu';
import { Brand } from './brand';
import { ContributionForm } from './donation/contribution-form';
import { ExpenseForm } from './expense/forms';
import { FundsDrawers, type FundView, TransferCta, TransferFlow, useFunds } from './funds/funds';
import { Claims, Detail, Feed, Funds, Metrics } from './home/dashboard';
import { InstallApp } from './install-app';
import { Modules, Queue } from './modules';
import { entries, icons, type Navigate, type Overlay, type Page, pageLabel, pages } from './nav';
import { Dropdown } from './select';
import { ThemeToggle } from './theme-toggle';
import { Modal, Notice, Success } from './ui';

const sheetTitles: Partial<Record<Overlay, string>> = {
  'New Entry': 'What do you want to record?',
  'Record Contribution': 'Record Contribution',
  'Record Promise': 'Record Promise',
  'Record an Expense': 'What was paid?',
  'Record Donation': 'Record Donation',
  'Record Sponsorship': 'Record Sponsorship',
  'Donation Promise': 'Donation Promise',
  'Sponsorship Promise': 'Sponsorship Promise',
  'Vendor payment': 'Record Vendor Payment',
  Reimbursement: 'Record My Reimbursement',
};
const menuSteps = {
  'New Entry': 'main',
  'Record Contribution': 'contribution',
  'Record Promise': 'promise',
  'Record an Expense': 'expense',
} as const;
const contributions = {
  'Record Donation': ['donation', false],
  'Record Sponsorship': ['sponsorship', false],
  'Donation Promise': ['donation', true],
  'Sponsorship Promise': ['sponsorship', true],
} as const;

export function Shell() {
  const { session, signOut } = useSession();
  const uid = session?.user.id ?? '';
  const me = useQuery({ queryKey: ['me', uid], queryFn: core.me });
  if (me.isPending) return <Notice />;
  if (!me.data || me.error)
    return (
      <Notice error={me.error} retry={() => me.refetch()}>
        {!me.error && <p>This account has no active Parbon access. Please contact your Treasurer.</p>}
        <button type="button" className="link" onClick={signOut}>
          Sign out
        </button>
      </Notice>
    );
  return <Workspace key={uid + me.data.role} me={me.data} uid={uid} />;
}
function Workspace({ me, uid }: { me: Profile; uid: string }) {
  const admin = me.role === 'treasurer_admin',
    member = me.role === 'member_auditor';
  const { signOut } = useSession();
  const qc = useQueryClient();
  const refreshing = useIsFetching() > 0;
  const [collapsed, collapse] = useState(false);
  const selectionKey = `nidhi.event.${uid}`;
  const [selected, select] = useState<string | undefined>(() => {
    try {
      return sessionStorage.getItem(selectionKey) ?? undefined;
    } catch {
      return undefined;
    }
  });
  useEffect(() => {
    try {
      if (selected) sessionStorage.setItem(selectionKey, selected);
    } catch {
      // In-memory selection still works when browser storage is unavailable.
    }
  }, [selected, selectionKey]);
  const [page, setPage] = useState<Page>('Home');
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const open = (next: Overlay | null) => {
    setConfirmation('');
    setOverlay(next);
  };
  const [detail, show] = useState<Activity>();
  const [fundView, setFundView] = useState<FundView>(null);
  const [toast, notify] = useState('');
  const key = [uid, me.role];
  const events = useQuery({ queryKey: ['events', ...key], queryFn: core.events });
  const balance = useQuery({ queryKey: ['balances', ...key], queryFn: core.balances });
  const holders = useQuery({ queryKey: ['holders', ...key], queryFn: core.holders, enabled: admin });
  const funding = useFunds(me, uid);
  const list = events.data ?? [];
  const current = selectEvent(list, selected);
  const id = current?.event_id;
  const event = useQuery({
    queryKey: ['snapshot', ...key, id],
    queryFn: () => core.eventData(id ?? '', me),
    enabled: !!id,
  });
  const data = event.data;
  const allowed = pages(me.role);
  const secondary = admin ? 'Action Centre' : member ? 'Reports' : 'My Activity';
  const Secondary = icons[secondary];
  const year = list.filter((e) => e.year_number === current?.year_number);
  // Work that needs the signed-in person: the Treasurer's pending reviews, or a volunteer's returned claims.
  // Budget and evidence exceptions are listed in the Action Centre but are not counted as pending work.
  const alerts = admin
    ? (data?.tasks.filter(
        (t) => taskGroup(t) === 'Pending reimbursements' || taskGroup(t) === 'Pending verifications',
      ).length ?? 0)
    : (data?.claims.filter((c) => c.status === 'returned').length ?? 0);
  const initials = me.display_name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
  const refresh = () => void qc.invalidateQueries();
  const [initialFilter, filter] = useState('all');
  const go: Navigate = (p, kind) => {
    filter(kind ?? 'all');
    if (!allowed.includes(p)) return;
    open(null);
    setPage(p);
    window.scrollTo(0, 0);
  };
  const inspect = (a: Activity) => {
    show(a);
    open('Activity details');
  };
  const done = (message: string, newEvent?: string) => {
    if (overlay && overlay !== 'Create event') {
      setConfirmation(message);
    } else {
      open(null);
      notify(message);
    }
    if (newEvent) {
      select(newEvent);
      go('Home');
    }
    refresh();
  };
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => notify(''), 4000);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  const error = events.error || balance.error || holders.error || event.error;
  const nav = (p: Page, sidebar = false) => {
    const Icon = sidebar && p === 'Home' ? LayoutDashboard : icons[p];
    return (
      <button
        type="button"
        key={p}
        title={pageLabel(p, me.role)}
        aria-label={pageLabel(p, me.role)}
        aria-current={page === p ? 'page' : undefined}
        onClick={() => go(p)}
      >
        <Icon />
        <span>{pageLabel(p, me.role)}</span>
        {p === secondary && !member && alerts > 0 && <b>{alerts}</b>}
      </button>
    );
  };
  const change = (e?: FinanceEvent) => {
    select(e?.event_id);
    open(null);
  };
  const entry = entries.some((e) => e === overlay);
  const entryButton = (
    <button
      type="button"
      className="primary new"
      aria-haspopup="dialog"
      aria-expanded={!!overlay && (overlay === 'Browse' || overlay in menuSteps || entry)}
      aria-label={member ? 'Browse' : 'New Entry'}
      onClick={() => open(member ? 'Browse' : 'New Entry')}
    >
      {member ? <LayoutGrid /> : <Plus />}
      <span>{member ? 'Browse' : 'New entry'}</span>
    </button>
  );
  return (
    <div className={`shell${collapsed ? ' collapsed' : ''}`}>
      <button
        type="button"
        className="edge-toggle"
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        aria-expanded={!collapsed}
        onClick={() => collapse(!collapsed)}
      >
        {collapsed ? <ChevronRight /> : <ChevronLeft />}
      </button>
      <aside>
        <Brand refined />
        <nav aria-label="Main navigation">{allowed.map((p) => nav(p, true))}</nav>
        <button
          type="button"
          className="identity"
          aria-label="Account details"
          onClick={() => open('Profile')}
        >
          <span className="avatar">{initials}</span>
          <span>
            <b>{me.display_name}</b>
            <small>{roles[me.role]}</small>
          </span>
        </button>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <Brand refined />
          <div className="selectors">
            <label>
              <span>{current ? `FY ${current.year_number}` : 'Financial year'}</span>
              <ChevronDown />
              <Dropdown
                aria-label="Financial Year"
                disabled={!current}
                value={current?.year_number ?? ''}
                onChange={(e) =>
                  change(selectEvent(list.filter((v) => v.year_number === Number(e.target.value))))
                }
              >
                {[...new Set(list.map((v) => v.year_number))].map((y) => (
                  <option key={y} value={y}>
                    FY {y}
                  </option>
                ))}
              </Dropdown>
            </label>
            <label>
              <span>{current?.event_name ?? 'No events'}</span>
              <ChevronDown />
              <Dropdown
                aria-label="Event"
                disabled={!current}
                value={id ?? ''}
                onChange={(e) => change(list.find((v) => v.event_id === e.target.value))}
              >
                {year.map((v) => (
                  <option key={v.event_id} value={v.event_id}>
                    {v.event_name} · {v.status}
                  </option>
                ))}
              </Dropdown>
            </label>
          </div>
          <div className="controls">
            <ThemeToggle />
            <button
              type="button"
              className="icon bell"
              aria-label="Notifications"
              onClick={() => open('Notifications')}
            >
              <Bell />
              {alerts > 0 && <i />}
            </button>
            {entryButton}
          </div>
        </header>
        <main className={page === 'Home' ? 'content home' : 'content'} key={page}>
          <div className="heading">
            {page === 'Home' ? (
              <div className="welcome">
                <h1>Welcome, {me.display_name.trim().split(/\s+/)[0]}</h1>
                {current && (
                  <p>
                    {current.event_name} {current.year_number}
                    {current.status !== 'active' && ` · ${current.status}`}
                  </p>
                )}
              </div>
            ) : (
              <div>
                <h1>{pageLabel(page, me.role)}</h1>
                {current && <span className={`status ${current.status}`}>{current.status}</span>}
              </div>
            )}
            <div>
              <span className="today">{dateLabel(today())}</span>
              <button
                type="button"
                aria-label="Refresh"
                title="Refresh"
                className={`icon${refreshing ? ' spinning' : ''}`}
                onClick={refresh}
              >
                <RefreshCw />
              </button>
            </div>
          </div>
          {error ? (
            <Notice error={error} retry={refresh} />
          ) : !balance.data || events.isPending || (admin && !holders.data) || (id && !data) ? (
            <div className="skeleton" role="status">
              Loading balances…
            </div>
          ) : page === 'Home' ? (
            <>
              <Funds
                balance={balance.data}
                holders={holders.data ?? []}
                role={me.role}
                breakdown={() => setFundView('breakdown')}
              />
              {!current || !data ? (
                <section className="card onboarding">
                  <CalendarRange />
                  <h2>No events yet</h2>
                  {admin ? (
                    <>
                      <p>Create your first event to start recording donations and expenses.</p>
                      <button type="button" className="primary" onClick={() => open('Create event')}>
                        <Plus />
                        Create event
                      </button>
                    </>
                  ) : (
                    <p>Events will appear here after activation.</p>
                  )}
                </section>
              ) : (
                <>
                  <TransferCta me={me} current={current} funds={funding} open={open} view={setFundView} />
                  <Metrics activity={data.activity} go={go} />
                  {current.status === 'draft' && admin && (
                    <div className="card row setup">
                      Activate this draft before recording entries.
                      <button type="button" className="link" onClick={() => go('Administration')}>
                        Administration <ChevronRight size={16} />
                      </button>
                    </div>
                  )}
                  <Feed key={id} data={data} role={me.role} go={go} inspect={inspect} />
                </>
              )}
            </>
          ) : (
            <Modules
              initialFilter={initialFilter}
              key={String(id) + initialFilter}
              page={page}
              me={me}
              uid={uid}
              current={current}
              events={list}
              selectEvent={(eventId, message) => {
                select(eventId);
                filter('manage');
                notify(message);
              }}
              data={data}
              open={open}
              go={go}
              done={done}
            />
          )}
        </main>
      </div>
      <nav className="bottom" aria-label="Mobile navigation">
        {nav('Home')}
        <button
          type="button"
          onClick={() => go(secondary)}
          aria-label={admin ? 'Tasks' : secondary}
          aria-current={page === secondary ? 'page' : undefined}
        >
          <Secondary />
          {admin ? 'Tasks' : secondary}
          {!member && alerts > 0 && (
            <b className="dock-badge" aria-hidden="true">
              {alerts}
            </b>
          )}
        </button>
        {entryButton}
        {nav('Budget')}
        <button type="button" onClick={() => open('More')}>
          <Ellipsis />
          More
        </button>
      </nav>
      {overlay && (
        <Modal
          title={
            overlay === 'Reimbursement' && !admin
              ? 'Submit Claim'
              : overlay === 'Cash handovers and deposits'
                ? admin
                  ? 'Deposit Cash to Bank'
                  : 'Transfer Cash to Parbon'
                : (sheetTitles[overlay] ?? overlay)
          }
          confirmation={confirmation}
          onClose={() => open(null)}
          back={
            overlay in menuSteps && overlay !== 'New Entry'
              ? () => open('New Entry')
              : entry
                ? () =>
                    open(
                      overlay === 'Reimbursement' || overlay === 'Vendor payment'
                        ? 'Record an Expense'
                        : overlay === 'Record Donation' || overlay === 'Record Sponsorship'
                          ? 'Record Contribution'
                          : overlay === 'Donation Promise' || overlay === 'Sponsorship Promise'
                            ? 'Record Promise'
                            : 'New Entry',
                    )
                : undefined
          }
        >
          {overlay === 'Profile' ? (
            <div className="account">
              <span className="avatar">{initials}</span>
              <h3>{me.display_name}</h3>
              <p>
                <ShieldCheck size={17} />
                {roles[me.role]}
              </p>
              <button type="button" className="link" onClick={signOut}>
                <LogOut size={16} />
                Sign out
              </button>
            </div>
          ) : overlay === 'Notifications' ? (
            admin ? (
              <Queue tasks={data?.tasks ?? []} />
            ) : member ? (
              <p className="empty">No new notifications.</p>
            ) : (
              <Claims
                claims={data?.claims.filter((c) => c.status === 'returned' || c.status === 'settled') ?? []}
              />
            )
          ) : overlay === 'Browse' || overlay === 'More' ? (
            <>
              <nav className="sheet-nav">
                {allowed
                  .filter(
                    (p) => overlay === 'More' || ['Donation', 'Expenses', 'Reports', 'Budget'].includes(p),
                  )
                  .map((p) => nav(p))}
                {overlay === 'More' && (
                  <button type="button" onClick={() => open('Profile')}>
                    <ShieldCheck />
                    Profile
                  </button>
                )}
              </nav>
              {overlay === 'More' && <InstallApp />}
            </>
          ) : overlay === 'Activity details' ? (
            detail && <Detail item={detail} />
          ) : member ? null : overlay === 'Create event' && admin ? (
            <EntryForm me={me} uid={uid} done={done} />
          ) : current?.status !== 'active' ? (
            <div className="setup">
              <p>New entries require an active event.</p>
              {admin && (
                <button type="button" className="link" onClick={() => go('Administration')}>
                  Manage events <ChevronRight size={16} />
                </button>
              )}
            </div>
          ) : overlay in menuSteps ? (
            <QuickMenu
              step={menuSteps[overlay as keyof typeof menuSteps]}
              open={open}
              admin={admin}
              go={go}
            />
          ) : overlay in contributions ? (
            <ContributionForm
              key={id + overlay}
              kind={contributions[overlay as keyof typeof contributions][0]}
              promise={contributions[overlay as keyof typeof contributions][1]}
              me={me}
              uid={uid}
              event={current}
              done={done}
            />
          ) : overlay === 'Cash handovers and deposits' ? (
            <TransferFlow
              key={id}
              me={me}
              uid={uid}
              current={current}
              custody={funding.custody}
              done={done}
            />
          ) : overlay === 'Reimbursement' || overlay === 'Vendor payment' ? (
            <ExpenseForm
              key={id + overlay}
              mode={overlay === 'Vendor payment' ? 'vendor' : admin ? 'own' : 'claim'}
              me={me}
              uid={uid}
              event={current}
              done={done}
            />
          ) : null}
        </Modal>
      )}
      {balance.data && (
        <FundsDrawers
          me={me}
          uid={uid}
          current={current}
          balance={balance.data}
          holders={holders.data ?? []}
          f={funding}
          view={fundView}
          setView={setFundView}
          done={done}
        />
      )}
      {toast && <Success text={toast} />}
    </div>
  );
}
