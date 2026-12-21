import { useMutation } from '@tanstack/react-query';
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
  type LucideIcon,
  ReceiptText,
  UserRound,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { entryWriter } from '@/lib/data/entries';
import type { Contact, Profile } from '@/lib/data/home';
import { today } from '@/lib/finance';
import type { Navigate, Open, Overlay } from './nav';
import { Dropdown } from './select';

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
        {choice(
          'Record Donation',
          'Money received, or paid straight to a vendor',
          HandHeart,
          'Record Donation',
        )}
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
        {choice(
          'Sponsorship Promise',
          'A contribution promised by a sponsor',
          Handshake,
          'Sponsorship Promise',
          true,
        )}
      </>
    );
  if (step === 'expense')
    return admin ? (
      <>
        {choice(
          'Record Vendor Payment',
          'The committee has paid the shop or vendor.',
          Wallet,
          'Vendor payment',
        )}
        {choice(
          'Record My Reimbursement',
          'You have already been paid back by the committee.',
          UserRound,
          'Reimbursement',
          true,
        )}
        <p className="menu-hint">
          Donor or sponsor paid the vendor? Use Record Contribution in the Donation module.
        </p>
      </>
    ) : (
      <>
        {choice(
          'Submit Claim',
          'You paid with your own money and need reimbursement.',
          UserRound,
          'Reimbursement',
        )}
        {choice(
          'Record Vendor Payment',
          'You paid a vendor using committee cash you hold.',
          Wallet,
          'Vendor payment',
          true,
        )}
        <p className="menu-hint">
          Donor or sponsor paid the vendor? Use Record Contribution in the Donation module.
        </p>
      </>
    );
  return (
    <>
      {choice('Record Contribution', 'A donation or sponsorship payment', HandHeart, 'Record Contribution')}
      {choice(
        'Record Promise',
        'A donation or sponsorship commitment',
        ClipboardList,
        'Record Promise',
        true,
      )}
      {choice(
        admin ? 'Record Expense' : 'Record Spending',
        admin ? 'A vendor payment or your own reimbursement' : 'Submit a claim or record a vendor payment',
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
      {!admin &&
        choice(
          'Transfer Cash to Parbon',
          'Move committee cash you hold',
          ArrowLeftRight,
          'Cash handovers and deposits',
          true,
        )}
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
              <button type="button" className="menu-item" onClick={() => open('Cash handovers and deposits')}>
                <Landmark />
                Deposit Cash to Bank
              </button>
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
  initial = '',
}: {
  label: string;
  name: string;
  contacts: Contact[];
  onChange?: (v: string) => void;
  value?: string;
  initial?: string;
}) {
  const [own, set] = useState(initial);
  const id = value ?? own;
  return (
    <>
      <label>
        {label}
        <Dropdown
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
        </Dropdown>
      </label>
      {id === 'new' && (
        <div className="pair">
          <label>
            {label} name
            <input required name={`${name}Name`} />
          </label>
          <label>
            Contact type
            <Dropdown name={`${name}Kind`}>
              <option value="person">Person</option>
              <option value="organisation">Organisation</option>
            </Dropdown>
          </label>
        </div>
      )}
    </>
  );
}
type Props = {
  me: Profile;
  uid: string;
  done: (msg: string, id?: string) => void;
};
// Creates a draft event; every other entry has its own module form.
export function EntryForm({ me, uid, done }: Props) {
  const writer = useMemo(() => entryWriter(uid, me.role), [uid, me.role]);
  const save = useMutation({
    mutationFn: (f: FormData) => writer('Create event', f),
    onSuccess: (r) => done('Draft event created', r.event_id),
  });
  return (
    <form
      className="entry"
      onSubmit={(e) => {
        e.preventDefault();
        if (!save.isPending) save.mutate(new FormData(e.currentTarget));
      }}
    >
      <label>
        Event name
        <input name="name" required />
      </label>
      <label>
        Financial year
        <input name="year" type="number" min="2000" max="2999" defaultValue={today().slice(0, 4)} required />
      </label>
      {save.error && <p role="alert">{save.error.message}</p>}
      <button type="submit" disabled={save.isPending} className="primary">
        {!save.isPending && <Check />}
        {save.isPending ? 'Saving…' : 'Create draft'}
      </button>
    </form>
  );
}
