'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  Clock,
  CornerUpLeft,
  HandHeart,
  Lock,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  Store,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  type ClaimRow,
  type ExpenseRecord,
  expenseCommands,
  expenseData,
  summarise,
} from '@/lib/data/expense';
import { core, type FinanceEvent, type Profile } from '@/lib/data/home';
import { dateLabel, money } from '@/lib/finance';
import { Empty, Person } from '../donation/donation';
import { Drawer } from '../donation/drawer';
import { tone } from '../donation/model';
import type { Navigate, Open } from '../nav';
import { Dropdown } from '../select';
import { Amount, Modal } from '../ui';
import { CorrectExpense, ReasonClaim, RejectExpense, SettleClaim, VerifyExpense } from './actions';
import { ClaimDetail, ExpenseDetail } from './details';
import { ExpenseForm } from './forms';
import {
  type ClaimFilter,
  claimLabel,
  claimTone,
  type ExpenseFilter,
  expenseLabel,
  filterClaims,
  filterExpenses,
  fundingLabel,
  methodLabel,
  verifiedElsewhere,
} from './model';

type Tab = 'overview' | 'claims' | 'expenses';
export type Focus = { type: 'claim' | 'expense'; id: string };
// Review mode: the Action Centre opens a record's drawer and forms from here, without the page behind them.
export type Review = { focus: Focus; onExit: () => void };
type Action =
  | { type: 'settle' | 'return' | 'reject-claim' | 'resubmit'; claim: ClaimRow }
  | { type: 'verify' | 'reject-expense' | 'correct'; record: ExpenseRecord };
const titles = {
  settle: 'Settle reimbursement',
  return: 'Return claim for correction',
  'reject-claim': 'Reject reimbursement',
  resubmit: 'Edit and resubmit claim',
  verify: 'Verify vendor payment',
  'reject-expense': 'Reject vendor payment',
  correct: 'Edit expense',
} as const;

const rowTone = (label: string) => (label === 'Corrected' ? '' : tone(label));
const ClaimBadge = ({ c, role }: { c: ClaimRow; role: Profile['role'] }) => (
  <span className={`dn-status ${claimTone(c.status)}`}>{claimLabel(c.status, role)}</span>
);

export function ExpenseModule({
  me,
  uid,
  current,
  open,
  go,
  review,
}: {
  me: Profile;
  uid: string;
  current: FinanceEvent;
  open: Open;
  go: Navigate;
  review?: Review;
}) {
  const [tab, setTab] = useState<Tab>('overview');
  const [search, setSearch] = useState('');
  const [claimFilter, setClaimFilter] = useState<ClaimFilter>('all');
  const [expenseFilter, setExpenseFilter] = useState<ExpenseFilter>('all');
  const [category, setCategory] = useState('all');
  const [order, setOrder] = useState('newest');
  const [focus, setFocus] = useState<Focus | undefined>(review?.focus);
  const [action, setAction] = useState<Action>();
  const [confirmation, setConfirmation] = useState('');
  const qc = useQueryClient();
  const commands = useMemo(() => expenseCommands(uid), [uid]);
  const admin = me.role === 'treasurer_admin';
  const volunteer = me.role === 'volunteer';
  const member = me.role === 'member_auditor';
  const active = current.status === 'active';
  const write = active && !member;
  const treasury = admin && active;
  const id = current.event_id;
  const key = [uid, me.role, id];
  const records = useQuery({ queryKey: ['ex-records', ...key], queryFn: () => expenseData.records(id) });
  const claimsQuery = useQuery({ queryKey: ['ex-claims', ...key], queryFn: () => expenseData.claims(id) });
  const budget = useQuery({ queryKey: ['budget', me.user_id, me.role, id], queryFn: () => core.budget(id) });
  const error = records.error || claimsQuery.error || budget.error;
  const list = records.data ?? [];
  const claims = claimsQuery.data ?? [];
  const sums = summarise(list, claims);
  const query = { q: search, category, order };
  const min = `${current.year_number}-01-01`;
  const reset = (next: Tab) => {
    setTab(next);
    setSearch('');
    setClaimFilter('all');
    setExpenseFilter('all');
    setCategory('all');
    setOrder('newest');
  };
  const jump = (next: Tab, filter?: ClaimFilter | ExpenseFilter) => {
    reset(next);
    if (next === 'claims' && filter) setClaimFilter(filter as ClaimFilter);
    if (next === 'expenses' && filter) setExpenseFilter(filter as ExpenseFilter);
  };
  const finish = (message: string) => {
    setConfirmation(message);
    setFocus(undefined);
    void qc.invalidateQueries();
  };
  const selectedClaim = focus?.type === 'claim' ? claims.find((c) => c.claim_id === focus.id) : undefined;
  const selectedRecord = focus?.type === 'expense' ? list.find((r) => r.expense_id === focus.id) : undefined;
  const loaded = !records.isPending && !claimsQuery.isPending;
  // In review mode the module leaves as soon as nothing of it is open (or the record no longer exists).
  useEffect(() => {
    if (
      review &&
      ((!focus && !action && !confirmation) ||
        (loaded && focus && !selectedClaim && !selectedRecord && !action && !confirmation))
    )
      review.onExit();
  }, [review, focus, action, confirmation, loaded, selectedClaim, selectedRecord]);
  const openClaim = (c: ClaimRow) => setFocus({ type: 'claim', id: c.claim_id });
  const openRecord = (r: ExpenseRecord) => setFocus({ type: 'expense', id: r.expense_id });
  const claimsLabel = volunteer ? 'My claims' : 'Reimbursements';
  const expensesLabel = member ? 'Paid expenses' : 'Expense records';

  const claimTable = (rows: ClaimRow[]) => (
    <>
      <div className="dn-table">
        <table>
          <thead>
            <tr>
              <th>Claim / submitted by</th>
              <th>Category</th>
              <th>Vendor</th>
              <th>Status</th>
              <th className="num">Amount</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr
                key={c.claim_id}
                tabIndex={0}
                aria-label={`View claim by ${c.submitted_by_name}, ${c.vendor_name}`}
                onClick={() => openClaim(c)}
                onKeyDown={(e) => e.key === 'Enter' && openClaim(c)}
              >
                <td>
                  <Person name={c.submitted_by_name} line={dateLabel(c.bill_date)} />
                </td>
                <td>
                  <b>{c.child_category_name}</b>
                  <small>{c.parent_category_name}</small>
                </td>
                <td>{c.vendor_name}</td>
                <td>
                  <ClaimBadge c={c} role={me.role} />
                </td>
                <td className="num">{money(c.claimed_amount_paise)}</td>
                <td className="chev">
                  <ChevronRight />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="dn-cards">
        {rows.map((c) => (
          <button type="button" key={c.claim_id} className="dn-card" onClick={() => openClaim(c)}>
            <div className="top">
              <Person name={c.submitted_by_name} line={dateLabel(c.bill_date)} />
              <ClaimBadge c={c} role={me.role} />
            </div>
            <div className="foot">
              <span>
                <ClipboardList />
                {c.child_category_name} · {c.vendor_name}
              </span>
              <strong>{money(c.claimed_amount_paise)}</strong>
            </div>
          </button>
        ))}
      </div>
    </>
  );
  const sign = (r: ExpenseRecord) => (r.entry_kind === 'reversal' ? '−' : '');
  const amountClass = (r: ExpenseRecord) =>
    r.entry_kind === 'reversal' ? 'negative' : r.status === 'posted' ? '' : 'muted';
  const expenseTable = (rows: ExpenseRecord[]) => (
    <>
      <div className="dn-table">
        <table>
          <thead>
            <tr>
              <th>Vendor / date</th>
              <th>Category</th>
              <th>Payment / source</th>
              <th>Status</th>
              <th className="num">Amount</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.expense_id}
                tabIndex={0}
                aria-label={`View expense for ${r.vendor_name}`}
                onClick={() => openRecord(r)}
                onKeyDown={(e) => e.key === 'Enter' && openRecord(r)}
              >
                <td>
                  <Person name={r.vendor_name} line={dateLabel(r.paid_on)} />
                </td>
                <td>
                  <b>{r.child_category_name}</b>
                  <small>{r.parent_category_name}</small>
                </td>
                <td>
                  <b>{r.claim_id ? 'Reimbursement' : methodLabel(r.payment_method) || 'Direct'}</b>
                  <small>{fundingLabel(r.funding_class, r.funding_source, admin)}</small>
                </td>
                <td>
                  <span className={`dn-status ${rowTone(expenseLabel(r))}`}>{expenseLabel(r)}</span>
                </td>
                <td className={`num ${amountClass(r)}`}>
                  {sign(r)}
                  {money(r.amount_paise)}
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
          <button type="button" key={r.expense_id} className="dn-card" onClick={() => openRecord(r)}>
            <div className="top">
              <Person name={r.vendor_name} line={dateLabel(r.paid_on)} />
              <span className={`dn-status ${rowTone(expenseLabel(r))}`}>{expenseLabel(r)}</span>
            </div>
            <div className="foot">
              <span>
                {r.claim_id ? <ClipboardList /> : r.funding_class.endsWith('direct') ? <Store /> : <Wallet />}
                {r.child_category_name} ·{' '}
                {r.claim_id ? 'Reimbursement' : fundingLabel(r.funding_class, r.funding_source, admin)}
              </span>
              <strong className={amountClass(r)}>
                {sign(r)}
                {money(r.amount_paise)}
              </strong>
            </div>
          </button>
        ))}
      </div>
    </>
  );
  const toolbar = (which: 'claims' | 'expenses') => (
    <div className="dn-toolbar ex-toolbar">
      <label className="dn-search">
        <Search />
        <input
          type="search"
          aria-label="Search records"
          placeholder={which === 'claims' ? 'Search claim, volunteer or vendor' : 'Search vendor or category'}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <div className="dn-filters">
        {which === 'claims' ? (
          <Dropdown
            aria-label="Filter by status"
            value={claimFilter}
            onChange={(e) => setClaimFilter(e.target.value as ClaimFilter)}
          >
            <option value="all">All statuses</option>
            <option value="submitted">{volunteer ? 'Submitted' : 'Pending settlement'}</option>
            <option value="returned">Returned</option>
            <option value="settled">Approved – Settled</option>
            <option value="rejected">Rejected</option>
            <option value="open">Open claims</option>
          </Dropdown>
        ) : (
          <Dropdown
            aria-label="Filter by status"
            value={expenseFilter}
            onChange={(e) => setExpenseFilter(e.target.value as ExpenseFilter)}
          >
            <option value="all">All records</option>
            <option value="posted">Confirmed</option>
            {!member && <option value="pending">Pending verification</option>}
            {!member && <option value="rejected">Rejected</option>}
            <option value="corrections">Corrections</option>
            <option value="reimbursement">Reimbursements</option>
            <option value="committee">Direct committee payments</option>
            <option value="direct">Donor / sponsor direct</option>
          </Dropdown>
        )}
        <Dropdown
          aria-label="Filter by category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="all">All categories</option>
          {budget.data?.map((c) => (
            <option key={c.child_category_id} value={c.child_category_id}>
              {c.child_name}
            </option>
          ))}
        </Dropdown>
        <Dropdown aria-label="Sort records" value={order} onChange={(e) => setOrder(e.target.value)}>
          <option value="newest">Newest first</option>
          <option value="highest">Highest amount</option>
        </Dropdown>
      </div>
    </div>
  );

  const metric = (
    label: string,
    value: number,
    Icon: typeof Clock,
    small: string,
    run: () => void,
    warn = false,
  ) => (
    <button type="button" className={warn ? 'metric warn' : 'metric'} onClick={run}>
      <span className="metric-label">
        <span className="metric-icon">
          <Icon />
        </span>
        {label}
      </span>
      <Amount value={value} />
      <small>{small}</small>
    </button>
  );
  const overview = () => {
    const awaiting = claims
      .filter((c) => (volunteer ? ['submitted', 'returned'].includes(c.status) : c.status === 'submitted'))
      .slice(0, 3);
    const recent = list.filter((r) => r.is_effective).slice(0, 4);
    const exceptions = (budget.data ?? []).filter(
      (b) => b.actual_paise > 0 && (b.is_unbudgeted || b.is_over_budget),
    );
    return (
      <>
        <section className="funds dn-hero ex-hero">
          <div className="headline">
            <div>
              <div className="fund-title">
                <ReceiptText /> {volunteer ? 'Committee expenditure' : 'Actual event expenses'}
              </div>
              <Amount animate value={sums.total} />
            </div>
          </div>
          <div className="split">
            <div>
              <span>Bank payments</span>
              <Amount value={sums.bank} />
            </div>
            <div>
              <span>Cash payments</span>
              <Amount value={sums.cash} />
            </div>
            <div>
              <span>Donor / sponsor paid</span>
              <Amount value={sums.direct} />
            </div>
          </div>
        </section>
        <section className="metrics dn-metrics" aria-label="Expense summary">
          {member ? (
            <>
              {metric('Reimbursed', sums.reimbursed, CircleCheck, 'Confirmed reimbursements', () =>
                jump('expenses', 'reimbursement'),
              )}
              {metric('Direct committee payments', sums.committee, Wallet, 'Paid directly to vendors', () =>
                jump('expenses', 'committee'),
              )}
              {metric('Donor / sponsor paid', sums.direct, HandHeart, 'No committee fund deduction', () =>
                jump('expenses', 'direct'),
              )}
            </>
          ) : (
            <>
              {metric(
                volunteer ? 'My pending claims' : 'Pending reimbursements',
                sums.pendingClaims,
                Clock,
                `${sums.pendingClaimCount} awaiting settlement`,
                () => jump('claims', 'submitted'),
                true,
              )}
              {metric(
                volunteer ? 'Returned to me' : 'Returned claims',
                sums.returnedClaims,
                CornerUpLeft,
                `${sums.returnedClaimCount} need correction`,
                () => jump('claims', 'returned'),
                true,
              )}
              {metric(
                volunteer ? 'My settled claims' : 'Settled reimbursements',
                sums.settledClaims,
                CircleCheck,
                `${sums.settledClaimCount} paid in full`,
                () => jump('claims', 'settled'),
              )}
            </>
          )}
        </section>
        {write && sums.waitingCount > 0 && (
          <div className="dn-attention">
            <span className="tile">
              <ShieldCheck />
            </span>
            <div>
              <b>
                {sums.waitingCount} vendor payment{sums.waitingCount > 1 ? 's' : ''} awaiting verification
              </b>
              <small>
                {money(sums.waiting)} ·{' '}
                {admin ? 'Review the payment proof before confirming.' : 'Treasurer confirmation is pending.'}
              </small>
            </div>
            <button type="button" className="primary" onClick={() => jump('expenses', 'pending')}>
              {admin ? 'Review' : 'View'} <ArrowRight />
            </button>
          </div>
        )}
        {awaiting.length > 0 && (
          <>
            <header className="section-head">
              <h2>{volunteer ? 'My open claims' : 'Awaiting reimbursement'}</h2>
              <button
                type="button"
                className="action-link"
                onClick={() => jump('claims', volunteer ? 'open' : 'submitted')}
              >
                View all <ArrowRight />
              </button>
            </header>
            {claimTable(awaiting)}
          </>
        )}
        <header className="section-head">
          <h2>Recent paid expenses</h2>
          {recent.length > 0 && (
            <button type="button" className="action-link" onClick={() => jump('expenses', 'posted')}>
              View all <ArrowRight />
            </button>
          )}
        </header>
        {recent.length ? (
          expenseTable(recent)
        ) : (
          <Empty
            title="No expenses yet"
            text="Confirmed expenses appear here as they are recorded."
            action={
              write
                ? {
                    label: volunteer ? 'Submit claim' : 'Record expense',
                    run: () => open('Record an Expense'),
                  }
                : undefined
            }
          />
        )}
        {treasury && exceptions.length > 0 && (
          <>
            <header className="section-head">
              <h2>Budget exceptions</h2>
              <small>{exceptions.length} categories</small>
            </header>
            <div className="dn-links">
              {exceptions.map((b) => (
                <button
                  type="button"
                  key={b.child_category_id}
                  onClick={() => {
                    jump('expenses', 'posted');
                    setCategory(b.child_category_id);
                  }}
                >
                  <span>
                    <TriangleAlert />{' '}
                    <b>
                      {b.parent_name} · {b.child_name}
                    </b>
                    <small>
                      {b.allocation_paise === null
                        ? 'No budget allocated'
                        : `${money(b.actual_paise - b.allocation_paise)} over budget`}
                    </small>
                  </span>
                  <b>{money(b.actual_paise)}</b>
                  <ChevronRight />
                </button>
              ))}
            </div>
          </>
        )}
      </>
    );
  };
  const claimList = () => {
    const rows = filterClaims(claims, claimFilter, query);
    return (
      <>
        {toolbar('claims')}
        {rows.length ? (
          claimTable(rows)
        ) : (
          <Empty
            title="No claims found"
            text={
              claims.length
                ? 'Try another search or status filter.'
                : 'No reimbursement claims are recorded for this event.'
            }
            action={
              write && volunteer && !claims.length
                ? { label: 'Submit claim', run: () => open('Reimbursement') }
                : undefined
            }
          />
        )}
        <p className="dn-count">
          {rows.length} claim{rows.length === 1 ? '' : 's'}
        </p>
      </>
    );
  };
  const expenseList = () => {
    const rows = filterExpenses(list, expenseFilter, me.role, query);
    return (
      <>
        {toolbar('expenses')}
        {rows.length ? (
          expenseTable(rows)
        ) : (
          <Empty
            title="No expense records found"
            text={list.length ? 'Try another search or filter.' : 'No expenses are recorded for this event.'}
            action={
              write && !list.length
                ? { label: 'Record expense', run: () => open('Record an Expense') }
                : undefined
            }
          />
        )}
        <p className="dn-count">
          {rows.length} expense record{rows.length === 1 ? '' : 's'}
        </p>
      </>
    );
  };

  const claimFooter = (c: ClaimRow) => {
    if (treasury && c.status === 'submitted')
      return (
        <div className="dn-actions">
          <button type="button" className="secondary" onClick={() => setAction({ type: 'return', claim: c })}>
            Return
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => setAction({ type: 'reject-claim', claim: c })}
          >
            Reject
          </button>
          <button type="button" className="primary" onClick={() => setAction({ type: 'settle', claim: c })}>
            {c.claimed_amount_paise >= 200000 ? 'Approve and Settle' : 'Settle'}
          </button>
        </div>
      );
    if (treasury && c.status === 'returned')
      return (
        <div className="dn-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => setAction({ type: 'reject-claim', claim: c })}
          >
            Reject claim
          </button>
        </div>
      );
    if (write && volunteer && c.submitted_by_user_id === me.user_id && c.status === 'returned')
      return (
        <div className="dn-actions">
          <button type="button" className="primary" onClick={() => setAction({ type: 'resubmit', claim: c })}>
            Edit &amp; resubmit
          </button>
        </div>
      );
  };
  const recordFooter = (r: ExpenseRecord) => {
    if (!treasury) return undefined;
    if (r.status === 'pending' && verifiedElsewhere(r))
      return (
        <div className="dn-actions">
          <button
            type="button"
            className="primary"
            onClick={() => go('Donation', r.linked_kind ?? 'donation')}
          >
            Review in Donation <ArrowRight />
          </button>
        </div>
      );
    if (r.status === 'pending')
      return (
        <div className="dn-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => setAction({ type: 'reject-expense', record: r })}
          >
            Reject
          </button>
          <button type="button" className="primary" onClick={() => setAction({ type: 'verify', record: r })}>
            Verify payment
          </button>
        </div>
      );
    if (r.is_effective && r.linked_kind)
      return (
        <div className="dn-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => go('Donation', r.linked_kind ?? 'donation')}
          >
            View linked contribution <ArrowRight />
          </button>
        </div>
      );
    if (r.is_effective)
      return (
        <div className="dn-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => setAction({ type: 'correct', record: r })}
          >
            Edit expense
          </button>
        </div>
      );
  };

  return (
    <div className="dn ex">
      {!review && (
        <>
          {current.status === 'closed' && (
            <div className="dn-closed">
              <Lock /> This event is closed. Its records are read-only.
            </div>
          )}
          <div className="dn-tabs" role="tablist" aria-label="Views">
            {(
              [
                ['overview', 'Overview'],
                ['claims', claimsLabel],
                ['expenses', expensesLabel],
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
                {value === 'claims' && !member && sums.pendingClaimCount > 0 && (
                  <span className="count">{sums.pendingClaimCount}</span>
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
          ) : records.isPending || claimsQuery.isPending ? (
            <div className="skeleton" role="status">
              Loading expenses…
            </div>
          ) : (
            <div className="dn-view" key={tab}>
              {tab === 'overview' ? overview() : tab === 'claims' ? claimList() : expenseList()}
            </div>
          )}
        </>
      )}
      {selectedClaim && (
        <Drawer
          title="Claim details"
          subtitle={`${selectedClaim.submitted_by_name} · ${selectedClaim.vendor_name}`}
          onClose={() => setFocus(undefined)}
          footer={claimFooter(selectedClaim)}
        >
          <ClaimDetail
            c={selectedClaim}
            uid={uid}
            role={me.role}
            expense={list.find((r) => r.expense_id === selectedClaim.current_settlement_expense_id)}
            openExpense={openRecord}
          />
        </Drawer>
      )}
      {selectedRecord && (
        <Drawer
          title="Expense details"
          subtitle={`${selectedRecord.vendor_name} · ${selectedRecord.child_category_name}`}
          onClose={() => setFocus(undefined)}
          footer={recordFooter(selectedRecord)}
        >
          <ExpenseDetail
            r={selectedRecord}
            uid={uid}
            role={me.role}
            claim={claims.find((c) => c.claim_id === selectedRecord.claim_id)}
            records={list}
            openClaim={openClaim}
            openRecord={openRecord}
            openDonation={(kind) => go('Donation', kind)}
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
          {action?.type === 'settle' ? (
            <SettleClaim claim={action.claim} commands={commands} done={finish} min={min} />
          ) : action?.type === 'return' || action?.type === 'reject-claim' ? (
            <ReasonClaim
              claim={action.claim}
              kind={action.type === 'return' ? 'return' : 'reject'}
              commands={commands}
              done={finish}
            />
          ) : action?.type === 'resubmit' ? (
            <ExpenseForm
              mode="resubmit"
              me={me}
              uid={uid}
              event={current}
              claim={action.claim}
              done={finish}
            />
          ) : action?.type === 'verify' ? (
            <VerifyExpense record={action.record} commands={commands} done={finish} />
          ) : action?.type === 'reject-expense' ? (
            <RejectExpense record={action.record} commands={commands} done={finish} />
          ) : action?.type === 'correct' ? (
            <CorrectExpense record={action.record} commands={commands} done={finish} min={min} />
          ) : null}
        </Modal>
      )}
    </div>
  );
}
