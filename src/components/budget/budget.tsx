'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Copy,
  History,
  Layers,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Search,
  Settings,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  type BudgetHistoryRow,
  type BudgetLine,
  budgetCommands,
  budgetData,
  commitments,
  isException,
  remaining,
  type Standing,
  standing,
  totalsOf,
} from '@/lib/data/budget';
import { expenseData } from '@/lib/data/expense';
import type { FinanceEvent, Profile } from '@/lib/data/home';
import { dateLabel, money } from '@/lib/finance';
import { Empty } from '../donation/donation';
import { Drawer } from '../donation/drawer';
import { fundingLabel } from '../expense/model';
import type { Navigate } from '../nav';
import { Dropdown } from '../select';
import { Amount, Modal, Success } from '../ui';
import { InlineAmount } from './amount';
import { AddChild, AddParent, CopyCategories, FinaliseBudget, RenameCategory, UnlockBudget } from './forms';
import {
  changeText,
  type Filter,
  filterGroups,
  type Group,
  groupLines,
  standingLabel,
  standingTone,
} from './model';

type Tab = 'overview' | 'categories' | 'manage';
type Action =
  | { type: 'parent' | 'finalise' | 'unlock' | 'copy' }
  | { type: 'child'; parent?: string }
  | { type: 'rename'; kind: 'parent' | 'child'; id: string; name: string };
const titles = {
  parent: 'Add parent category',
  child: 'Add child category',
  rename: 'Rename category',
  finalise: 'Finalise budget',
  unlock: 'Unlock budget',
  copy: 'Copy categories to a new event',
} as const;
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

function Bar({ actual, pending, plan }: { actual: number; pending: number; plan: number }) {
  const spent = plan > 0 ? Math.min(100, (100 * actual) / plan) : actual > 0 ? 100 : 0;
  const waiting = plan > 0 ? Math.min(100 - spent, (100 * pending) / plan) : 0;
  const label =
    plan > 0
      ? `${Math.round((100 * actual) / plan)}% of the allocation spent`
      : actual > 0
        ? 'Spending without an allocation'
        : 'No spending yet';
  return (
    <div
      className={`bd-bar${plan > 0 && actual > plan ? ' over' : plan === 0 && actual > 0 ? ' over' : ''}`}
      role="img"
      aria-label={label}
    >
      <span style={{ width: `${spent}%` }} />
      <span className="pending" style={{ width: `${waiting}%` }} />
    </div>
  );
}

export function BudgetModule({
  me,
  uid,
  current,
  events,
  go,
  selectEvent,
  start = 'overview',
}: {
  me: Profile;
  uid: string;
  current: FinanceEvent;
  events: FinanceEvent[];
  go: Navigate;
  selectEvent: (id: string, message: string) => void;
  start?: Tab;
}) {
  const admin = me.role === 'treasurer_admin';
  const id = current.event_id;
  const closed = current.status === 'closed';
  const locked = !!current.budget_locked_at;
  const editable = admin && !closed && !locked;
  const key = [uid, me.role, id];
  const qc = useQueryClient();
  const commands = useMemo(() => budgetCommands(), []);
  const [tab, setTab] = useState<Tab>(start);
  const [addMenu, setAddMenu] = useState(false);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!addMenu) return;
    const close = () => setAddMenu(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', key);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [addMenu]);
  const [q, setQ] = useState('');
  const [parent, setParent] = useState('all');
  const [filter, setFilter] = useState<Filter>('all');
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<string>();
  const [showHistory, setShowHistory] = useState(false);
  const [action, setAction] = useState<Action>();
  const [confirmation, setConfirmation] = useState('');
  const [toast, setToast] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const lines = useQuery({ queryKey: ['bd-lines', ...key], queryFn: () => budgetData.lines(id) });
  const parents = useQuery({ queryKey: ['bd-parents', ...key], queryFn: () => budgetData.parents(id) });
  const history = useQuery({ queryKey: ['bd-history', uid, me.role], queryFn: budgetData.history });
  const records = useQuery({
    queryKey: ['ex-records', ...key],
    queryFn: () => expenseData.records(id),
    enabled: !!detail,
  });
  const claims = useQuery({
    queryKey: ['ex-claims', ...key],
    queryFn: () => expenseData.claims(id),
    enabled: !!detail && admin,
  });
  const error = lines.error || parents.error;
  const all = lines.data ?? [];
  const t = totalsOf(all, admin);
  const groups = groupLines(parents.data ?? [], all);
  const shown = filterGroups(groups, { q, parent, filter, treasurer: admin });

  // Moving to another event discards filters and any open detail.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the event changes
  useEffect(() => {
    setQ('');
    setParent('all');
    setFilter('all');
    setFolded(new Set());
    setExpanded(new Set());
    setDetail(undefined);
    setShowHistory(false);
  }, [id]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (tab === 'manage' && !admin) setTab('overview');
  }, [tab, admin]);

  const notify = (text: string) => {
    setToast(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(''), 3200);
  };
  const jump = (next: Tab, f: Filter = 'all', p = 'all') => {
    setTab(next);
    setQ('');
    setFilter(f);
    setParent(p);
    setFolded(new Set());
  };
  // The only write path for allocations: one controlled command, then authoritative values are reloaded.
  const saveAllocation = (child: BudgetLine) => async (paise: number | null) => {
    await commands.setAllocation(child.child_category_id, paise);
    await qc.invalidateQueries();
    notify('Planned amount updated');
  };
  const finish = (message: string, eventId?: string) => {
    setConfirmation(message);
    void qc.invalidateQueries();
    // The new draft becomes the selected event and opens in Manage budget.
    if (eventId) selectEvent(eventId, message);
  };
  const close = () => {
    setAction(undefined);
    setConfirmation('');
  };

  const view = (l: BudgetLine): Standing | undefined => {
    const s = standing(l, admin);
    return admin || !isException(s) ? s : undefined;
  };
  const statusChip = (l: BudgetLine) => {
    const s = view(l);
    return s ? <span className={`dn-status ${standingTone(s)}`}>{standingLabel[s]}</span> : null;
  };
  const rem = (l: BudgetLine) => remaining(l, admin);
  const remText = (l: BudgetLine) => {
    const r = rem(l);
    return r === null ? '—' : money(r);
  };
  const remClass = (l: BudgetLine) => {
    const r = rem(l);
    return r === null ? 'bd-dash' : r < 0 ? 'negative' : '';
  };
  const amount = (l: BudgetLine) => (
    <InlineAmount
      name={l.child_name}
      value={l.allocation_paise}
      editable={editable}
      save={saveAllocation(l)}
    />
  );

  const row = (l: BudgetLine, manage: boolean) => (
    <div className={`bd-grid bd-row${admin ? '' : ' read'}`} key={l.child_category_id}>
      <button type="button" className="bd-name" onClick={() => setDetail(l.child_category_id)}>
        <span>{l.child_name}</span>
        {statusChip(l)}
      </button>
      <div className="bd-data">
        <span>Planned</span>
        {amount(l)}
      </div>
      <div className="bd-data">
        <span>Actual expenses</span>
        <strong>{money(l.actual_paise)}</strong>
      </div>
      {admin && (
        <div className="bd-data">
          <span>Pending claims</span>
          <strong>{money(commitments(l))}</strong>
        </div>
      )}
      <div className="bd-data">
        <span>Remaining</span>
        <strong className={remClass(l)}>{remText(l)}</strong>
      </div>
      <div className="bd-row-action">
        {manage && editable ? (
          <button
            type="button"
            className="bd-icon"
            aria-label={`Rename ${l.child_name}`}
            onClick={() =>
              setAction({ type: 'rename', kind: 'child', id: l.child_category_id, name: l.child_name })
            }
          >
            <Settings />
          </button>
        ) : (
          <button
            type="button"
            className="bd-icon"
            aria-label={`Open details for ${l.child_name}`}
            onClick={() => setDetail(l.child_category_id)}
          >
            <ChevronRight />
          </button>
        )}
      </div>
    </div>
  );

  const groupPanel = (g: Group, manage: boolean) => {
    const open = !folded.has(g.id);
    const gt = totalsOf(g.children, admin);
    return (
      <section className="bd-panel" key={g.id}>
        <div className="bd-group-head">
          <button
            type="button"
            className="bd-group-toggle"
            aria-expanded={open}
            onClick={() =>
              setFolded((prev) => {
                const next = new Set(prev);
                if (next.has(g.id)) next.delete(g.id);
                else next.add(g.id);
                return next;
              })
            }
          >
            <span className="bd-tile">
              <Layers />
            </span>
            <span className="bd-group-text">
              <b>{g.name}</b>
              <small>
                {g.children.length} child {g.children.length === 1 ? 'category' : 'categories'} ·{' '}
                {gt.hasAllocation ? money(gt.plan) : 'No allocation'} planned
              </small>
            </span>
            <ChevronDown />
          </button>
          {manage && editable && (
            <span className="bd-group-actions">
              <button
                type="button"
                className="bd-icon"
                aria-label={`Rename ${g.name}`}
                onClick={() => setAction({ type: 'rename', kind: 'parent', id: g.id, name: g.name })}
              >
                <Pencil />
              </button>
              <button
                type="button"
                className="bd-icon"
                aria-label={`Add a child category to ${g.name}`}
                onClick={() => setAction({ type: 'child', parent: g.id })}
              >
                <Plus />
              </button>
            </span>
          )}
        </div>
        <div className={`bd-collapse${open ? '' : ' collapsed'}`}>
          <div inert={!open}>
            <div className={`bd-grid bd-columns${admin ? '' : ' read'}`} aria-hidden="true">
              <span>Child category</span>
              <span>Planned</span>
              <span>Actual expenses</span>
              {admin && <span>Pending claims</span>}
              <span>Remaining</span>
              <span />
            </div>
            {g.children.map((c) => row(c, manage))}
            {!g.children.length && <p className="bd-muted bd-pad">No child categories yet.</p>}
          </div>
        </div>
      </section>
    );
  };

  const clear = () => {
    setQ('');
    setFilter('all');
    setParent('all');
  };
  const toolbar = (
    <div className="dn-toolbar bd-toolbar">
      <label className="dn-search">
        <Search />
        <input
          type="search"
          aria-label="Search categories"
          placeholder="Search categories"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      <div className="dn-filters">
        <Dropdown
          aria-label="Filter by parent category"
          value={parent}
          onChange={(e) => setParent(e.target.value)}
        >
          <option value="all">All parent categories</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </Dropdown>
        <Dropdown
          aria-label="Filter by allocation status"
          value={filter}
          onChange={(e) => setFilter(e.target.value as Filter)}
        >
          <option value="all">All statuses</option>
          <option value="allocated">Allocated</option>
          <option value="blank">No allocation</option>
          <option value="zero">Zero allocation</option>
          {admin && (
            <>
              <option value="over">Over budget</option>
              <option value="unbudgeted">Unbudgeted expense</option>
              <option value="risk">At risk</option>
              <option value="exceptions">All exceptions</option>
            </>
          )}
        </Dropdown>
      </div>
    </div>
  );
  const list = (manage: boolean) =>
    shown.length ? (
      shown.map((g) => groupPanel(g, manage))
    ) : groups.length ? (
      <Empty
        title="No matching categories"
        text="Try a different search or filter."
        action={{ label: 'Clear filters', run: clear }}
      />
    ) : (
      <Empty
        title="No budget categories yet"
        text="Create a parent category and its child categories to start planning."
        action={
          admin && editable
            ? { label: 'Add parent category', run: () => setAction({ type: 'parent' }) }
            : undefined
        }
      />
    );

  const overview = () => {
    const none = !groups.length;
    return (
      <>
        <section className={`funds dn-hero bd-hero${admin ? '' : ' two'}`}>
          <div className="headline">
            <div>
              <div className="fund-title">
                <Layers /> Total planned budget
                <span className="bd-state">
                  {closed ? 'Closed · read-only' : locked ? 'Finalised' : 'Editable'}
                </span>
              </div>
              <Amount animate value={t.plan} />
            </div>
          </div>
          <Bar actual={t.actual} pending={t.pending} plan={t.plan} />
          <div className="bd-hero-caption">
            <span className="bd-legend">
              <span>
                <i className="bd-dot" /> Actual expenses
              </span>
              {admin && (
                <span>
                  <i className="bd-dot pending" /> Pending claims
                </span>
              )}
            </span>
            <span>{t.plan > 0 ? `${Math.round((100 * t.actual) / t.plan)}% spent` : 'No allocation'}</span>
          </div>
          <div className="split">
            <div>
              <span>Actual expenses</span>
              <Amount value={t.actual} />
            </div>
            {admin && (
              <div>
                <span>Pending claims</span>
                <Amount value={t.pending} />
              </div>
            )}
            <div>
              <span>{admin ? 'Remaining after pending' : 'Remaining after spending'}</span>
              <Amount value={t.remaining} />
            </div>
          </div>
        </section>
        <p className="bd-footnote">
          Budget remaining is what is left of the plan. It is not the cash available to the committee; see
          Available to Spend on Home.
        </p>
        {admin && !none && (
          <>
            <section className="metrics dn-metrics bd-summary" aria-label="Budget exceptions">
              <button type="button" className="metric warn" onClick={() => jump('categories', 'over')}>
                <span className="metric-label">
                  <span className="metric-icon">
                    <TriangleAlert />
                  </span>
                  Overspent categories
                </span>
                <Amount value={t.overspent} />
                <small>{t.overspentCount} above allocation</small>
              </button>
              <button type="button" className="metric warn" onClick={() => jump('categories', 'unbudgeted')}>
                <span className="metric-label">
                  <span className="metric-icon">
                    <CircleAlert />
                  </span>
                  Unbudgeted expenses
                </span>
                <Amount value={t.unbudgeted} />
                <small>{t.unbudgetedCount} without an allocation</small>
              </button>
            </section>
            {t.exceptionCount > 0 && (
              <div className="dn-attention">
                <span className="tile">
                  <TriangleAlert />
                </span>
                <div>
                  <b>
                    {t.exceptionCount} {t.exceptionCount === 1 ? 'category needs' : 'categories need'}{' '}
                    attention
                  </b>
                  <small>Overspent, unbudgeted or at risk once submitted claims are settled.</small>
                </div>
                <button type="button" className="primary" onClick={() => jump('categories', 'exceptions')}>
                  Review <ArrowRight />
                </button>
              </div>
            )}
          </>
        )}
        <header className="section-head">
          <h2>Budget by parent category</h2>
          {!none && (
            <button type="button" className="action-link" onClick={() => jump('categories')}>
              View all <ArrowRight />
            </button>
          )}
        </header>
        {none ? (
          <Empty
            title="No budget categories yet"
            text="Create a parent category and its child categories to start planning."
            action={admin && editable ? { label: 'Manage budget', run: () => jump('manage') } : undefined}
          />
        ) : (
          <div className="bd-layout">
            {groups.map((g) => {
              const gt = totalsOf(g.children, admin);
              const open = expanded.has(g.id);
              return (
                <article className="bd-parent" key={g.id}>
                  <button
                    type="button"
                    className="bd-parent-summary"
                    onClick={() => jump('categories', 'all', g.id)}
                  >
                    <span className="bd-parent-head">
                      <span className="bd-tile">
                        <Layers />
                      </span>
                      <span className="bd-group-text">
                        <b>{g.name}</b>
                        <small>
                          {g.children.length} child {g.children.length === 1 ? 'category' : 'categories'}
                        </small>
                      </span>
                      <ChevronRight />
                    </span>
                    <span className="bd-pair">
                      <span>
                        <small>Planned</small>
                        <strong>{gt.hasAllocation ? money(gt.plan) : '—'}</strong>
                      </span>
                      <span>
                        <small>Actual expenses</small>
                        <strong>{money(gt.actual)}</strong>
                      </span>
                    </span>
                    <Bar actual={gt.actual} pending={gt.pending} plan={gt.plan} />
                    <span className="bd-card-bottom">
                      <span>
                        {gt.plan > 0
                          ? `${Math.round((100 * gt.actual) / gt.plan)}% spent`
                          : 'No positive allocation'}
                      </span>
                      {admin && gt.exceptionCount > 0 ? (
                        <span className="dn-status amber">
                          {gt.exceptionCount} {gt.exceptionCount === 1 ? 'exception' : 'exceptions'}
                        </span>
                      ) : (
                        <span>
                          {gt.hasAllocation
                            ? `${money(gt.plan - gt.actual)} after spending`
                            : 'No allocation'}
                        </span>
                      )}
                    </span>
                  </button>
                  {g.children.length > 0 && (
                    <details
                      className="bd-allocs"
                      open={open}
                      onToggle={(e) => {
                        const isOpen = e.currentTarget.open;
                        setExpanded((prev) => {
                          if (prev.has(g.id) === isOpen) return prev;
                          const next = new Set(prev);
                          if (isOpen) next.add(g.id);
                          else next.delete(g.id);
                          return next;
                        });
                      }}
                    >
                      <summary>Child allocations</summary>
                      {g.children.map((c) => (
                        <div className="bd-alloc-line" key={c.child_category_id}>
                          <span>{c.child_name}</span>
                          {amount(c)}
                        </div>
                      ))}
                    </details>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </>
    );
  };

  const manage = () => (
    <>
      <div className="bd-lockbar">
        <span className="bd-tile">{closed || locked ? <Lock /> : <LockOpen />}</span>
        <div>
          <b>{closed ? 'Closed event' : locked ? 'Budget finalised' : 'Budget is editable'}</b>
          <small>
            {closed
              ? 'A closed event’s budget is read-only and cannot be unlocked.'
              : locked
                ? 'Unlock it with a reason to change categories or allocations.'
                : 'Add categories and set planned amounts. Use the pencil beside any amount.'}
          </small>
        </div>
        {!closed && (
          <button
            type="button"
            className="primary"
            onClick={() => setAction({ type: locked ? 'unlock' : 'finalise' })}
            disabled={!locked && !groups.length}
          >
            {locked ? <LockOpen /> : <Lock />}
            {locked ? 'Unlock budget' : 'Finalise budget'}
          </button>
        )}
      </div>
      <div className="bd-actions">
        {editable && (
          <>
            <button type="button" className="primary bd-desk" onClick={() => setAction({ type: 'parent' })}>
              <Plus />
              Add parent category
            </button>
            <button
              type="button"
              className="secondary bd-desk"
              disabled={!groups.length}
              onClick={() => setAction({ type: 'child' })}
            >
              <Plus />
              Add child category
            </button>
            <div className="bd-add bd-mob">
              <button
                ref={addRef}
                type="button"
                className="primary"
                aria-expanded={addMenu}
                aria-haspopup="true"
                aria-controls="bd-add-menu"
                onClick={() => {
                  setAnchor(addRef.current?.getBoundingClientRect() ?? null);
                  setAddMenu((v) => !v);
                }}
              >
                <Plus />
                Add category
                <ChevronDown className="bd-chev" />
              </button>
            </div>
          </>
        )}
        <button type="button" className="secondary" onClick={() => setAction({ type: 'copy' })}>
          <Copy />
          <span className="bd-desk-text">Copy categories to new event</span>
          <span className="bd-mob-text">Copy Categories</span>
        </button>
        <button type="button" className="secondary" onClick={() => setShowHistory(true)}>
          <History />
          Budget history
        </button>
      </div>
      {editable &&
        addMenu &&
        anchor &&
        createPortal(
          <>
            <div className="bd-scrim" aria-hidden="true" onClick={() => setAddMenu(false)} />
            <div className="bd-float" style={{ top: anchor.top, left: anchor.left }}>
              <button
                type="button"
                className="primary bd-float-trigger"
                style={{ height: anchor.height, minWidth: anchor.width }}
                aria-expanded="true"
                aria-controls="bd-add-menu"
                onClick={() => setAddMenu(false)}
              >
                <Plus />
                Add category
                <ChevronDown className="bd-chev" />
              </button>
              <div className="bd-pop" id="bd-add-menu">
                <button
                  type="button"
                  onClick={() => {
                    setAddMenu(false);
                    setAction({ type: 'parent' });
                  }}
                >
                  <Plus />
                  Add parent category
                </button>
                <button
                  type="button"
                  disabled={!groups.length}
                  onClick={() => {
                    setAddMenu(false);
                    setAction({ type: 'child' });
                  }}
                >
                  <Plus />
                  Add child category
                </button>
              </div>
            </div>
          </>,
          document.body,
        )}
      {toolbar}
      <p className="bd-muted bd-hint">
        Blank means no allocation. ₹0 is an explicit zero budget. Remaining includes submitted claims.
      </p>
      {list(true)}
    </>
  );

  // ---- detail
  const selected = all.find((l) => l.child_category_id === detail);
  const entityName = (entity: string) =>
    all.find((l) => l.child_category_id === entity)?.child_name ??
    parents.data?.find((p) => p.parent_category_id === entity)?.parent_name;
  const timeline = (rows: BudgetHistoryRow[], withName: boolean) =>
    rows.length ? (
      <ol className="dn-timeline">
        {rows.map((h) => (
          <li key={h.id}>
            <b>
              {changeText(h)}
              {withName && entityName(h.entity_id) && h.action !== 'category_renamed'
                ? ` · ${entityName(h.entity_id)}`
                : ''}
            </b>
            <span>
              {when(h.changed_at)}
              {h.actor_name && ` · ${h.actor_name}`}
              {h.reason && ` · ${h.reason}`}
            </span>
          </li>
        ))}
      </ol>
    ) : (
      <p className="bd-muted">No budget changes are visible to your account.</p>
    );
  const eventHistory = (history.data ?? []).filter((h) => h.event_id === id);

  const detailBody = (l: BudgetLine) => {
    const s = view(l);
    const exps = (records.data ?? []).filter(
      (r) => r.budget_child_category_id === l.child_category_id && r.is_effective,
    );
    const waiting = (claims.data ?? []).filter(
      (c) => c.budget_child_category_id === l.child_category_id && c.status === 'submitted',
    );
    const note =
      l.allocation_paise === null
        ? 'No budget allocation has been set. Spending is still allowed and is reported as unbudgeted.'
        : l.allocation_paise === 0
          ? 'An explicit zero allocation is set.'
          : admin
            ? 'Remaining subtracts confirmed expenses and submitted claims awaiting settlement.'
            : 'Remaining subtracts confirmed expenses from the planned amount.';
    return (
      <>
        <div className="dn-hero-card">
          <span>Planned amount</span>
          <div className="bd-big">{amount(l)}</div>
          {s && <span className={`dn-status ${standingTone(s)}`}>{standingLabel[s]}</span>}
          <Bar actual={l.actual_paise} pending={commitments(l)} plan={l.allocation_paise ?? 0} />
        </div>
        <div className="bd-detail-grid">
          <div>
            <span>Actual expenses</span>
            <b>{money(l.actual_paise)}</b>
          </div>
          {admin && (
            <div>
              <span>Pending claims</span>
              <b>{money(commitments(l))}</b>
            </div>
          )}
          <div>
            <span>{admin ? 'Remaining after pending' : 'Remaining'}</span>
            <b className={remClass(l)}>{remText(l)}</b>
          </div>
        </div>
        <div className="dn-info" role="note">
          <CircleAlert />
          <span>{note}</span>
        </div>
        <section className="dn-block">
          <h3>Confirmed expenses</h3>
          {records.isPending ? (
            <p className="bd-muted">Loading expenses…</p>
          ) : exps.length ? (
            exps.map((r) => (
              <button type="button" className="bd-line" key={r.expense_id} onClick={() => go('Expenses')}>
                <span>
                  <b>{r.vendor_name}</b>
                  <small>
                    {dateLabel(r.paid_on)} · {fundingLabel(r.funding_class, r.funding_source, admin)}
                  </small>
                </span>
                <strong>{money(r.amount_paise)}</strong>
                <ChevronRight />
              </button>
            ))
          ) : (
            <p className="bd-muted">No confirmed expenses.</p>
          )}
        </section>
        {admin && (
          <section className="dn-block">
            <h3>Pending reimbursements</h3>
            {claims.isPending ? (
              <p className="bd-muted">Loading claims…</p>
            ) : waiting.length ? (
              waiting.map((c) => (
                <button type="button" className="bd-line" key={c.claim_id} onClick={() => go('Expenses')}>
                  <span>
                    <b>{c.submitted_by_name}</b>
                    <small>{c.vendor_name} · awaiting settlement</small>
                  </span>
                  <strong>{money(c.claimed_amount_paise)}</strong>
                  <ChevronRight />
                </button>
              ))
            ) : (
              <p className="bd-muted">No claims awaiting settlement.</p>
            )}
          </section>
        )}
        <section className="dn-block">
          <h3>Budget history</h3>
          {history.isPending ? (
            <p className="bd-muted">Loading history…</p>
          ) : (
            timeline(
              (history.data ?? []).filter((h) => h.entity_id === l.child_category_id),
              false,
            )
          )}
        </section>
      </>
    );
  };

  const tabs: [Tab, string][] = [
    ['overview', 'Overview'],
    ['categories', 'Categories'],
    ...(admin ? ([['manage', 'Manage budget']] as [Tab, string][]) : []),
  ];
  const parentChoices = groups.map((g) => ({ id: g.id, name: g.name }));
  return (
    <div className="dn bd">
      <div className="bd-heading">
        {locked && !closed && current.status !== 'draft' && (
          <span className="dn-status amber">Finalised</span>
        )}
        <button
          type="button"
          className="bd-icon"
          aria-label="Budget history"
          onClick={() => setShowHistory(true)}
        >
          <History />
        </button>
      </div>
      {closed && (
        <div className="dn-closed">
          <Lock /> This event is closed. Its budget is read-only.
        </div>
      )}
      <div className="dn-tabs" role="tablist" aria-label="Budget views">
        {tabs.map(([value, label]) => (
          <button
            type="button"
            role="tab"
            key={value}
            aria-selected={tab === value}
            onClick={() => jump(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {error ? (
        <div role="alert" className="bd-error">
          <p>{error.message}</p>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              void lines.refetch();
              void parents.refetch();
            }}
          >
            Try again
          </button>
        </div>
      ) : lines.isPending || parents.isPending ? (
        <div className="skeleton" role="status">
          Loading budget…
        </div>
      ) : (
        <div className="dn-view" key={tab}>
          {tab === 'overview' ? (
            overview()
          ) : tab === 'categories' ? (
            <>
              {toolbar}
              {list(false)}
            </>
          ) : (
            manage()
          )}
        </div>
      )}
      {selected && (
        <Drawer
          title={selected.child_name}
          subtitle={`${selected.parent_name} · ${current.event_name}`}
          onClose={() => setDetail(undefined)}
        >
          {detailBody(selected)}
        </Drawer>
      )}
      {showHistory && (
        <Drawer
          title="Budget history"
          subtitle={`${current.event_name} · FY ${current.year_number}`}
          onClose={() => setShowHistory(false)}
        >
          {history.isPending ? <p className="bd-muted">Loading history…</p> : timeline(eventHistory, true)}
        </Drawer>
      )}
      {(action || confirmation) && (
        <Modal title={action ? titles[action.type] : ''} confirmation={confirmation} onClose={close}>
          {action?.type === 'parent' ? (
            <AddParent event={current} commands={commands} done={finish} />
          ) : action?.type === 'child' ? (
            <AddChild parents={parentChoices} initial={action.parent} commands={commands} done={finish} />
          ) : action?.type === 'rename' ? (
            <RenameCategory
              kind={action.kind}
              id={action.id}
              current={action.name}
              commands={commands}
              done={finish}
            />
          ) : action?.type === 'finalise' ? (
            <FinaliseBudget
              event={current}
              plan={t.plan}
              count={t.children}
              blank={t.blank}
              commands={commands}
              done={finish}
            />
          ) : action?.type === 'unlock' ? (
            <UnlockBudget event={current} commands={commands} done={finish} />
          ) : action?.type === 'copy' ? (
            <CopyCategories
              event={current}
              events={events}
              uid={uid}
              role={me.role}
              commands={commands}
              done={finish}
            />
          ) : null}
        </Modal>
      )}
      {toast && <Success text={toast} />}
    </div>
  );
}
