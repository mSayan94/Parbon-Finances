import { useMemo, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Ellipsis,
  HandHeart,
  Handshake,
  Landmark,
  Paperclip,
  type LucideIcon,
  ReceiptText,
  UserRound,
  Wallet,
} from 'lucide-react';
import { entryWriter, type Mode } from '@/lib/data/entries';
import { core, type Contact, type Holder, type FinanceEvent, type Profile } from '@/lib/data/home';
import { money, today } from '@/lib/finance';
import { entryPresets, type EntryPreset, type Navigate, type Open, type Overlay } from './nav';

const treasuryActions = [
  ['Cash handover', ArrowLeftRight, 'Cash handovers and deposits'],
  ['Deposit cash to bank', Landmark, 'Deposit cash to bank'],
] as const;

export type MenuStep = 'main' | 'contribution' | 'promise' | 'expense';
export function QuickMenu({
  step,
  open,
  admin,
  go,
}: {
  step: MenuStep;
  open: Open;
  admin: boolean;
  go: Navigate;
}) {
  const [expanded, setExpanded] = useState(false);
  const choice = (label: string, description: string, Icon: LucideIcon, to: Overlay, neutral = false) => (
    <button
      type="button"
      className={neutral ? 'choice neutral' : 'choice'}
      aria-label={label}
      onClick={() => open(to)}
    >
      <span className="choice-icon">
        <Icon />
      </span>
      <span className="choice-text">
        <b>{label}</b>
        <small>{description}</small>
      </span>
      <ChevronRight />
    </button>
  );
  if (step === 'contribution')
    return (
      <>
        {choice('Record Donation', 'Money received, or paid straight to a vendor', HandHeart, 'Record Donation')}
        {choice(
          'Record Sponsorship',
          'Sponsor payment to the committee or a vendor',
          Handshake,
          'Record Sponsorship',
          true,
        )}
      </>
    );
  if (step === 'promise')
    return (
      <>
        {choice('Donation Promise', 'Money promised by a donor', HandHeart, 'Donation Promise')}
        {choice('Sponsorship Promise', 'A contribution promised by a sponsor', Handshake, 'Sponsorship Promise', true)}
      </>
    );
  if (step === 'expense')
    return (
      <>
        {choice(
          admin ? 'Paid from my own money' : 'Submit Claim',
          admin ? 'Record your own reimbursement' : 'Request money back from the Treasurer',
          UserRound,
          'Reimbursement',
        )}
        {choice(
          'Paid using committee money',
          'Record an actual vendor payment',
          Wallet,
          'Vendor payment',
          true,
        )}
      </>
    );
  return (
    <>
      {choice('Record Contribution', 'A donation or sponsorship payment', HandHeart, 'Record Contribution')}
      {choice('Record Promise', 'A donation or sponsorship commitment', ClipboardList, 'Record Promise', true)}
      {choice(
        admin ? 'Record Expense' : 'Expenses & claims',
        admin ? 'Submit a bill or record a vendor payment' : 'Claim money back or record a vendor payment',
        ReceiptText,
        'Record an Expense',
        true,
      )}
      <div className="menu-links">
        <button type="button" className="action-link" onClick={() => go('Donation')}>
          View donations <ArrowRight />
        </button>
        <button type="button" className="action-link" onClick={() => go('Expenses')}>
          View {admin ? 'expenses' : 'claims'} <ArrowRight />
        </button>
      </div>
      {admin && (
        <>
          <div className="menu-divider" />
          <button
            type="button"
            className="menu-item more-trigger"
            aria-expanded={expanded}
            aria-controls="other-actions"
            onClick={() => setExpanded(!expanded)}
          >
            <Ellipsis />
            <span>Other actions</span>
            <ChevronDown />
          </button>
          <div id="other-actions" className={expanded ? 'other open' : 'other'} inert={!expanded}>
            <div className="more-list">
              {treasuryActions.map(([label, Icon, to]) => (
                <button type="button" key={to} className="menu-item" onClick={() => open(to)}>
                  <Icon />
                  {label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </>
  );
}
export function Party({
  label,
  name,
  contacts,
  onChange,
  value,
}: {
  label: string;
  name: string;
  contacts: Contact[];
  onChange?: (v: string) => void;
  value?: string;
}) {
  const [own, set] = useState('');
  const id = value ?? own;
  return (
    <>
      <label>
        {label}
        <select
          name={name}
          required
          value={id}
          onChange={(e) => {
            set(e.target.value);
            onChange?.(e.target.value);
          }}
        >
          <option value="">Select {label.toLowerCase()}</option>
          <option value="new">+ New contact</option>
          {contacts.map((c) => (
            <option key={c.contact_id} value={c.contact_id}>
              {c.display_name}
            </option>
          ))}
        </select>
      </label>
      {id === 'new' && (
        <div className="pair">
          <label>
            {label} name
            <input required name={`${name}Name`} />
          </label>
          <label>
            Contact type
            <select name={`${name}Kind`}>
              <option value="person">Person</option>
              <option value="organisation">Organisation</option>
            </select>
          </label>
        </div>
      )}
    </>
  );
}
type Props = {
  mode: Mode | EntryPreset;
  me: Profile;
  uid: string;
  event?: FinanceEvent;
  holders: Holder[];
  done: (msg: string, id?: string) => void;
};
export function EntryForm({ mode: action, me, uid, event, holders, done }: Props) {
  const mode = action === 'Deposit cash to bank' ? entryPresets[action] : action;
  const [kind, setKind] = useState(
    action === 'Deposit cash to bank' ? 'bank_deposit' : 'cash_handover',
  );
  const [parent, setParent] = useState('');
  const [from, setFrom] = useState('');
  const admin = me.role === 'treasurer_admin';
  const create = mode === 'Create event',
    add = mode === 'Add category',
    transfer = mode === 'Cash handovers and deposits';
  const claim = mode === 'Reimbursement',
    expense = mode === 'Vendor payment';
  const cost = claim || expense;
  const proof = expense || (claim && admin) || (transfer && kind !== 'cash_handover');
  const id = event?.event_id ?? '';
  const contacts = useQuery({
    queryKey: ['contacts', uid],
    queryFn: core.contacts,
    enabled: cost,
  });
  const categories = useQuery({
    queryKey: ['budget', me.user_id, me.role, id],
    queryFn: () => core.budget(id),
    enabled: cost || add,
  });
  const users = useQuery({
    queryKey: ['users', me.user_id],
    queryFn: core.users,
    enabled: admin && transfer,
  });
  const writer = useMemo(() => entryWriter(uid, me.role, id), [uid, me.role, id]);
  const save = useMutation({
    mutationFn: (f: FormData) => writer(mode, f),
    onSuccess: (r) => {
      const message = create
        ? 'Draft event created'
        : add
          ? 'Category added'
          : r.status === 'pending'
            ? 'Submitted for verification'
            : claim
              ? admin
                ? 'Reimbursement settled'
                : 'Claim submitted'
              : 'Entry recorded';
      done(
        message + (r.warnings?.length ? ' · Possible duplicate detected' : ''),
        create ? r.event_id : undefined,
      );
    },
  });
  const error = save.error || contacts.error || categories.error || users.error;
  const year = event?.year_number;
  const dates = {
    min: `${year}-01-01`,
    max: `${year}-12-31`,
    defaultValue: year === Number(today().slice(0, 4)) ? today() : '',
  };
  const holder = holders.find((h) => h.holder_user_id === from);
  const fixed = holder?.holder_role === 'volunteer';
  const amount = (
    <label>
      {add ? 'Planned amount (optional)' : 'Amount'} (₹)
      <input
        type="text"
        inputMode="decimal"
        name="amount"
        required={!add}
        pattern="[0-9]+([.][0-9]{1,2})?"
        placeholder="0.00"
        key={from}
        readOnly={fixed}
        defaultValue={fixed ? holder.custody_paise / 100 : ''}
      />
    </label>
  );
  return (
    <form
      className="entry"
      onSubmit={(e) => {
        e.preventDefault();
        if (!save.isPending) save.mutate(new FormData(e.currentTarget));
      }}
    >
      {event && (
        <p>
          {event.event_name} · FY {year}
        </p>
      )}
      {create ? (
        <>
          <label>
            Event name
            <input name="name" required />
          </label>
          <label>
            Financial year
            <input
              name="year"
              type="number"
              min="2000"
              max="2999"
              defaultValue={today().slice(0, 4)}
              required
            />
          </label>
        </>
      ) : add ? (
        <>
          <label>
            Category group
            <select name="parent" onChange={(e) => setParent(e.target.value)}>
              <option value="">New group</option>
              {[...new Map(categories.data?.map((c) => [c.parent_category_id, c.parent_name]))].map(
                ([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ),
              )}
            </select>
          </label>
          {!parent && (
            <label>
              Group name
              <input name="group" required />
            </label>
          )}
          <label>
            Category name
            <input name="name" required />
          </label>
          {amount}
        </>
      ) : (
        <>
          {cost && (
            <>
              <Party label="Vendor" name="vendor" contacts={contacts.data ?? []} />
              <label>
                Budget category
                <select name="category" required>
                  <option value="">Choose category</option>
                  {categories.data?.map((c) => (
                    <option key={c.child_category_id} value={c.child_category_id}>
                      {c.parent_name} · {c.child_name}
                    </option>
                  ))}
                </select>
              </label>
              {categories.data?.length === 0 && (
                <p>
                  {admin
                    ? 'Add a category under Budget first.'
                    : 'Ask your Treasurer to add a budget category.'}
                </p>
              )}
            </>
          )}
          {transfer && (
            <>
              <label>
                Transfer type
                <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="cash_handover">Cash handover</option>
                  <option value="upi_handover">UPI handover</option>
                  <option value="bank_deposit">Bank deposit</option>
                </select>
              </label>
              <label>
                From
                <select name="from" required onChange={(e) => setFrom(e.target.value)}>
                  <option value="">Choose a cash holder</option>
                  {holders
                    .filter((h) => h.custody_paise > 0)
                    .map((h) => (
                      <option key={h.holder_user_id} value={h.holder_user_id}>
                        {h.holder_name} · {money(h.custody_paise)}
                      </option>
                    ))}
                </select>
              </label>
              {kind === 'cash_handover' && (
                <label>
                  To
                  <select name="to" required>
                    <option value="">Choose recipient</option>
                    {users.data
                      ?.filter((u) => u.is_active && u.user_id !== from)
                      .map((u) => (
                        <option key={u.user_id} value={u.user_id}>
                          {u.display_name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            </>
          )}
          <div className="pair">
            {amount}
            <label>
              {claim ? 'Bill date' : 'Payment date'}
              <input type="date" name="date" required {...dates} />
            </label>
          </div>
          {claim && (
            <label>
              <Paperclip /> Vendor bill · Required
              <input type="file" name="bill" required />
            </label>
          )}
          {claim && admin && (
            <>
              <p>Record a completed reimbursement from committee funds.</p>
              <label>
                Settlement date
                <input type="date" name="settled" required {...dates} />
              </label>
            </>
          )}
          {!transfer && (!claim || admin) && (
            <label>
              {claim ? 'Settlement method' : 'Payment method'}
              <select name="method">
                <option value="cash">{expense && !admin ? 'Committee cash I hold' : 'Cash'}</option>
                {(!expense || admin) && (
                  <>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank transfer</option>
                  </>
                )}
              </select>
            </label>
          )}
          {proof && (
            <>
              <label>
                <Paperclip /> Payment proof · Required
                <input type="file" name="payment_proof" required />
              </label>
              <label>
                Payment reference (optional)
                <input name="reference" />
              </label>
            </>
          )}
          {(claim || expense) && (
            <label>
              Comments (optional)
              <input name="comments" />
            </label>
          )}
        </>
      )}
      {error && <p role="alert">{error.message}</p>}
      <button
        type="submit"
        disabled={save.isPending || contacts.isFetching || categories.isFetching}
        className="primary"
      >
        {!save.isPending && <Check />}
        {save.isPending
          ? 'Saving…'
          : create
            ? 'Create draft'
            : add
              ? 'Add category'
              : claim
                ? admin
                  ? 'Record settlement'
                  : 'Submit claim'
                : 'Record payment'}
      </button>
    </form>
  );
}
