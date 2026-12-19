import { useState } from 'react';
import {
  ArrowUpRight,
  ArrowRight,
  CircleCheck,
  CircleX,
  Clock,
  CornerUpLeft,
  CalendarDays,
  ChevronRight,
  Eye,
  EyeOff,
  HandHeart,
  Handshake,
  ReceiptText,
  Wallet,
  ClipboardCheck,
  ShieldCheck,
  TriangleAlert,
  FileWarning,
  History,
  ArrowDownLeft,
} from 'lucide-react';
import type { Activity, Balance, Holder, Snapshot, Role, Claim } from '@/lib/data/home';
import { cashFor, dateLabel, labels, money, taskGroup, today, totals } from '@/lib/finance';
import type { Navigate } from '../nav';
import { Amount } from '../ui';

export function Funds({
  balance: b,
  holders,
  role,
  go,
}: {
  balance: Balance;
  holders: Holder[];
  role: Role;
  go: Navigate;
}) {
  const [hidden, hide] = useState(false);
  const admin = role === 'treasurer_admin';
  const otherCash = admin ? cashFor(holders, 'member_auditor') : 0;
  const parts = [
    { label: 'Bank balance', value: b.bank_paise },
    ...(admin
      ? [
          { label: 'Cash with Treasurer', value: cashFor(holders, 'treasurer_admin') },
          { label: 'Cash with Volunteers', value: cashFor(holders, 'volunteer') },
        ]
      : [{ label: 'Cash balance', value: b.cash_paise }]),
    ...(otherCash ? [{ label: 'Other cash', value: otherCash }] : []),
    ...(role === 'volunteer' ? [{ label: 'Available to Spend', value: b.available_to_spend_paise }] : []),
  ];
  return (
    <section className="funds">
      <div className="headline">
        <div>
          <div className="fund-title">
            <Wallet /> Total Committee Funds
            <button
              type="button"
              className="icon"
              aria-label={hidden ? 'Show balances' : 'Hide balances'}
              onClick={() => hide(!hidden)}
            >
              {hidden ? <EyeOff /> : <Eye />}
            </button>
          </div>
          <Amount animate value={b.total_committee_funds_paise} hidden={hidden} />
        </div>
        {admin && (
          <button
            type="button"
            className="fund-link"
            aria-label="View breakdown"
            onClick={() => go('Fund Management')}
          >
            <span>View breakdown</span>
            <ArrowUpRight size={17} />
          </button>
        )}
      </div>
      <div className="split">
        {parts.map(({ label, value }) => (
          <div key={label}>
            <span>{label}</span>
            <Amount value={value} hidden={hidden} />
          </div>
        ))}
      </div>
    </section>
  );
}
export const metrics = [
  { label: 'Donations received', kind: 'donation', Icon: HandHeart },
  { label: 'Sponsorships received', kind: 'sponsorship', Icon: Handshake },
  { label: 'Actual expenses', kind: 'expense', Icon: ReceiptText },
] as const;
export function Metrics({ activity, go }: { activity: Activity[]; go: Navigate }) {
  const sums = totals(activity);
  return (
    <section className="metrics" aria-label="Event totals">
      {metrics.map(({ Icon, kind, label }) => (
        <button
          type="button"
          key={kind}
          className="metric"
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            e.currentTarget.style.setProperty('--mx', `${e.clientX - box.left}px`);
            e.currentTarget.style.setProperty('--my', `${e.clientY - box.top}px`);
          }}
          onClick={() => go(kind === 'expense' ? 'Expenses' : 'Donation', kind)}
        >
          <span className="metric-label">
            <span className="metric-icon">
              <Icon />
            </span>
            {label}
          </span>
          <Amount value={sums[kind]} />
        </button>
      ))}
    </section>
  );
}
export function ActivityList({
  items,
  inspect,
  dates = false,
}: {
  items: Activity[];
  dates?: boolean;
  inspect: (a: Activity) => void;
}) {
  return items.length ? (
    items.map((a) => {
      const expense = a.activity_kind === 'expense';
      const signed = expense ? -a.signed_amount_paise : a.signed_amount_paise;
      return (
        <button type="button" key={a.source_id} className="row activity" onClick={() => inspect(a)}>
          <span className={`tile ${a.activity_kind}`}>{expense ? <ArrowUpRight /> : <ArrowDownLeft />}</span>
          <span className="grow">
            <b>{a.counterparty_name}</b>
            <small>
              {dates && `${dateLabel(a.occurred_on)} · `}
              {labels[a.activity_kind]} ·{' '}
              {a.entry_kind === 'original'
                ? (a.child_category_name ?? method(a.payment_method))
                : a.entry_kind}
            </small>
          </span>
          <span className={signed > 0 ? 'positive' : 'negative'}>
            {signed > 0 ? '+' : ''}
            {money(signed)}
          </span>
          <ChevronRight size={16} />
        </button>
      );
    })
  ) : (
    <p className="empty">
      <History />
      No posted activity for this period.
    </p>
  );
}
const method = (m: string) =>
  m === 'upi' ? 'UPI' : m === 'cash' ? 'Cash' : m === 'bank_transfer' ? 'Bank transfer' : 'Direct payment';
export function Detail({ item: a }: { item: Activity }) {
  return (
    <div className="details">
      <strong>{money(a.signed_amount_paise)}</strong>
      <p>{a.counterparty_name}</p>
      <p>
        {labels[a.activity_kind]} · {dateLabel(a.occurred_on)}
      </p>
      <p>{a.child_category_name}</p>
      <p>
        {method(a.payment_method)} · {a.funding_class.replaceAll('_', ' ')}
      </p>
      <small>{a.entry_kind}</small>
    </div>
  );
}
const groups = [
  ['Pending reimbursements', 'Reimbursements', ReceiptText],
  ['Pending verifications', 'Verifications', ShieldCheck],
  ['Budget exceptions', 'Budget exceptions', TriangleAlert],
  ['Evidence exceptions', 'Evidence exceptions', FileWarning],
] as const;
const claimGroups = [
  ['submitted', Clock],
  ['returned', CornerUpLeft],
  ['settled', CircleCheck],
  ['rejected', CircleX],
] as const;
export function Claims({ claims }: { claims: Claim[] }) {
  return claims.length ? (
    claims.map((c) => (
      <div className="row" key={c.claim_id}>
        <div className="grow">
          <b>{c.vendor_name}</b>
          <small>
            {dateLabel(c.bill_date)} · {c.status}
          </small>
          {c.last_decision_reason && <small>{c.last_decision_reason}</small>}
        </div>
        <b>{money(c.settled_amount_paise ?? c.claimed_amount_paise)}</b>
      </div>
    ))
  ) : (
    <p className="empty">No reimbursement requests yet.</p>
  );
}
export function Feed({
  data,
  role,
  go,
  inspect,
}: {
  data: Snapshot;
  role: Role;
  go: Navigate;
  inspect: (a: Activity) => void;
}) {
  const [selectedDate, pick] = useState<string>();
  const date = selectedDate ?? data.activity[0]?.occurred_on ?? today();
  const [limit, show] = useState(5);
  const rows = data.activity.filter((a) => a.occurred_on === date);
  const volunteer = role === 'volunteer';
  const destination = volunteer ? 'My Activity' : 'Action Centre';
  const tasks = volunteer
    ? [
        ...claimGroups.map(([status, Icon]) => ({
          label: status.charAt(0).toUpperCase() + status.slice(1),
          count: data.claims.filter((c) => c.status === status).length,
          Icon,
        })),
        { label: 'Posted entries', count: data.personal.length, Icon: ClipboardCheck },
      ]
    : groups.map(([name, label, Icon]) => ({
        label,
        Icon,
        count: data.tasks.filter((t) => taskGroup(t) === name).length,
      }));
  const visible = tasks.filter((task) => task.count > 0);
  return (
    <>
      {visible.length > 0 && (
        <section>
          <header className="section-head">
            <h2>{volunteer ? 'My activity' : 'Needs attention'}</h2>
            <button type="button" className="action-link" onClick={() => go(destination)}>
              View all <ArrowRight />
            </button>
          </header>
          <div className="tasks">
            {visible.map(({ label, count, Icon }) => (
              <button
                type="button"
                key={label}
                className="task"
                onClick={() => go(label === 'Budget exceptions' ? 'Budget' : destination)}
              >
                <span className="task-top">
                  <strong>{count}</strong>
                  <Icon />
                </span>
                <span>{label === 'Reimbursements' ? <>Reimburse&shy;ments</> : label}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {data.activity.length > 0 && (
        <section>
          {rows.length > 0 && (
            <header className="section-head">
              <h2>Recent activity</h2>
              <button type="button" className="action-link" onClick={() => go('Reports')}>
                View all <ArrowRight />
              </button>
            </header>
          )}
          <label className="date">
            <CalendarDays size={16} />
            Selected date · {date === today() ? 'Today' : dateLabel(date)}
            <input
              type="date"
              onClick={(e) => {
                if (e.currentTarget.showPicker) {
                  e.preventDefault();
                  e.currentTarget.showPicker();
                }
              }}
              aria-label="Activity date"
              value={date}
              onChange={(e) => {
                if (e.target.value) pick(e.target.value);
                show(5);
              }}
            />
          </label>
          {rows.length ? (
            <div className="activity-list">
              <ActivityList items={rows.slice(0, limit)} inspect={inspect} />
              {rows.length > limit && (
                <button type="button" className="link more" onClick={() => show(limit + 10)}>
                  Show more
                </button>
              )}
            </div>
          ) : (
            <button type="button" className="action-link" onClick={() => pick(undefined)}>
              No entries this day · Show latest
            </button>
          )}
        </section>
      )}
    </>
  );
}
