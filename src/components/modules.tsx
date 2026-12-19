import { useQuery, useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import {
  core,
  type Activity,
  type FinanceEvent,
  type Holder,
  type Profile,
  type Snapshot,
  type Task,
} from '@/lib/data/home';
import { command } from '@/lib/data/entries';
import { dateLabel, roles, money, taskGroup, totals } from '@/lib/finance';
import type { Open, Page } from './nav';
import { Claims, ActivityList, metrics } from './home/dashboard';

export function Queue({ tasks }: { tasks: Task[] }) {
  return tasks.length ? (
    tasks.map((t) => (
      <div className="row" key={t.item_kind + t.entity_id}>
        <span className="grow">
          <b>{taskGroup(t)}</b>
          <small>
            {t.detail}
            {t.item_date && ` · ${dateLabel(t.item_date)}`}
          </small>
        </span>
        <b>{money(t.amount_paise)}</b>
      </div>
    ))
  ) : (
    <p className="empty">Nothing awaiting review.</p>
  );
}
type Props = {
  initialFilter: string;
  page: Page;
  me: Profile;
  current?: FinanceEvent;
  holders: Holder[];
  data?: Snapshot;
  inspect: (a: Activity) => void;
  open: Open;
  done: (msg: string, id?: string) => void;
};
export function Modules({ initialFilter, page, me, current, holders, data, inspect, open, done }: Props) {
  const [filter, set] = useState(initialFilter);
  const id = current?.event_id ?? '';
  const admin = me.role === 'treasurer_admin';
  const write = current?.status === 'active' && me.role !== 'member_auditor';
  const users = useQuery({
    queryKey: ['users', me.user_id],
    queryFn: core.users,
    enabled: admin && page === 'Administration',
  });
  const budget = useQuery({
    queryKey: ['budget', me.user_id, me.role, id],
    queryFn: () => core.budget(id),
    enabled: page === 'Budget' && !!id,
  });
  const activate = useMutation({
    mutationFn: () => command('activate_event', { p_event_id: id }),
    onSuccess: () => done('Event activated', id),
  });
  const list = data?.activity ?? [];
  const sums = totals(list);
  const error = users.error || budget.error || activate.error;
  return (
    <section className="card panel enter">
      {error && <p role="alert">{error.message}</p>}
      {page === 'Administration' && admin ? (
        <>
          <header>
            <h2>Events</h2>
            <button type="button" className="link" onClick={() => open('Create event')}>
              Create event
            </button>
          </header>
          {current && (
            <div className="row">
              <span className="grow">
                {current.event_name} · {current.status}
              </span>
              {current.status === 'draft' && (
                <button
                  type="button"
                  className="primary"
                  disabled={activate.isPending}
                  onClick={() => activate.mutate()}
                >
                  Activate event
                </button>
              )}
            </div>
          )}
          <h2>Committee users</h2>
          {users.data?.map((u) => (
            <div key={u.user_id} className="row">
              <span className="grow">{u.display_name}</span>
              <small>
                {roles[u.role]}
                {!u.is_active && ' · Inactive'}
              </small>
            </div>
          ))}
        </>
      ) : page === 'Fund Management' && admin ? (
        <>
          <header>
            <h2>Cash by holder</h2>
            {write && (
              <button type="button" className="link" onClick={() => open('Cash handovers and deposits')}>
                Transfer cash
              </button>
            )}
          </header>
          {holders.map((h) => (
            <div className="row" key={h.holder_user_id}>
              <span className="grow">
                <b>{h.holder_name}</b>
                <small>{roles[h.holder_role]}</small>
              </span>
              <b>{money(h.custody_paise)}</b>
            </div>
          ))}
        </>
      ) : !current || !data ? (
        <p className="empty">No event selected.</p>
      ) : page === 'Budget' ? (
        <>
          <header>
            <h2>Actual vs planned</h2>
            {admin && current.status !== 'closed' && (
              <button type="button" className="link" onClick={() => open('Add category')}>
                Add category
              </button>
            )}
          </header>
          {budget.isPending ? (
            'Loading categories…'
          ) : budget.data?.length ? (
            budget.data.map((b) => (
              <div key={b.child_category_id} className="row">
                <span className="grow">
                  <b>{b.child_name}</b>
                  <small>{b.parent_name}</small>
                </span>
                <span className={b.is_over_budget || b.is_unbudgeted ? 'negative' : ''}>
                  {money(b.actual_paise)} /{' '}
                  {b.allocation_paise === null ? 'Unallocated' : money(b.allocation_paise)}
                </span>
              </div>
            ))
          ) : (
            <p className="empty">No budget categories yet.</p>
          )}
        </>
      ) : page === 'Action Centre' ? (
        <Queue tasks={data.tasks} />
      ) : page === 'My Activity' ? (
        <>
          <h2>Reimbursement requests</h2>
          <Claims claims={data.claims} />
          <h2>My posted entries</h2>
          <ActivityList dates items={data.personal} inspect={inspect} />
        </>
      ) : (
        <>
          <header>
            <h2>{current.event_name}</h2>
            {page === 'Donation' && (
              <select aria-label="Contribution type" value={filter} onChange={(e) => set(e.target.value)}>
                <option value="all">All receipts</option>
                <option value="donation">Donations</option>
                <option value="sponsorship">Sponsorships</option>
              </select>
            )}
            {write && page !== 'Reports' && (
              <button
                type="button"
                className="link"
                onClick={() =>
                  open(
                    page === 'Expenses'
                      ? 'Record an Expense'
                      : filter === 'sponsorship'
                        ? 'Sponsorships'
                        : 'Record a Donation',
                  )
                }
              >
                Record
              </button>
            )}
          </header>
          {page === 'Reports' &&
            metrics.map((m) => (
              <div className="row" key={m.kind}>
                <span className="grow">{m.label}</span>
                <b>{money(sums[m.kind])}</b>
              </div>
            ))}
          <ActivityList
            dates
            items={list.filter(
              (a) =>
                page === 'Reports' ||
                (page === 'Expenses'
                  ? a.activity_kind === 'expense'
                  : a.activity_kind !== 'expense' && (filter === 'all' || filter === a.activity_kind)),
            )}
            inspect={inspect}
          />
        </>
      )}
    </section>
  );
}
