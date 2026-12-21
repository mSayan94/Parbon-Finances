import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { type BudgetCommands, budgetData, parseAllocation } from '@/lib/data/budget';
import type { FinanceEvent } from '@/lib/data/home';
import { money } from '@/lib/finance';
import { ActionForm, note, reasonField } from '../donation/actions';
import { Dropdown } from '../select';
import { filterGroups, groupLines } from './model';

type Done = (message: string) => void;
const nameField = (label: string, value = '', placeholder = '') => (
  <label>
    {label}
    <input
      name="name"
      required
      maxLength={80}
      defaultValue={value}
      placeholder={placeholder}
      autoComplete="off"
    />
  </label>
);

export function AddParent({
  event,
  commands,
  done,
}: {
  event: FinanceEvent;
  commands: BudgetCommands;
  done: Done;
}) {
  return (
    <ActionForm
      label="Add parent category"
      success="Parent category added"
      done={done}
      submit={(f) => commands.addParent(event.event_id, String(f.get('name')))}
    >
      {nameField('Parent category name', '', 'e.g. Puja Setup')}
      {note('A parent groups child categories. Add its first child category next.')}
    </ActionForm>
  );
}

export function AddChild({
  parents,
  initial,
  commands,
  done,
}: {
  parents: { id: string; name: string }[];
  initial?: string;
  commands: BudgetCommands;
  done: Done;
}) {
  return (
    <ActionForm
      label="Add category"
      success="Category added"
      done={done}
      submit={(f) => {
        const raw = String(f.get('plan') ?? '');
        const plan = parseAllocation(raw);
        if (plan === undefined)
          throw new Error('Enter an amount of 0 or more with up to two decimal places, or leave it blank.');
        return commands.addChild(String(f.get('parent')), String(f.get('name')), plan);
      }}
    >
      <label>
        Parent category
        <Dropdown name="parent" required defaultValue={initial ?? ''}>
          <option value="">Select parent</option>
          {parents.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Dropdown>
      </label>
      {nameField('Child category name', '', 'e.g. Décor')}
      <label>
        Planned amount (₹) · optional
        <input
          name="plan"
          inputMode="decimal"
          placeholder="Leave blank for no allocation"
          autoComplete="off"
        />
      </label>
      {note(
        'Blank means no allocation. Enter 0 for an explicit zero budget. Spending is still allowed in either case.',
      )}
    </ActionForm>
  );
}

export function RenameCategory({
  kind,
  id,
  current,
  commands,
  done,
}: {
  kind: 'parent' | 'child';
  id: string;
  current: string;
  commands: BudgetCommands;
  done: Done;
}) {
  return (
    <ActionForm
      label="Save name"
      success="Category renamed"
      done={done}
      submit={(f) =>
        kind === 'parent'
          ? commands.renameParent(id, String(f.get('name')))
          : commands.renameChild(id, String(f.get('name')))
      }
    >
      {nameField(kind === 'parent' ? 'Parent category name' : 'Child category name', current)}
      {note('Existing expenses, claims and history stay linked. The rename is recorded in budget history.')}
    </ActionForm>
  );
}

export function FinaliseBudget({
  event,
  plan,
  count,
  blank,
  commands,
  done,
}: {
  event: FinanceEvent;
  plan: number;
  count: number;
  blank: number;
  commands: BudgetCommands;
  done: Done;
}) {
  return (
    <ActionForm
      label="Finalise budget"
      success="Budget finalised"
      done={done}
      submit={() => commands.finalise(event.event_id)}
    >
      <div className="dn-sum">
        <span>Total planned budget</span>
        <strong>{money(plan)}</strong>
      </div>
      <p className="bd-muted">
        {count} child categories · {blank} with no allocation
      </p>
      {note(
        'Finalising locks category names, structure and allocations. Donations, claims and expenses continue as normal. Unlock it with a reason if a change is needed.',
      )}
      {blank > 0 &&
        note(
          `${blank} categories have no allocation. That is allowed; spending there is reported as unbudgeted.`,
        )}
      <label className="dn-check">
        <input type="checkbox" required />I have reviewed the categories and allocations
      </label>
    </ActionForm>
  );
}

export function UnlockBudget({
  event,
  commands,
  done,
}: {
  event: FinanceEvent;
  commands: BudgetCommands;
  done: Done;
}) {
  return (
    <ActionForm
      label="Unlock budget"
      success="Budget unlocked"
      done={done}
      submit={(f) => commands.unlock(event.event_id, String(f.get('reason')))}
    >
      {note(
        'Unlocking makes categories and allocations editable again. The reason is recorded in budget history.',
      )}
      {reasonField('Reason for unlocking')}
    </ActionForm>
  );
}

export function CopyCategories({
  event,
  events,
  uid,
  role,
  commands,
  done,
}: {
  event: FinanceEvent;
  events: FinanceEvent[];
  uid: string;
  role: string;
  commands: BudgetCommands;
  done: (message: string, eventId?: string) => void;
}) {
  const [source, setSource] = useState(event.event_id);
  const created = useRef<string | undefined>(undefined);
  const thisYear = new Date().getFullYear();
  const years = [
    ...new Set([thisYear - 1, thisYear, thisYear + 1, thisYear + 2, ...events.map((e) => e.year_number)]),
  ].sort((a, b) => b - a);
  const lines = useQuery({
    queryKey: ['bd-lines', uid, role, source],
    queryFn: () => budgetData.lines(source),
  });
  const parents = useQuery({
    queryKey: ['bd-parents', uid, role, source],
    queryFn: () => budgetData.parents(source),
  });
  const tree = groupLines(parents.data ?? [], lines.data ?? []);
  return (
    <ActionForm
      label="Create draft event"
      success="Draft event created with blank allocations"
      done={(message) => done(message, created.current)}
      submit={async (f) => {
        const made = await commands.copy(source, Number(f.get('year')), String(f.get('name')));
        created.current = made.event_id;
        return made;
      }}
    >
      <label>
        New event name
        <input name="name" required maxLength={80} autoComplete="off" placeholder="e.g. Cultural Evening" />
      </label>
      <div className="pair">
        <label>
          Financial year
          <Dropdown name="year" defaultValue={event.year_number + 1}>
            {years.map((y) => (
              <option key={y} value={y}>
                FY {y}
              </option>
            ))}
          </Dropdown>
        </label>
        <label>
          Copy categories from
          <Dropdown value={source} onChange={(e) => setSource(e.target.value)}>
            {events.map((e) => (
              <option key={e.event_id} value={e.event_id}>
                {e.event_name} · FY {e.year_number}
              </option>
            ))}
          </Dropdown>
        </label>
      </div>
      {note(
        'Only parent and child category names are copied. Every allocation starts blank, and no expenses, claims or donations are carried over.',
      )}
      <fieldset className="bd-copy-tree">
        <legend className="sr">Categories that will be copied</legend>
        {parents.isPending || lines.isPending ? (
          <p className="bd-muted">Loading categories…</p>
        ) : tree.length ? (
          filterGroups(tree, { q: '', parent: 'all', filter: 'all', treasurer: true }).map((g) => (
            <div key={g.id}>
              <b>{g.name}</b>
              {g.children.map((c) => (
                <small key={c.child_category_id}>{c.child_name}</small>
              ))}
            </div>
          ))
        ) : (
          <p className="bd-muted">The selected event has no categories to copy.</p>
        )}
      </fieldset>
    </ActionForm>
  );
}
