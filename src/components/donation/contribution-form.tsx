import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, Clock, Paperclip, Store, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { donationData, type Kind } from '@/lib/data/donation';
import { entryWriter } from '@/lib/data/entries';
import { core, type FinanceEvent, type Profile } from '@/lib/data/home';
import { dateLabel, money, today } from '@/lib/finance';
import { Party } from '../add-menu';
import { Dropdown } from '../select';

export type Preset = { promise_id: string; party_id: string; open_paise: number };
type Props = {
  kind: Kind;
  promise: boolean;
  me: Profile;
  uid: string;
  event: FinanceEvent;
  preset?: Preset;
  done: (message: string) => void;
};
const methods = [
  ['upi', 'UPI'],
  ['cash', 'Cash'],
  ['bank_transfer', 'Bank transfer'],
] as const;

// One form for the four contribution entries: donation/sponsorship payment and promise.
export function ContributionForm({ kind, promise, me, uid, event, preset, done }: Props) {
  const sponsor = kind === 'sponsorship';
  const label = sponsor ? 'Sponsor' : 'Donor';
  const admin = me.role === 'treasurer_admin';
  const [party, setParty] = useState(preset?.party_id ?? '');
  const [promiseId, setPromiseId] = useState(preset?.promise_id ?? '');
  const [destination, setDestination] = useState<'committee' | 'vendor'>('committee');
  const [method, setMethod] = useState<string>('upi');
  const [exception, setException] = useState(false);
  const direct = destination === 'vendor';
  const contacts = useQuery({ queryKey: ['contacts', uid], queryFn: core.contacts });
  const promises = useQuery({
    queryKey: ['promises', uid, event.event_id, kind],
    queryFn: () => donationData.promises(event.event_id, kind),
    enabled: !promise,
  });
  const categories = useQuery({
    queryKey: ['budget', me.user_id, me.role, event.event_id],
    queryFn: () => core.budget(event.event_id),
    enabled: !promise && direct,
  });
  const open = promises.data?.filter((p) => p.party_id === party && p.open_paise > 0 && !p.cancelled_at);
  const chosen = open?.find((p) => p.promise_id === promiseId);
  const writer = useMemo(() => entryWriter(uid, me.role, event.event_id), [uid, me.role, event.event_id]);
  const mode = promise
    ? sponsor
      ? 'Sponsorship Promise'
      : 'Donation Promise'
    : sponsor
      ? 'Record Sponsorship'
      : 'Record Donation';
  const save = useMutation({
    mutationFn: (f: FormData) => writer(mode, f),
    onSuccess: (r) =>
      done(
        (promise
          ? 'Promise recorded'
          : r.status === 'pending'
            ? 'Submitted for verification'
            : 'Payment recorded') + (r.warnings?.length ? ' · Possible duplicate detected' : ''),
      ),
  });
  const year = event.year_number;
  const dates = {
    min: `${year}-01-01`,
    max: `${year}-12-31`,
    defaultValue: year === Number(today().slice(0, 4)) ? today() : '',
  };
  const proofRequired = !promise && (direct || method !== 'cash') && !(exception && !direct);
  const awaits = !admin && !promise && (direct || method !== 'cash');
  const error = save.error || contacts.error || promises.error || categories.error;
  return (
    <form
      className="entry dn-entry"
      onSubmit={(e) => {
        e.preventDefault();
        if (!save.isPending) save.mutate(new FormData(e.currentTarget));
      }}
    >
      <p>
        {event.event_name} · FY {year}
      </p>
      <Party
        label={label}
        name="party"
        contacts={contacts.data ?? []}
        value={party}
        onChange={(v) => {
          setParty(v);
          setPromiseId('');
        }}
      />
      {!promise && !!open?.length && (
        <label>
          Apply to promise
          <Dropdown
            name="promise"
            value={promiseId}
            onChange={(e) => setPromiseId(e.target.value)}
            key={party}
          >
            <option value="">
              {sponsor ? 'Not linked to a promise' : 'New receipt (creates a matching promise)'}
            </option>
            {open.map((p) => (
              <option key={p.promise_id} value={p.promise_id}>
                {money(p.open_paise)} outstanding · {dateLabel(p.promised_on)}
              </option>
            ))}
          </Dropdown>
        </label>
      )}
      {!promise && (
        <fieldset className="dn-choicegroup">
          <legend>How was it paid?</legend>
          {(
            [
              ['committee', 'Paid to committee', 'Cash, UPI or bank transfer', Wallet],
              ['vendor', 'Paid directly to vendor', `Counts as ${kind} and event expense`, Store],
            ] as const
          ).map(([value, title, text, Icon]) => (
            <label key={value} className="dn-radio">
              <input
                type="radio"
                name="destination"
                value={value}
                checked={destination === value}
                onChange={() => setDestination(value)}
              />
              <span>
                <b>
                  <Icon /> {title}
                </b>
                <small>{text}</small>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="pair">
        <label>
          {promise ? 'Promised amount' : 'Amount'} (₹)
          <input
            type="text"
            inputMode="decimal"
            name="amount"
            required
            pattern="[0-9]+([.][0-9]{1,2})?"
            placeholder="0.00"
            key={chosen?.promise_id ?? 'free'}
            defaultValue={chosen ? chosen.open_paise / 100 : ''}
          />
        </label>
        <label>
          {promise ? 'Promise date' : 'Payment date'}
          <input type="date" name="date" required {...dates} />
        </label>
      </div>
      {!promise && direct && (
        <>
          <Party label="Vendor" name="vendor" contacts={contacts.data ?? []} />
          <label>
            Budget category
            <Dropdown name="category" required>
              <option value="">Choose category</option>
              {categories.data?.map((c) => (
                <option key={c.child_category_id} value={c.child_category_id}>
                  {c.parent_name} · {c.child_name}
                </option>
              ))}
            </Dropdown>
          </label>
          {categories.data?.length === 0 && (
            <p>
              {admin ? 'Add a category under Budget first.' : 'Ask your Treasurer to add a budget category.'}
            </p>
          )}
        </>
      )}
      {!promise && (
        <>
          <label>
            Payment method
            <Dropdown name="method" value={method} onChange={(e) => setMethod(e.target.value)}>
              {methods.map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </Dropdown>
          </label>
          {(direct || method !== 'cash') && (
            <>
              <label>
                <Paperclip /> Payment proof · {proofRequired ? 'Required' : 'Optional'}
                <input type="file" name="payment_proof" required={proofRequired} />
              </label>
              <label>
                Payment reference (optional)
                <input name="reference" />
              </label>
            </>
          )}
          {admin && !direct && method !== 'cash' && (
            <>
              <label className="dn-check">
                <input type="checkbox" checked={exception} onChange={(e) => setException(e.target.checked)} />
                Proof unavailable. Record a justified exception
              </label>
              {exception && (
                <label>
                  Reason for the exception
                  <input name="exception" required />
                </label>
              )}
            </>
          )}
          <div className="dn-info" role="note">
            {awaits ? <Clock /> : <Check />}
            <span>
              {awaits
                ? 'This stays pending until the Treasurer confirms it.'
                : method === 'cash' && !direct
                  ? 'Cash is posted at once and recorded against you as the collector.'
                  : 'The Treasurer records this as confirmed straight away.'}
              {direct &&
                ' Committee Bank and Cash stay unchanged; the contribution and its expense are recorded together.'}
            </span>
          </div>
        </>
      )}
      {promise && (
        <div className="dn-info" role="note">
          <Clock />
          <span>A promise records a commitment. Outstanding falls as payments are confirmed.</span>
        </div>
      )}
      {error && <p role="alert">{error.message}</p>}
      <button type="submit" className="primary" disabled={save.isPending || contacts.isFetching}>
        {!save.isPending && <Check />}
        {save.isPending ? 'Saving…' : promise ? 'Save promise' : 'Record payment'}
      </button>
    </form>
  );
}
