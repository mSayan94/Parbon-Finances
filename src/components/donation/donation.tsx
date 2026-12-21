'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  ChevronRight,
  ClipboardList,
  Clock,
  HandHeart,
  Handshake,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Store,
  Wallet,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  donationData,
  type Kind,
  type PaymentRecord,
  type PromiseRow,
  promiseState,
  summarise,
} from '@/lib/data/donation';
import type { Activity, FinanceEvent, Profile } from '@/lib/data/home';
import { dateLabel, money } from '@/lib/finance';
import type { Open } from '../nav';
import { Dropdown } from '../select';
import { Amount, Modal } from '../ui';
import {
  CancelPromise,
  ConfirmPayment,
  EditPayment,
  EditPromise,
  RejectPayment,
  useCommands,
} from './actions';
import { ContributionForm } from './contribution-form';
import { Badge, PaymentDetail, PromiseDetail } from './details';
import { Drawer } from './drawer';
import {
  filterPayments,
  filterPromises,
  type PayFilter,
  type PayRow,
  type PromiseFilter,
  payLabel,
  paymentRows,
  payStatus,
} from './model';

type Tab = 'overview' | 'promises' | 'payments';
export type Focus = { type: 'promise'; id: string } | { type: 'payment'; id: string };
// Review mode: the Action Centre opens a payment's drawer and forms from here, without the page behind them.
export type Review = { focus: Focus; onExit: () => void };
type Action =
  | { type: 'pay'; promise: PromiseRow }
  | { type: 'cancel' | 'edit-promise'; promise: PromiseRow }
  | { type: 'confirm' | 'reject'; pending: PaymentRecord }
  | { type: 'correct'; row: PayRow };
const titles = {
  pay: 'Record payment',
  cancel: 'Cancel outstanding promise',
  'edit-promise': 'Correct promise',
  confirm: 'Confirm payment',
  reject: 'Reject payment',
  correct: 'Correct payment',
} as const;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
export const Person = ({ name, line }: { name: string; line: string }) => (
  <div className="dn-person">
    <span className="avatar">{initials(name)}</span>
    <div>
      <b>{name}</b>
      <small>{line}</small>
    </div>
  </div>
);
export const Empty = ({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: { label: string; run: () => void };
}) => (
  <div className="dn-empty">
    <ClipboardList />
    <b>{title}</b>
    <p>{text}</p>
    {action && (
      <button type="button" className="primary" onClick={action.run}>
        <Plus />
        {action.label}
      </button>
    )}
  </div>
);

export function DonationModule({
  me,
  uid,
  current,
  activity,
  initialKind,
  open,
  review,
}: {
  me: Profile;
  uid: string;
  current: FinanceEvent;
  activity: Activity[];
  initialKind: string;
  open: Open;
  review?: Review;
}) {
  const [kind, setKind] = useState<Kind>(initialKind === 'sponsorship' ? 'sponsorship' : 'donation');
  const [tab, setTab] = useState<Tab>('overview');
  const [search, setSearch] = useState('');
  const [promiseFilter, setPromiseFilter] = useState<PromiseFilter>('all');
  const [payFilter, setPayFilter] = useState<PayFilter>('all');
  const [type, setType] = useState('all');
  const [order, setOrder] = useState('newest');
  const [focus, setFocus] = useState<Focus | undefined>(review?.focus);
  const [action, setAction] = useState<Action>();
  const [confirmation, setConfirmation] = useState('');
  const qc = useQueryClient();
  const commands = useCommands(uid);
  const admin = me.role === 'treasurer_admin';
  const active = current.status === 'active';
  const write = active && me.role !== 'member_auditor';
  const treasury = admin && active;
  const id = current.event_id;
  const key = [uid, me.role, id, kind];
  const promises = useQuery({
    queryKey: ['dn-promises', ...key],
    queryFn: () => donationData.promises(id, kind),
  });
  const ledger = useQuery({
    queryKey: ['dn-payments', ...key],
    queryFn: () => donationData.payments(id, kind),
  });
  const error = promises.error || ledger.error;
  const list = promises.data ?? [];
  const payments = paymentRows(ledger.data ?? []);
  // Treasurers get every pending payment; others see pending only on promises (balance view) and their own rows.
  const waiting = admin ? payments.filter((r) => r.pending).map((r) => r.record) : [];
  const sums = summarise(kind, list, activity, admin ? waiting : null);
  const party = kind === 'donation' ? 'Donor' : 'Sponsor';
  const word = kind === 'donation' ? 'donation' : 'sponsorship';
  const reset = (next: Tab) => {
    setTab(next);
    setSearch('');
    setPromiseFilter('all');
    setPayFilter('all');
    setType('all');
    setOrder('newest');
  };
  const jump = (next: Tab, filter?: PromiseFilter | PayFilter) => {
    reset(next);
    if (next === 'promises' && filter) setPromiseFilter(filter as PromiseFilter);
    if (next === 'payments' && filter) setPayFilter(filter as PayFilter);
  };
  const finish = (message: string) => {
    setConfirmation(message);
    setFocus(undefined);
    void qc.invalidateQueries();
  };
  const selectedPromise = focus?.type === 'promise' ? list.find((p) => p.promise_id === focus.id) : undefined;
  const selectedPayment = focus?.type === 'payment' ? payments.find((r) => r.id === focus.id) : undefined;
  const loaded = !promises.isPending && !ledger.isPending;
  // In review mode the module leaves as soon as nothing of it is open (or the record no longer exists).
  useEffect(() => {
    if (
      review &&
      ((!focus && !action && !confirmation) ||
        (loaded && focus && !selectedPromise && !selectedPayment && !action && !confirmation))
    )
      review.onExit();
  }, [review, focus, action, confirmation, loaded, selectedPromise, selectedPayment]);
  const openPromise = (p: PromiseRow) => setFocus({ type: 'promise', id: p.promise_id });
  const newPromise = () => open(kind === 'donation' ? 'Donation Promise' : 'Sponsorship Promise');
  const newPayment = () => open(kind === 'donation' ? 'Record Donation' : 'Record Sponsorship');

  const promiseTable = (rows: PromiseRow[]) => (
    <>
      <div className="dn-table">
        <table>
          <thead>
            <tr>
              <th>{party}</th>
              <th className="num">Promised</th>
              <th className="num">Received</th>
              <th className="num">Outstanding</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr
                key={p.promise_id}
                tabIndex={0}
                aria-label={`View promise from ${p.party}`}
                onClick={() => openPromise(p)}
                onKeyDown={(e) => e.key === 'Enter' && openPromise(p)}
              >
                <td>
                  <Person name={p.party} line={dateLabel(p.promised_on)} />
                </td>
                <td className="num">{money(p.promised_paise)}</td>
                <td className="num positive">{money(p.fulfilled_paise)}</td>
                <td className="num">{money(p.open_paise)}</td>
                <td>
                  <Badge status={promiseState(p)} />
                  <div className="dn-progress" aria-hidden="true">
                    <i style={{ width: `${Math.min(100, (p.fulfilled_paise / p.promised_paise) * 100)}%` }} />
                  </div>
                </td>
                <td className="chev">
                  <ChevronRight />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="dn-cards">
        {rows.map((p) => (
          <button type="button" key={p.promise_id} className="dn-card" onClick={() => openPromise(p)}>
            <div className="top">
              <Person name={p.party} line={dateLabel(p.promised_on)} />
              <Badge status={promiseState(p)} />
            </div>
            <div className="values">
              <div>
                <span>Promised</span>
                <b>{money(p.promised_paise)}</b>
              </div>
              <div>
                <span>Received</span>
                <b className="positive">{money(p.fulfilled_paise)}</b>
              </div>
              <div>
                <span>Outstanding</span>
                <b>{money(p.open_paise)}</b>
              </div>
            </div>
          </button>
        ))}
      </div>
    </>
  );
  const paymentTable = (rows: PayRow[]) => (
    <>
      <div className="dn-table">
        <table>
          <thead>
            <tr>
              <th>{party}</th>
              <th>Payment</th>
              <th>Status</th>
              <th className="num">Amount</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.id}
                tabIndex={0}
                aria-label={`View payment from ${r.party}`}
                onClick={() => setFocus({ type: 'payment', id: r.id })}
                onKeyDown={(e) => e.key === 'Enter' && setFocus({ type: 'payment', id: r.id })}
              >
                <td>
                  <Person name={r.party} line={dateLabel(r.date)} />
                </td>
                <td>
                  <b>{payLabel(r)}</b>
                  <small>{r.direct ? (r.vendor ?? 'Vendor') : 'To committee'}</small>
                </td>
                <td>
                  <Badge status={payStatus(r)} />
                </td>
                <td
                  className={`num ${r.amount < 0 ? 'negative' : r.pending || r.rejected ? '' : 'positive'}`}
                >
                  {money(r.amount)}
                </td>
                <td className="chev">
                  <ChevronRight />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="dn-cards">
        {rows.map((r) => (
          <button
            type="button"
            key={r.id}
            className="dn-card"
            onClick={() => setFocus({ type: 'payment', id: r.id })}
          >
            <div className="top">
              <Person name={r.party} line={dateLabel(r.date)} />
              <Badge status={payStatus(r)} />
            </div>
            <div className="foot">
              <span>
                {r.direct ? <Store /> : <Wallet />}
                {payLabel(r)}
              </span>
              <strong className={r.amount < 0 ? 'negative' : r.pending || r.rejected ? '' : 'positive'}>
                {money(r.amount)}
              </strong>
            </div>
          </button>
        ))}
      </div>
    </>
  );
  const toolbar = (kindOfList: 'promises' | 'payments') => (
    <div className="dn-toolbar">
      <label className="dn-search">
        <Search />
        <input
          type="search"
          aria-label={`Search ${party.toLowerCase()}`}
          placeholder={`Search ${party.toLowerCase()}`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <div className="dn-filters">
        {kindOfList === 'promises' ? (
          <Dropdown
            aria-label="Filter by status"
            value={promiseFilter}
            onChange={(e) => setPromiseFilter(e.target.value as PromiseFilter)}
          >
            <option value="all">All statuses</option>
            <option value="open">Has outstanding</option>
            <option value="Outstanding">Outstanding</option>
            <option value="Partly fulfilled">Partly fulfilled</option>
            <option value="Fulfilled">Fulfilled</option>
            <option value="pending">Pending verification</option>
            <option value="Cancelled">Cancelled</option>
          </Dropdown>
        ) : (
          <>
            <Dropdown
              aria-label="Filter by status"
              value={payFilter}
              onChange={(e) => setPayFilter(e.target.value as PayFilter)}
            >
              <option value="all">All statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="pending">Pending verification</option>
              <option value="rejected">Rejected</option>
              <option value="adjustments">Corrections</option>
            </Dropdown>
            <Dropdown
              aria-label="Filter by payment type"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="all">All payments</option>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank transfer</option>
              <option value="vendor">Direct to vendor</option>
            </Dropdown>
          </>
        )}
        <Dropdown aria-label="Sort records" value={order} onChange={(e) => setOrder(e.target.value)}>
          <option value="newest">Newest first</option>
          <option value="highest">Highest amount</option>
        </Dropdown>
      </div>
    </div>
  );

  const overview = () => {
    const owing = [...list]
      .filter((p) => !p.cancelled_at && p.open_paise > 0)
      .sort((a, b) => b.open_paise - a.open_paise)
      .slice(0, 3);
    const recent = [...payments]
      .filter((r) => !r.pending && !r.rejected)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 4);
    return (
      <>
        <section className="funds dn-hero">
          <div className="headline">
            <div>
              <div className="fund-title">
                {kind === 'donation' ? <HandHeart /> : <Handshake />} Total {word}s received
              </div>
              <Amount animate value={sums.received} />
            </div>
          </div>
          <div className="split">
            <div>
              <span>Received by committee</span>
              <Amount value={sums.committee} />
            </div>
            <div>
              <span>Paid directly to vendor</span>
              <Amount value={sums.vendor} />
            </div>
          </div>
        </section>
        <section className="metrics dn-metrics" aria-label={`${party} summary`}>
          <button type="button" className="metric" onClick={() => jump('promises')}>
            <span className="metric-label">
              <span className="metric-icon">
                <ClipboardList />
              </span>
              Total promised
            </span>
            <Amount value={sums.promised} />
            <small>{sums.promises} promises</small>
          </button>
          <button type="button" className="metric warn" onClick={() => jump('promises', 'open')}>
            <span className="metric-label">
              <span className="metric-icon">
                <Clock />
              </span>
              Outstanding promises
            </span>
            <Amount value={sums.outstanding} />
            <small>{sums.openCount} open</small>
          </button>
          <button
            type="button"
            className="metric warn"
            onClick={() => (admin ? jump('payments', 'pending') : jump('promises', 'pending'))}
          >
            <span className="metric-label">
              <span className="metric-icon">
                <ShieldCheck />
              </span>
              Awaiting verification
            </span>
            <Amount value={sums.pending} />
            <small>{sums.pendingCount} pending</small>
          </button>
        </section>
        {treasury && sums.pendingCount > 0 && (
          <div className="dn-attention">
            <span className="tile">
              <ShieldCheck />
            </span>
            <div>
              <b>
                {sums.pendingCount} payment{sums.pendingCount > 1 ? 's need' : ' needs'} verification
              </b>
              <small>{money(sums.pending)} waiting for confirmation</small>
            </div>
            <button type="button" className="primary" onClick={() => jump('payments', 'pending')}>
              Review <ArrowRight />
            </button>
          </div>
        )}
        {owing.length > 0 && (
          <>
            <header className="section-head">
              <h2>Outstanding promises</h2>
              <button type="button" className="action-link" onClick={() => jump('promises', 'open')}>
                View all <ArrowRight />
              </button>
            </header>
            {promiseTable(owing)}
          </>
        )}
        <header className="section-head">
          <h2>Recent payments</h2>
          {recent.length > 0 && (
            <button type="button" className="action-link" onClick={() => jump('payments')}>
              View all <ArrowRight />
            </button>
          )}
        </header>
        {recent.length ? (
          paymentTable(recent)
        ) : (
          <Empty
            title="No payments yet"
            text={`Record the first ${word} to get started.`}
            action={write ? { label: `Record ${word}`, run: newPayment } : undefined}
          />
        )}
      </>
    );
  };
  const promiseList = () => {
    const rows = filterPromises(list, search, promiseFilter, order);
    return (
      <>
        {toolbar('promises')}
        {rows.length ? (
          promiseTable(rows)
        ) : (
          <Empty
            title="No promises found"
            text={
              list.length
                ? 'Try another search or status filter.'
                : `No ${word} promises are recorded for this event.`
            }
            action={write && !list.length ? { label: 'Record promise', run: newPromise } : undefined}
          />
        )}
        <p className="dn-count">
          {rows.length} promise{rows.length === 1 ? '' : 's'}
        </p>
      </>
    );
  };
  const paymentList = () => {
    const rows = filterPayments(payments, search, payFilter, type, order);
    return (
      <>
        {toolbar('payments')}
        {rows.length ? (
          paymentTable(rows)
        ) : (
          <Empty
            title="No payments found"
            text={
              payments.length
                ? 'Try another search or filter.'
                : `No ${word} payments are recorded for this event.`
            }
            action={write && !payments.length ? { label: `Record ${word}`, run: newPayment } : undefined}
          />
        )}
        <p className="dn-count">
          {rows.length} payment{rows.length === 1 ? '' : 's'}
        </p>
      </>
    );
  };

  const promiseFooter = (p: PromiseRow) => {
    const live = !p.cancelled_at;
    const buttons = [
      treasury && kind === 'donation' && p.source === 'standalone' && live && (
        <button
          key="edit"
          type="button"
          className="secondary"
          onClick={() => setAction({ type: 'edit-promise', promise: p })}
        >
          Edit promise
        </button>
      ),
      treasury && live && p.open_paise > 0 && (
        <button
          key="cancel"
          type="button"
          className="secondary"
          onClick={() => setAction({ type: 'cancel', promise: p })}
        >
          Cancel outstanding
        </button>
      ),
      write && live && p.open_paise > 0 && (
        <button
          key="pay"
          type="button"
          className="primary"
          onClick={() => setAction({ type: 'pay', promise: p })}
        >
          <Plus /> Record payment
        </button>
      ),
    ].filter(Boolean);
    return buttons.length ? <div className="dn-actions">{buttons}</div> : undefined;
  };
  const paymentFooter = (r: PayRow) => {
    const w = r.record;
    if (treasury && r.pending)
      return (
        <div className="dn-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => setAction({ type: 'reject', pending: w })}
          >
            Reject
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => setAction({ type: 'confirm', pending: w })}
          >
            Confirm payment
          </button>
        </div>
      );
    if (treasury && !r.pending && !r.rejected && r.entry !== 'reversal' && !r.superseded)
      return (
        <div className="dn-actions">
          <button type="button" className="secondary" onClick={() => setAction({ type: 'correct', row: r })}>
            Edit payment
          </button>
        </div>
      );
  };

  return (
    <div className="dn">
      {!review && (
        <>
          {current.status === 'closed' && (
            <div className="dn-closed">
              <Lock /> This event is closed. Its records are read-only.
            </div>
          )}
          <fieldset className="dn-mode">
            <legend className="sr">Contribution type</legend>
            {(['donation', 'sponsorship'] as const).map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(k);
                  reset('overview');
                }}
              >
                {k === 'donation' ? <HandHeart /> : <Handshake />}
                {k === 'donation' ? 'Donations' : 'Sponsorships'}
              </button>
            ))}
          </fieldset>
          <div className="dn-tabs" role="tablist" aria-label="Views">
            {(
              [
                ['overview', 'Overview'],
                ['promises', 'Promises'],
                ['payments', 'Payments'],
              ] as const
            ).map(([value, label]) => (
              <button
                type="button"
                role="tab"
                key={value}
                aria-selected={tab === value}
                onClick={() => reset(value)}
              >
                {label}
                {value === 'payments' && admin && sums.pendingCount > 0 && (
                  <span className="count">{sums.pendingCount}</span>
                )}
              </button>
            ))}
          </div>
          {write && (
            <div className="dn-new">
              <button type="button" className="primary" onClick={() => open('New Entry')}>
                <Plus /> New entry
              </button>
            </div>
          )}
          {error ? (
            <p role="alert">{error.message}</p>
          ) : promises.isPending ? (
            <div className="skeleton" role="status">
              Loading {word}s…
            </div>
          ) : (
            <div className="dn-view" key={`${kind}-${tab}`}>
              {tab === 'overview' ? overview() : tab === 'promises' ? promiseList() : paymentList()}
            </div>
          )}
        </>
      )}
      {selectedPromise && (
        <Drawer
          title="Promise details"
          subtitle={selectedPromise.party}
          onClose={() => setFocus(undefined)}
          footer={promiseFooter(selectedPromise)}
        >
          <PromiseDetail
            kind={kind}
            p={selectedPromise}
            uid={uid}
            role={me.role}
            payments={payments}
            openPayment={(r) => setFocus({ type: 'payment', id: r.id })}
          />
        </Drawer>
      )}
      {selectedPayment && (
        <Drawer
          title="Payment details"
          subtitle={selectedPayment.party}
          onClose={() => setFocus(undefined)}
          footer={paymentFooter(selectedPayment)}
        >
          <PaymentDetail
            kind={kind}
            r={selectedPayment}
            uid={uid}
            role={me.role}
            promise={list.find((p) => p.promise_id === selectedPayment.promise)}
            openPromise={openPromise}
          />
        </Drawer>
      )}
      {(action || confirmation) && (
        <Modal
          title={action ? titles[action.type] : ''}
          confirmation={confirmation}
          onClose={() => {
            setAction(undefined);
            setConfirmation('');
          }}
        >
          {action?.type === 'pay' ? (
            <ContributionForm
              kind={kind}
              promise={false}
              me={me}
              uid={uid}
              event={current}
              preset={{
                promise_id: action.promise.promise_id,
                party_id: action.promise.party_id,
                open_paise: action.promise.open_paise,
              }}
              done={finish}
            />
          ) : action?.type === 'cancel' ? (
            <CancelPromise
              kind={kind}
              id={action.promise.promise_id}
              party={action.promise.party}
              open={action.promise.open_paise}
              commands={commands}
              done={finish}
            />
          ) : action?.type === 'edit-promise' ? (
            <EditPromise
              id={action.promise.promise_id}
              amount={action.promise.promised_paise}
              commands={commands}
              done={finish}
            />
          ) : action?.type === 'confirm' ? (
            <ConfirmPayment kind={kind} row={action.pending} commands={commands} done={finish} />
          ) : action?.type === 'reject' ? (
            <RejectPayment kind={kind} row={action.pending} commands={commands} done={finish} />
          ) : action?.type === 'correct' ? (
            <EditPayment
              kind={kind}
              id={action.row.id}
              amount={Math.abs(action.row.amount)}
              date={action.row.date}
              direct={action.row.direct}
              commands={commands}
              done={finish}
            />
          ) : null}
        </Modal>
      )}
    </div>
  );
}
