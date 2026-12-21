'use client';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  Clock,
  HandHeart,
  Handshake,
  Layers,
  ListChecks,
  Lock,
  type LucideIcon,
  Paperclip,
  ReceiptText,
  Search,
  ShieldCheck,
  Store,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { budgetData, remaining, standing } from '@/lib/data/budget';
import { donationData } from '@/lib/data/donation';
import { expenseData } from '@/lib/data/expense';
import type { Activity, FinanceEvent, Profile, Task } from '@/lib/data/home';
import { dateLabel, money } from '@/lib/finance';
import { standingLabel, standingTone } from '../budget/model';
import { DonationModule, Empty } from '../donation/donation';
import { Drawer } from '../donation/drawer';
import { ExpenseModule } from '../expense/expense';
import type { Navigate, Open } from '../nav';
import { Dropdown } from '../select';
import {
  budgetExceptions,
  claimItems,
  type Exception,
  evidenceExceptions,
  filterItems,
  type Item,
  type Kind,
  kindName,
  outcomeLabel,
  outcomeTone,
  paymentItems,
  type SortKey,
  type Tab,
  type Target,
  vendorItems,
  waiting,
  waitLabel,
} from './model';

const icons: Record<Kind, LucideIcon> = {
  claim: ReceiptText,
  donation: HandHeart,
  sponsorship: Handshake,
  vendor: Store,
};
const kindTone: Record<Kind, string> = { claim: 'amber', donation: '', sponsorship: 'violet', vendor: 'red' };
const day = (stamp: string) => dateLabel(stamp.slice(0, 10));

/** Counts up to the value; shows it at once when the user prefers reduced motion. */
function Counter({ value }: { value: number }) {
  const [n, set] = useState(value);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || value === 0) {
      set(value);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const tick = (time: number) => {
      const t = Math.min(1, (time - start) / 550);
      set(Math.round(value * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <>
      <span aria-hidden="true">{n}</span>
      <span className="sr">{value}</span>
    </>
  );
}

type Props = {
  me: Profile;
  uid: string;
  current: FinanceEvent;
  tasks: Task[];
  activity: Activity[];
  open: Open;
  go: Navigate;
};

export function ActionCentre({ me, uid, current, tasks, activity, open, go }: Props) {
  const admin = me.role === 'treasurer_admin';
  const active = current.status === 'active';
  const id = current.event_id;
  const key = [uid, me.role, id];
  const [tab, setTab] = useState<Tab>(admin ? 'pending' : 'returned');
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<SortKey>('oldest');
  const [review, setReview] = useState<Target>();
  const [budgetLine, setBudgetLine] = useState<string>();
  const claims = useQuery({ queryKey: ['ex-claims', ...key], queryFn: () => expenseData.claims(id) });
  const records = useQuery({ queryKey: ['ex-records', ...key], queryFn: () => expenseData.records(id) });
  const donations = useQuery({
    queryKey: ['dn-payments', ...key, 'donation'],
    queryFn: () => donationData.payments(id, 'donation'),
  });
  const sponsorships = useQuery({
    queryKey: ['dn-payments', ...key, 'sponsorship'],
    queryFn: () => donationData.payments(id, 'sponsorship'),
  });
  const lines = useQuery({
    queryKey: ['bd-lines', ...key],
    queryFn: () => budgetData.lines(id),
    enabled: admin,
  });
  const error = claims.error || records.error || donations.error || sponsorships.error || lines.error;
  const loading = claims.isPending || records.isPending || donations.isPending || sponsorships.isPending;

  const all = useMemo(
    () => [
      ...claimItems(claims.data ?? []),
      ...paymentItems(donations.data ?? [], 'donation', admin),
      ...paymentItems(sponsorships.data ?? [], 'sponsorship', admin),
      ...vendorItems(records.data ?? [], admin),
    ],
    [claims.data, donations.data, sponsorships.data, records.data, admin],
  );
  const pending = all.filter((i) => i.outcome === 'pending');
  const returned = all.filter((i) => i.outcome === 'returned');
  const done = all.filter(
    (i) => i.outcome === 'settled' || i.outcome === 'confirmed' || i.outcome === 'rejected',
  );
  const exceptions: Exception[] = useMemo(
    () =>
      admin && active
        ? [
            ...budgetExceptions(lines.data ?? []),
            ...evidenceExceptions(tasks, records.data ?? [], donations.data ?? [], sponsorships.data ?? []),
          ]
        : [],
    [admin, active, lines.data, tasks, records.data, donations.data, sponsorships.data],
  );

  const pickTab = (next: Tab) => {
    setTab(next);
    setKind('all');
    setQ('');
    setSort(next === 'history' ? 'newest' : 'oldest');
  };
  const byKind = (k: Kind) => pending.filter((i) => i.kind === k).length;
  const source =
    tab === 'pending'
      ? pending
      : tab === 'returned'
        ? returned
        : tab === 'history'
          ? admin
            ? [...done, ...returned]
            : done
          : [];
  const rows = filterItems(source, { kind, q, sort });
  const oldest = pending.length ? Math.max(...pending.map((i) => waiting(i.since))) : 0;

  const tabs: [Tab, string, number][] = admin
    ? [
        ['pending', 'Pending actions', pending.length],
        ['exceptions', 'Exceptions', exceptions.length],
        ['history', 'History', 0],
      ]
    : [
        ['returned', 'Needs correction', returned.length],
        ['pending', 'Awaiting review', pending.length],
        ['history', 'History', 0],
      ];

  const hero = () => {
    if (!active)
      return (
        <div className="dn-closed">
          <Lock /> This event is closed. Review the historical outcomes below.
        </div>
      );
    const count = admin ? pending.length : returned.length;
    return (
      <section className="funds dn-hero ac-hero">
        <div>
          <div className="fund-title">
            {admin ? <ListChecks /> : <ClipboardList />}
            {admin ? 'Pending actions' : 'Needs your attention'}
          </div>
          <strong className="ac-count">
            <Counter value={count} />
          </strong>
          <p className="ac-hero-sub">
            {admin
              ? 'Review submitted records and verify payments.'
              : count
                ? 'Correct and resubmit returned claims.'
                : 'You are up to date with corrections.'}
          </p>
        </div>
        <div className="ac-hero-stats">
          <div>
            <span>
              <Clock /> {admin ? 'Oldest pending' : 'Awaiting Treasurer'}
            </span>
            <b>
              {admin ? (pending.length ? `${oldest} ${oldest === 1 ? 'day' : 'days'}` : '—') : pending.length}
            </b>
          </div>
          <div>
            <span>
              {admin ? <TriangleAlert /> : <CircleCheck />} {admin ? 'Exceptions' : 'Confirmed / settled'}
            </span>
            <b>
              {admin
                ? exceptions.length
                : done.filter((i) => i.outcome === 'settled' || i.outcome === 'confirmed').length}
            </b>
          </div>
        </div>
      </section>
    );
  };

  const cards = () => {
    if (!active) return null;
    const entries: [Kind, string, string][] = [
      ['claim', admin ? 'Reimbursements' : 'Claims awaiting review', 'Awaiting settlement'],
      ['donation', 'Donations', 'Awaiting verification'],
      ['sponsorship', 'Sponsorships', 'Awaiting verification'],
      ['vendor', 'Vendor payments', 'Awaiting verification'],
    ];
    return (
      <section className="ac-cards" aria-label="Pending by type">
        {entries.map(([k, label, note], i) => {
          const Icon = icons[k];
          return (
            <button
              type="button"
              key={k}
              className="metric ac-card"
              style={{ animationDelay: `${i * 55}ms` }}
              aria-pressed={tab === 'pending' && kind === k}
              onClick={() => {
                setTab('pending');
                setQ('');
                setSort('oldest');
                setKind(tab === 'pending' && kind === k ? 'all' : k);
              }}
            >
              <span className={`ac-icon ${kindTone[k]}`}>
                <Icon />
              </span>
              <ArrowUpRight className="ac-arrow" />
              <span className="ac-card-label">{label}</span>
              <strong>
                <Counter value={byKind(k)} />
              </strong>
              <small>{note}</small>
            </button>
          );
        })}
      </section>
    );
  };

  const toolbar = (kinds: Kind[]) => (
    <div className="dn-toolbar ex-toolbar ac-tools">
      <label className="dn-search">
        <Search />
        <input
          type="search"
          aria-label="Search tasks"
          placeholder="Search names, categories or references"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      {kinds.length > 0 && (
        <div className="dn-filters">
          <Dropdown
            aria-label="Filter by task type"
            value={kind}
            onChange={(e) => setKind(e.target.value as Kind | 'all')}
          >
            <option value="all">All types</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {kindName[k][1]}
              </option>
            ))}
          </Dropdown>
          <Dropdown aria-label="Sort tasks" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="oldest">Oldest first</option>
            <option value="newest">Newest first</option>
            <option value="highest">Highest amount</option>
          </Dropdown>
        </div>
      )}
    </div>
  );

  const row = (i: Item, index: number) => {
    const Icon = icons[i.kind];
    const isOpen = i.outcome === 'pending';
    const days = waiting(i.since);
    return (
      <button
        type="button"
        key={i.key}
        className="ac-row"
        style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}
        onClick={() => setReview(i.target)}
        aria-label={`${kindName[i.kind][0]}, ${i.who}, ${money(i.amount)}, ${outcomeLabel(i, me.role)}`}
      >
        <span className="ac-person">
          <span className={`ac-icon ${kindTone[i.kind]}`}>
            <Icon />
          </span>
          <span>
            <b>{i.who}</b>
            {i.sub && <small>{i.sub}</small>}
          </span>
        </span>
        <span className="ac-cell">
          <i className="ac-label">Type / category</i>
          <b>{kindName[i.kind][0]}</b>
          <small>{i.category}</small>
        </span>
        <span className="ac-cell">
          <i className="ac-label">Status</i>
          <span className={`dn-status ${outcomeTone(i.outcome)}`}>{outcomeLabel(i, me.role)}</span>
          {admin && isOpen && i.kind === 'claim' && (
            <small>{i.approval ? 'Explicit approval' : 'Auto eligible'}</small>
          )}
          {i.reason && (i.outcome === 'returned' || i.outcome === 'rejected') && (
            <small className="ac-reason">{i.reason}</small>
          )}
        </span>
        <span className="ac-cell">
          <i className="ac-label">{isOpen ? 'Waiting' : 'Updated'}</i>
          <b>{day(isOpen ? i.since : i.changed)}</b>
          {isOpen && <small className={days >= 3 ? 'ac-due' : ''}>{waitLabel(days)}</small>}
        </span>
        <span className="ac-amount">
          <i className="ac-label">Amount</i>
          {money(i.amount)}
        </span>
        <ChevronRight className="ac-open" />
      </button>
    );
  };

  const exceptionRow = (x: Exception, index: number) => {
    const style = { animationDelay: `${Math.min(index, 8) * 35}ms` };
    if (x.type === 'budget') {
      const l = x.line;
      return (
        <button
          type="button"
          key={x.key}
          className="ac-row"
          style={style}
          onClick={() => setBudgetLine(l.child_category_id)}
        >
          <span className="ac-person">
            <span className="ac-icon amber">
              <Layers />
            </span>
            <span>
              <b>{l.child_name}</b>
              <small>{l.parent_name}</small>
            </span>
          </span>
          <span className="ac-cell">
            <i className="ac-label">Type / category</i>
            <b>Budget exception</b>
            <small>
              {l.parent_name} → {l.child_name}
            </small>
          </span>
          <span className="ac-cell">
            <i className="ac-label">Status</i>
            <span className={`dn-status ${standingTone(x.state)}`}>{standingLabel[x.state]}</span>
          </span>
          <span className="ac-cell">
            <i className="ac-label">Planned</i>
            <b>{l.allocation_paise === null ? 'No allocation' : money(l.allocation_paise)}</b>
          </span>
          <span className="ac-amount">
            <i className="ac-label">Actual expenses</i>
            {money(l.actual_paise)}
          </span>
          <ChevronRight className="ac-open" />
        </button>
      );
    }
    return (
      <button
        type="button"
        key={x.key}
        className="ac-row"
        style={style}
        disabled={!x.target}
        onClick={() => x.target && setReview(x.target)}
      >
        <span className="ac-person">
          <span className="ac-icon amber">
            <Paperclip />
          </span>
          <span>
            <b>{x.who}</b>
            <small>{x.task.detail}</small>
          </span>
        </span>
        <span className="ac-cell">
          <i className="ac-label">Type / category</i>
          <b>Evidence exception</b>
          <small>{x.category}</small>
        </span>
        <span className="ac-cell">
          <i className="ac-label">Status</i>
          <span className="dn-status amber">Evidence exception</span>
        </span>
        <span className="ac-cell">
          <i className="ac-label">Recorded</i>
          <b>{x.task.item_date ? dateLabel(x.task.item_date) : '—'}</b>
        </span>
        <span className="ac-amount">
          <i className="ac-label">Amount</i>
          {money(x.amount)}
        </span>
        <ChevronRight className="ac-open" />
      </button>
    );
  };

  const list = () => {
    if (tab === 'exceptions') {
      const needle = q.trim().toLowerCase();
      const shown = exceptions.filter(
        (x) =>
          !needle ||
          (x.type === 'budget'
            ? `${x.line.parent_name} ${x.line.child_name} ${standingLabel[x.state]}`
            : `${x.who} ${x.task.detail} ${x.category}`
          )
            .toLowerCase()
            .includes(needle),
      );
      return shown.length ? (
        <div className="ac-queue">
          <div className="ac-row ac-heads">
            <span>Category / record</span>
            <span>Type</span>
            <span>Status</span>
            <span>Planned / recorded</span>
            <span className="ac-amount">Actual / amount</span>
            <span />
          </div>
          {shown.map(exceptionRow)}
        </div>
      ) : (
        <Empty
          title={needle ? 'No matching exceptions' : 'No exceptions to review'}
          text={
            needle
              ? 'Try a different search.'
              : 'Overspent, unbudgeted, at-risk categories and evidence exceptions will appear here.'
          }
        />
      );
    }
    return rows.length ? (
      <div className="ac-queue">
        <div className="ac-row ac-heads">
          <span>Person / vendor</span>
          <span>Type / category</span>
          <span>Status</span>
          <span>{tab === 'pending' ? 'Waiting' : 'Updated'}</span>
          <span className="ac-amount">Amount</span>
          <span />
        </div>
        {rows.map(row)}
      </div>
    ) : (
      <Empty
        title={
          q || kind !== 'all'
            ? 'No matching items'
            : tab === 'pending'
              ? 'All caught up'
              : tab === 'returned'
                ? 'No corrections needed'
                : 'No activity yet'
        }
        text={
          q || kind !== 'all'
            ? 'Try a different search or type.'
            : tab === 'pending'
              ? admin
                ? 'There is nothing awaiting your action for this event.'
                : 'Nothing you submitted is waiting for review.'
              : tab === 'returned'
                ? 'Returned claims will appear here when they need your attention.'
                : 'Completed and returned records will appear here.'
        }
        action={
          q || kind !== 'all'
            ? {
                label: 'Clear filters',
                run: () => {
                  setQ('');
                  setKind('all');
                },
              }
            : undefined
        }
      />
    );
  };

  const kinds: Kind[] =
    tab === 'exceptions'
      ? []
      : tab === 'returned'
        ? ['claim']
        : ['claim', 'donation', 'sponsorship', 'vendor'];
  const label =
    tab === 'exceptions'
      ? 'Exceptions to review'
      : tab === 'history'
        ? 'Completed and returned activity'
        : tab === 'returned'
          ? 'Returned claims'
          : admin
            ? 'Awaiting your action'
            : 'Awaiting review';
  const count = tab === 'exceptions' ? exceptions.length : rows.length;
  const line = budgetLine ? (lines.data ?? []).find((l) => l.child_category_id === budgetLine) : undefined;

  return (
    <div className="dn ac">
      <div className="ac-head">
        <div className="dn-tabs" role="tablist" aria-label="Action Centre views">
          {tabs.map(([value, text, n]) => (
            <button
              type="button"
              role="tab"
              key={value}
              aria-selected={tab === value}
              onClick={() => pickTab(value)}
            >
              {text}
              {n > 0 && <span className="count">{n}</span>}
            </button>
          ))}
        </div>
      </div>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : loading ? (
        <div className="skeleton" role="status">
          Loading the review queue…
        </div>
      ) : (
        <div className="dn-view" key={tab}>
          {(tab === 'pending' || tab === 'returned') && (
            <>
              {hero()}
              {admin && cards()}
            </>
          )}
          {tab === 'history' && !active && hero()}
          {admin && active && tab === 'pending' && exceptions.length > 0 && (
            <div className="dn-attention">
              <span className="tile">
                <TriangleAlert />
              </span>
              <div>
                <b>
                  {exceptions.length} {exceptions.length === 1 ? 'exception needs' : 'exceptions need'} review
                </b>
                <small>
                  Budget overspending, unbudgeted expense, categories at risk or evidence exceptions.
                </small>
              </div>
              <button type="button" className="primary" onClick={() => pickTab('exceptions')}>
                Review <ArrowRight />
              </button>
            </div>
          )}
          <header className="section-head ac-section">
            <h2>{label}</h2>
            <span className="bd-muted" aria-live="polite">
              {count} {count === 1 ? 'item' : 'items'}
            </span>
          </header>
          {toolbar(kinds)}
          {list()}
        </div>
      )}
      {line && (
        <Drawer
          title="Budget exception"
          subtitle={`${line.parent_name} → ${line.child_name}`}
          onClose={() => setBudgetLine(undefined)}
        >
          <div className="dn-hero-card">
            <span>Actual expenses</span>
            <div className="bd-big">{money(line.actual_paise)}</div>
            <span className={`dn-status ${standingTone(standing(line, true))}`}>
              {standingLabel[standing(line, true)]}
            </span>
          </div>
          <dl className="dn-facts">
            <div>
              <dt>Planned amount</dt>
              <dd>{line.allocation_paise === null ? 'No allocation' : money(line.allocation_paise)}</dd>
            </div>
            <div>
              <dt>Actual expenses</dt>
              <dd>{money(line.actual_paise)}</dd>
            </div>
            <div>
              <dt>Pending claims</dt>
              <dd>{money(line.open_commitments_paise ?? 0)}</dd>
            </div>
            <div>
              <dt>Remaining after pending</dt>
              <dd>{remaining(line, true) === null ? '—' : money(remaining(line, true) ?? 0)}</dd>
            </div>
          </dl>
          <div className="dn-info" role="note">
            <ShieldCheck />
            <span>This is recalculated from the budget and spending records whenever they change.</span>
          </div>
          <div className="dn-actions ac-drawer-actions">
            <button type="button" className="primary" onClick={() => go('Budget')}>
              View in Budget <ArrowRight />
            </button>
          </div>
        </Drawer>
      )}
      {review?.module === 'expense' && (
        <ExpenseModule
          key={review.id}
          me={me}
          uid={uid}
          current={current}
          open={open}
          go={go}
          review={{ focus: { type: review.type, id: review.id }, onExit: () => setReview(undefined) }}
        />
      )}
      {review?.module === 'donation' && (
        <DonationModule
          key={review.id}
          me={me}
          uid={uid}
          current={current}
          activity={activity}
          initialKind={review.kind}
          open={open}
          review={{ focus: { type: 'payment', id: review.id }, onExit: () => setReview(undefined) }}
        />
      )}
    </div>
  );
}
