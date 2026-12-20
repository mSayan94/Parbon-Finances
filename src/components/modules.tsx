import type { FinanceEvent, Profile, Snapshot, Task } from '@/lib/data/home';
import { dateLabel, money, taskGroup } from '@/lib/finance';
import { ActionCentre } from './action/action';
import { BudgetModule } from './budget/budget';
import { DonationModule } from './donation/donation';
import { ExpenseModule } from './expense/expense';
import { ReportsModule } from './reports/reports';
import { AdminModule } from './admin/admin';
import type { Navigate, Open, Page } from './nav';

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
  uid: string;
  current?: FinanceEvent;
  events: FinanceEvent[];
  selectEvent: (id: string, message: string) => void;
  data?: Snapshot;
  open: Open;
  go: Navigate;
  done: (msg: string, id?: string) => void;
};
export function Modules({
  initialFilter,
  page,
  me,
  uid,
  current,
  events,
  selectEvent,
  data,
  open,
  go,
  done,
}: Props) {
  if (page === 'Administration' && me.role === 'treasurer_admin')
    return <AdminModule me={me} uid={uid} current={current} events={events} done={done} />;
  if (page === 'Donation' && current && data)
    return (
      <DonationModule
        me={me}
        uid={uid}
        current={current}
        activity={data.activity}
        initialKind={initialFilter}
        open={open}
      />
    );
  if (page === 'Budget' && current)
    return (
      <BudgetModule
        me={me}
        uid={uid}
        current={current}
        events={events}
        go={go}
        selectEvent={selectEvent}
        start={initialFilter === 'manage' ? 'manage' : 'overview'}
      />
    );
  if ((page === 'Action Centre' || page === 'My Activity') && current && data && me.role !== 'member_auditor')
    return (
      <ActionCentre
        me={me}
        uid={uid}
        current={current}
        tasks={data.tasks}
        activity={data.activity}
        open={open}
        go={go}
      />
    );
  if (page === 'Reports' && current && data)
    return (
      <ReportsModule
        me={me}
        uid={uid}
        current={current}
        activity={data.activity}
        go={go}
        open={open}
        done={done}
      />
    );
  if (page === 'Expenses' && current)
    return <ExpenseModule me={me} uid={uid} current={current} open={open} go={go} />;
  return (
    <section className="card panel enter">
      <p className="empty">No event selected.</p>
    </section>
  );
}
