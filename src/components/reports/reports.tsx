'use client';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Calendar,
  ChartNoAxesCombined,
  ChevronRight,
  Copy,
  FileChartColumn,
  HandHeart,
  History,
  Layers,
  Printer,
  ReceiptText,
  Search,
} from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { budgetData, planned } from '@/lib/data/budget';
import { donationData, type Kind } from '@/lib/data/donation';
import { expenseData } from '@/lib/data/expense';
import { funds, statusLabel, type Transfer, transferLabel } from '@/lib/data/funds';
import type { Activity, FinanceEvent, Profile } from '@/lib/data/home';
import { actionLabel, changeSummary, reportData } from '@/lib/data/reports';
import { dateLabel, money } from '@/lib/finance';
import { DonationModule } from '../donation/donation';
import { Drawer } from '../donation/drawer';
import { ExpenseModule } from '../expense/expense';
import { TransferDetail } from '../funds/funds';
import { ModuleNav, type NavItem } from '../module-nav';
import type { Navigate, Open } from '../nav';
import { Dropdown } from '../select';
import {
  contains,
  contributionRows,
  eventFigures,
  expenseRows,
  type Filters,
  inRange,
  noFilters,
  promiseTotals,
} from './model';

type Id = 'event' | 'year' | 'contributions' | 'expenses' | 'budget' | 'compare' | 'transfers' | 'audit';
const all: (NavItem & { id: Id })[] = [
  { id: 'event', label: 'Event summary', Icon: FileChartColumn },
  { id: 'year', label: 'Yearly summary', Icon: Calendar },
  { id: 'contributions', label: 'Donations & sponsorships', Icon: HandHeart },
  { id: 'expenses', label: 'Expense statement', Icon: ReceiptText },
  { id: 'budget', label: 'Budget vs actual', Icon: Layers },
  { id: 'compare', label: 'Year-on-year comparison', Icon: ChartNoAxesCombined },
  { id: 'transfers', label: 'Transfer history', Icon: ArrowLeftRight },
  { id: 'audit', label: 'Audit history', Icon: History },
];
const methodLabel = (m: string | null) =>
  m === 'upi' ? 'UPI' : m === 'bank_transfer' ? 'Bank transfer' : m === 'cash' ? 'Cash' : 'Direct to vendor';

type Row = { key: string; cells: ReactNode[]; open?: () => void };
function Table({ columns, rows, empty }: { columns: string[]; rows: Row[]; empty: string }) {
  if (!rows.length) return <p className="empty">{empty}</p>;
  return (
    <>
      <div className="rp-tablewrap">
        <table className="rp-table">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c}>{c}</th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={r.open ? 'clickable' : undefined} onClick={r.open}>
                {r.cells.map((c, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
                  <td key={i}>{c}</td>
                ))}
                <td className="chev">
                  {r.open && (
                    <button type="button" aria-label={`Open ${String(r.cells[0])}`} onClick={r.open}>
                      <ChevronRight />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="rp-cards">
        {rows.map((r) => (
          <div key={r.key} className={`rp-card${r.open ? ' clickable' : ''}`}>
            <b>{r.cells[0]}</b>
            {r.cells.slice(1).map((c, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
              <div key={i}>
                <span>{columns[i + 1]}</span>
                <strong>{c}</strong>
              </div>
            ))}
            {r.open && (
              <button type="button" className="rp-card-open" onClick={r.open}>
                View details <ChevronRight />
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
const Tiles = ({ items, highlight }: { items: [string, string][]; highlight?: string }) => (
  <div className="rp-tiles">
    {items.map(([l, v]) => (
      <div key={l} className={l === highlight ? 'hl' : undefined}>
        <span>{l}</span>
        <strong>{v}</strong>
      </div>
    ))}
  </div>
);
const Facts = ({ title, items }: { title: string; items: [string, string][] }) => (
  <section className="rp-facts">
    <h4>{title}</h4>
    <dl>
      {items.map(([l, v]) => (
        <div key={l}>
          <dt>{l}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  </section>
);

function FilterBar({
  f,
  set,
  methods,
  types,
}: {
  f: Filters;
  set: (f: Filters) => void;
  methods?: boolean;
  types?: boolean;
}) {
  return (
    <div className="rp-filters">
      <label className="rp-search">
        <Search />
        <input
          type="search"
          placeholder="Search names or categories"
          aria-label="Search records"
          value={f.query}
          onChange={(e) => set({ ...f, query: e.target.value })}
        />
      </label>
      {types && (
        <label>
          <span>Type</span>
          <Dropdown
            aria-label="Contribution type"
            value={f.type}
            onChange={(e) => set({ ...f, type: e.target.value })}
          >
            <option value="all">All contributions</option>
            <option value="donation">Donations</option>
            <option value="sponsorship">Sponsorships</option>
          </Dropdown>
        </label>
      )}
      <label>
        <span>From</span>
        <input
          type="date"
          aria-label="From date"
          value={f.from}
          onChange={(e) => set({ ...f, from: e.target.value })}
        />
      </label>
      <label>
        <span>To</span>
        <input
          type="date"
          aria-label="To date"
          value={f.to}
          onChange={(e) => set({ ...f, to: e.target.value })}
        />
      </label>
      {methods && (
        <label>
          <span>Payment method</span>
          <Dropdown
            aria-label="Payment method"
            value={f.method}
            onChange={(e) => set({ ...f, method: e.target.value })}
          >
            <option value="all">All methods</option>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="bank_transfer">Bank transfer</option>
            <option value="direct">Direct to vendor</option>
          </Dropdown>
        </label>
      )}
    </div>
  );
}

// Append-only change history. Names and values are shown exactly as far as the database allows for the role.
export function AuditHistory({ me, uid }: { me: Profile; uid: string }) {
  const admin = me.role === 'treasurer_admin';
  const [filters, setFilters] = useState<Filters>(noFilters);
  const audit = useQuery({ queryKey: ['rp-audit', uid, me.role], queryFn: reportData.audit });
  if (audit.error) return <p role="alert">{audit.error.message}</p>;
  if (audit.isPending)
    return (
      <p className="empty" role="status">
        Loading the history…
      </p>
    );
  const rows = audit.data.filter(
    (a) =>
      inRange(a.changed_at.slice(0, 10), filters) &&
      contains(filters, a.action, a.actor_name, a.reason, a.entity_kind),
  );
  return (
    <>
      <FilterBar f={filters} set={setFilters} />
      <Table
        columns={['Action', 'Recorded by', 'Date', 'Details']}
        empty="No audit entries match."
        rows={rows.map((a) => {
          const changes = admin ? changeSummary(a) : [];
          return {
            key: a.id,
            cells: [
              actionLabel(a.action),
              a.actor_name ?? '—',
              dateLabel(a.changed_at.slice(0, 10)),
              <span key="d">
                {a.reason ?? ''}
                {changes.slice(0, 3).map((c) => (
                  <small key={c} className="rp-change">
                    {c}
                  </small>
                ))}
              </span>,
            ],
          };
        })}
      />
    </>
  );
}

type Drill =
  | { module: 'donation'; kind: Kind; id: string }
  | { module: 'expense'; id: string }
  | { module: 'transfer'; id: string };
type Statement = { kind: Kind; party: string };

export function ReportsModule({
  me,
  uid,
  current,
  activity,
  go,
  open,
  done,
}: {
  me: Profile;
  uid: string;
  current: FinanceEvent;
  activity: Activity[];
  go: Navigate;
  open: Open;
  done: (message: string) => void;
}) {
  const admin = me.role === 'treasurer_admin';
  const volunteer = me.role === 'volunteer';
  const id = current.event_id;
  const key = [uid, me.role];
  const list = all.filter((r) => (r.id === 'transfers' ? admin : r.id === 'audit' ? !volunteer : true));
  const [report, setReport] = useState<Id>('event');
  const [filters, setFilters] = useState<Filters>(noFilters);
  const [drill, setDrill] = useState<Drill>();
  const [statement, setStatement] = useState<Statement>();
  const select = (next: string) => {
    setReport(next as Id);
    setFilters(noFilters);
  };
  const draft = current.status === 'draft';
  const on = (r: Id) => report === r && !draft;
  const summaries = useQuery({ queryKey: ['rp-events', ...key], queryFn: reportData.events });
  const years = useQuery({ queryKey: ['rp-years', ...key], queryFn: reportData.years });
  const promises = useQuery({
    queryKey: ['rp-promises', ...key, id],
    queryFn: async () => ({
      donation: await donationData.promises(id, 'donation'),
      sponsorship: await donationData.promises(id, 'sponsorship'),
    }),
    enabled: on('contributions'),
  });
  const payments = useQuery({
    queryKey: ['rp-payments', ...key, id],
    queryFn: async () => [
      ...(await donationData.payments(id, 'donation')).map((row) => ({ kind: 'donation' as const, row })),
      ...(await donationData.payments(id, 'sponsorship')).map((row) => ({
        kind: 'sponsorship' as const,
        row,
      })),
    ],
    enabled: on('contributions'),
  });
  const expenses = useQuery({
    queryKey: ['rp-expenses', ...key, id],
    queryFn: () => expenseData.records(id),
    enabled: on('expenses'),
  });
  const budget = useQuery({
    queryKey: ['rp-budget', ...key, id],
    queryFn: () => budgetData.lines(id),
    enabled: on('budget'),
  });
  const transfers = useQuery({
    queryKey: ['transfers', ...key],
    queryFn: funds.transfers,
    enabled: admin && on('transfers'),
  });
  const audit = useQuery({
    queryKey: ['rp-audit', ...key],
    queryFn: reportData.audit,
    enabled: report === 'audit',
  });

  const summary = summaries.data?.find((s) => s.event_id === id);
  const figures = eventFigures(summary, activity);
  const yearEvents = summaries.data?.filter((s) => s.year_number === current.year_number) ?? [];
  const yearRow = years.data?.find((y) => y.year_number === current.year_number);
  const title = list.find((r) => r.id === report)?.label ?? '';
  const subtitle =
    report === 'year' || report === 'compare'
      ? 'Financial year reporting'
      : `${current.event_name} · FY ${current.year_number}`;
  const error =
    summaries.error ??
    years.error ??
    promises.error ??
    payments.error ??
    expenses.error ??
    budget.error ??
    transfers.error ??
    audit.error;
  const busy = summaries.isPending || years.isPending;

  const pays = useMemo(() => contributionRows(payments.data ?? [], filters), [payments.data, filters]);
  const exps = useMemo(() => expenseRows(expenses.data ?? [], filters), [expenses.data, filters]);
  const allPromises = [...(promises.data?.donation ?? []), ...(promises.data?.sponsorship ?? [])];
  const pTotals = promiseTotals(allPromises);
  const promiseRows = (['donation', 'sponsorship'] as const).flatMap((kind) =>
    (promises.data?.[kind] ?? [])
      .filter((p) => (filters.type === 'all' || filters.type === kind) && contains(filters, p.party))
      .map((p) => ({ kind, p })),
  );

  const body = () => {
    if (draft)
      return <p className="empty">Financial reports become available after the event is activated.</p>;
    if (busy)
      return (
        <p className="empty" role="status">
          Loading the report…
        </p>
      );
    if (report === 'event')
      return (
        <>
          <Tiles
            highlight="Closing / current funds"
            items={[
              ['Opening funds', money(figures.opening)],
              ['Contributions', money(figures.contributions)],
              ['Actual expenditure', money(figures.spent)],
              ['Money collected by committee', money(figures.collected)],
              ['Committee-funded spending', money(figures.committeeSpent)],
              ['Closing / current funds', money(figures.closing)],
            ]}
          />
          <div className="rp-grid">
            <Facts
              title="Contributions"
              items={[
                ['Donations received', money(figures.donations)],
                ['Sponsorships received', money(figures.sponsorships)],
                ['Direct vendor contributions', money(figures.direct)],
              ]}
            />
            <Facts
              title="Expenditure"
              items={[
                ['Committee-funded expenses', money(figures.committeeSpent)],
                ['Donor / sponsor-funded expenses', money(figures.directSpent)],
                ['Actual expenditure', money(figures.spent)],
              ]}
            />
          </div>
          <p className="rp-note">
            Cash handovers and bank deposits are transfers: they never change total funds. Direct vendor
            payments count as contributions and as expenditure while leaving committee balances unchanged.
          </p>
        </>
      );
    if (report === 'year')
      return (
        <>
          <Tiles
            highlight="Closing / current funds"
            items={[
              ['Opening funds', money(yearRow?.opening_funds_paise ?? 0)],
              ['Total contributions', money(yearRow?.contributions_paise ?? 0)],
              ['Actual expenditure', money(yearRow?.expenditure_paise ?? 0)],
              ['Collected by committee', money(yearRow?.collections_paise ?? 0)],
              [
                'Committee-funded spending',
                money(
                  (yearRow?.collections_paise ?? 0) -
                    ((yearRow?.closing_or_current_balance_paise ?? 0) - (yearRow?.opening_funds_paise ?? 0)),
                ),
              ],
              ['Closing / current funds', money(yearRow?.closing_or_current_balance_paise ?? 0)],
            ]}
          />
          <div className="rp-section">
            <h3>Events in FY {current.year_number}</h3>
          </div>
          <Table
            columns={['Event', 'Status', 'Contributions', 'Actual expenses', 'Closing funds']}
            empty="No active or closed events in this year."
            rows={yearEvents.map((s) => ({
              key: s.event_id,
              cells: [
                s.event_name,
                s.status === 'active' ? 'Active' : 'Closed',
                money(s.contributions_paise),
                money(s.expenditure_paise),
                money(s.closing_or_current_balance_paise),
              ],
            }))}
          />
          <p className="rp-note">
            Opening and closing figures are carry-forward balances: the year opens with its first event and
            closes with its last.
          </p>
        </>
      );
    if (report === 'contributions') {
      const people = (kind: Kind, party: string) => setStatement({ kind, party });
      return (
        <>
          <Tiles
            items={[
              ['Total promised', money(pTotals.promised)],
              ['Confirmed contributions', money(pTotals.confirmed)],
              ['Outstanding promises', money(pTotals.outstanding)],
            ]}
          />
          {volunteer ? (
            <Table
              columns={['Contribution', 'Amount']}
              empty="Nothing confirmed yet."
              rows={[
                { key: 'd', cells: ['Donations', money(figures.donations)] },
                { key: 's', cells: ['Sponsorships', money(figures.sponsorships)] },
              ]}
            />
          ) : (
            <>
              <FilterBar f={filters} set={setFilters} methods types />
              <div className="rp-section">
                <h3>Payment records</h3>
              </div>
              <Table
                columns={['Donor / sponsor', 'Type', 'Date', 'Method', 'Amount']}
                empty="No matching payments."
                rows={pays.map(({ kind, row }) => ({
                  key: row.payment_id,
                  cells: [
                    row.party_name,
                    kind === 'donation' ? 'Donation' : 'Sponsorship',
                    dateLabel(row.paid_on),
                    methodLabel(row.destination === 'vendor' ? null : row.payment_method),
                    money(row.amount_paise),
                  ],
                  open: () => setDrill({ module: 'donation', kind, id: row.payment_id }),
                }))}
              />
              <div className="rp-section">
                <h3>Promise statement</h3>
                <span className="rp-muted">All dates</span>
              </div>
              <Table
                columns={['Donor / sponsor', 'Type', 'Promised', 'Received', 'Outstanding']}
                empty="No matching promises."
                rows={promiseRows.map(({ kind, p }) => ({
                  key: p.promise_id,
                  cells: [
                    p.party,
                    kind === 'donation' ? 'Donation' : 'Sponsorship',
                    money(p.promised_paise),
                    money(p.fulfilled_paise),
                    p.cancelled_at ? 'Cancelled' : money(p.open_paise),
                  ],
                  open: () => people(kind, p.party),
                }))}
              />
            </>
          )}
        </>
      );
    }
    if (report === 'expenses')
      return (
        <>
          <Tiles
            items={[
              ['Actual expenditure', money(figures.spent)],
              ['Committee funded', money(figures.committeeSpent)],
              ['Donor / sponsor funded', money(figures.directSpent)],
            ]}
          />
          <FilterBar f={filters} set={setFilters} methods />
          <Table
            columns={['Vendor', 'Category', 'Date', 'Funding / method', 'Amount']}
            empty="No matching expenses."
            rows={exps.map((r) => ({
              key: r.expense_id,
              cells: [
                r.vendor_name,
                `${r.parent_category_name} → ${r.child_category_name}`,
                dateLabel(r.paid_on),
                r.funding_class === 'donor_direct'
                  ? 'Donor direct'
                  : r.funding_class === 'sponsor_direct'
                    ? 'Sponsor direct'
                    : methodLabel(r.payment_method),
                money(r.amount_paise),
              ],
              open: () => setDrill({ module: 'expense', id: r.expense_id }),
            }))}
          />
        </>
      );
    if (report === 'budget') {
      const lines = budget.data ?? [];
      const plan = lines.reduce((n, l) => n + planned(l), 0);
      return (
        <>
          <Tiles
            items={[
              ['Planned', money(plan)],
              ['Actual expenses', money(figures.spent)],
              ['Remaining after expenses', money(plan - figures.spent)],
            ]}
          />
          <Table
            columns={['Parent → child category', 'Planned', 'Actual', 'Remaining']}
            empty="No budget categories for this event."
            rows={lines.map((l) => ({
              key: l.child_category_id,
              cells: [
                `${l.parent_name} → ${l.child_name}`,
                l.allocation_paise === null ? 'Not set' : money(l.allocation_paise),
                money(l.actual_paise),
                l.allocation_paise === null ? '—' : money(l.allocation_paise - l.actual_paise),
              ],
              open: () => go('Budget'),
            }))}
          />
        </>
      );
    }
    if (report === 'compare')
      return (
        <Table
          columns={[
            'Financial year',
            'Contributions',
            'Committee collections',
            'Actual expenses',
            'Closing funds',
          ]}
          empty="No years to compare yet."
          rows={(years.data ?? [])
            .slice()
            .sort((a, b) => b.year_number - a.year_number)
            .map((y) => ({
              key: String(y.year_number),
              cells: [
                `FY ${y.year_number}`,
                money(y.contributions_paise),
                money(y.collections_paise),
                money(y.expenditure_paise),
                money(y.closing_or_current_balance_paise),
              ],
            }))}
        />
      );
    if (report === 'transfers') {
      const rows = (transfers.data ?? []).filter(
        (t) =>
          t.event_id === id &&
          t.entry_kind === 'original' &&
          inRange(t.transfer_on, filters) &&
          contains(filters, t.from_holder_name, t.to_holder_name, transferLabel(t.transfer_kind)),
      );
      return (
        <>
          <FilterBar f={filters} set={setFilters} />
          <Table
            columns={['Date', 'From', 'To', 'Method', 'Status', 'Amount']}
            empty="No transfers recorded for this event."
            rows={rows.map((t: Transfer) => ({
              key: t.transfer_id,
              cells: [
                dateLabel(t.transfer_on),
                t.from_holder_name,
                t.to_holder_name ?? 'Parbon bank',
                transferLabel(t.transfer_kind),
                statusLabel(t.status),
                money(t.amount_paise),
              ],
              open: () => setDrill({ module: 'transfer', id: t.transfer_id }),
            }))}
          />
        </>
      );
    }
    return <AuditHistory me={me} uid={uid} />;
  };

  const statementParty = statement
    ? (() => {
        const ps = (promises.data?.[statement.kind] ?? []).filter((p) => p.party === statement.party);
        const ledger = (payments.data ?? []).filter(
          ({ kind, row }) =>
            kind === statement.kind &&
            row.party_name === statement.party &&
            row.status === 'posted' &&
            row.is_effective,
        );
        return { totals: promiseTotals(ps), ledger };
      })()
    : undefined;
  const thanks =
    statement && statementParty && statementParty.totals.confirmed > 0
      ? `Dear ${statement.party},\n\nThank you for your ${statement.kind === 'donation' ? 'donation' : 'sponsorship'} of ${money(statementParty.totals.confirmed)} towards ${current.event_name} ${current.year_number}. We appreciate your support for Parbon Sanskritik Samitee.\n\nWith gratitude,\nParbon Sanskritik Samitee`
      : '';

  return (
    <div className="rp">
      <ModuleNav
        label="Reports"
        items={list}
        pinned={['event', 'budget']}
        selected={report}
        onSelect={select}
        noun="reports"
      />
      <section className="rp-sheet" aria-labelledby="rp-title">
        <div className="rp-print-title">Parbon Sanskritik Samitee</div>
        <header className="rp-head">
          <div>
            <h2 id="rp-title">{title}</h2>
            <p>{subtitle}</p>
          </div>
          {!volunteer && !draft && (
            <button type="button" className="ghost rp-pdf" onClick={() => window.print()}>
              <Printer /> Download PDF
            </button>
          )}
        </header>
        {error ? <p role="alert">{error.message}</p> : body()}
      </section>
      {statement && statementParty && (
        <Drawer
          title={`${statement.kind === 'donation' ? 'Donor' : 'Sponsor'} statement`}
          subtitle={`${statement.party} · ${current.event_name} ${current.year_number}`}
          onClose={() => setStatement(undefined)}
        >
          <Tiles
            items={[
              ['Promised', money(statementParty.totals.promised)],
              ['Confirmed', money(statementParty.totals.confirmed)],
              ['Outstanding', money(statementParty.totals.outstanding)],
            ]}
          />
          <Table
            columns={['Date', 'Method', 'Amount']}
            empty="No confirmed payments yet."
            rows={statementParty.ledger.map(({ row }) => ({
              key: row.payment_id,
              cells: [
                dateLabel(row.paid_on),
                methodLabel(row.destination === 'vendor' ? null : row.payment_method),
                money(row.amount_paise),
              ],
            }))}
          />
          {admin && thanks && (
            <section className="rp-thanks">
              <h3>Thank-you note preview</h3>
              <pre>{thanks}</pre>
              <button
                type="button"
                className="ghost"
                onClick={() =>
                  void navigator.clipboard?.writeText(thanks).then(() => done('Thank-you note copied'))
                }
              >
                <Copy /> Copy note
              </button>
            </section>
          )}
        </Drawer>
      )}
      {drill?.module === 'donation' && (
        <DonationModule
          key={drill.id}
          me={me}
          uid={uid}
          current={current}
          activity={activity}
          initialKind={drill.kind}
          open={open}
          review={{ focus: { type: 'payment', id: drill.id }, onExit: () => setDrill(undefined) }}
        />
      )}
      {drill?.module === 'expense' && (
        <ExpenseModule
          key={drill.id}
          me={me}
          uid={uid}
          current={current}
          open={open}
          go={go}
          review={{ focus: { type: 'expense', id: drill.id }, onExit: () => setDrill(undefined) }}
        />
      )}
      {drill?.module === 'transfer' &&
        (() => {
          const t = transfers.data?.find((x) => x.transfer_id === drill.id);
          return t ? (
            <TransferDetail
              t={t}
              me={me}
              uid={uid}
              current={current}
              close={() => setDrill(undefined)}
              done={(m) => {
                setDrill(undefined);
                done(m);
              }}
            />
          ) : null;
        })()}
    </div>
  );
}
