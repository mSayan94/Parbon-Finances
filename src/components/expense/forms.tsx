import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, Clock, Info, Paperclip, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type ClaimRow, expenseCommands, needsApproval } from '@/lib/data/expense';
import { type Budget, core, type FinanceEvent, type Profile } from '@/lib/data/home';
import { money, parseAmount, today } from '@/lib/finance';
import { Party } from '../add-menu';
import { Dropdown } from '../select';

export type ExpenseMode = 'claim' | 'resubmit' | 'vendor' | 'own';
type Props = {
  mode: ExpenseMode;
  me: Profile;
  uid: string;
  event: FinanceEvent;
  claim?: ClaimRow;
  done: (message: string) => void;
};

const banks = [
  ['upi', 'UPI'],
  ['bank_transfer', 'Bank transfer'],
] as const;
const sources = [
  ['committee_bank', 'Committee bank'],
  ['treasurer_cash', 'Treasurer-held cash'],
] as const;

// Parent and child category, with the budget warnings that never block a valid record.
export function CategoryFields({
  categories,
  amount,
  initial = '',
}: {
  categories: Budget[];
  amount: number;
  initial?: string;
}) {
  const [child, setChild] = useState(initial);
  const [parent, setParent] = useState(
    categories.find((c) => c.child_category_id === initial)?.parent_category_id ?? '',
  );
  const groups = [...new Map(categories.map((c) => [c.parent_category_id, c.parent_name]))];
  const chosen = categories.find((c) => c.child_category_id === child);
  const warning =
    chosen && amount > 0
      ? chosen.allocation_paise === null
        ? 'This category has no budget allocation. You can still record the amount.'
        : chosen.actual_paise + amount > chosen.allocation_paise
          ? `This may take the category over its ${money(chosen.allocation_paise)} budget. You can still continue.`
          : null
      : null;
  return (
    <>
      <div className="pair">
        <label>
          Parent category
          <Dropdown
            value={parent}
            required
            aria-label="Parent category"
            onChange={(e) => {
              setParent(e.target.value);
              setChild('');
            }}
          >
            <option value="">Select parent</option>
            {groups.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Dropdown>
        </label>
        <label>
          Child category
          <Dropdown name="category" value={child} required onChange={(e) => setChild(e.target.value)}>
            <option value="">Select child</option>
            {categories
              .filter((c) => c.parent_category_id === parent)
              .map((c) => (
                <option key={c.child_category_id} value={c.child_category_id}>
                  {c.child_name}
                </option>
              ))}
          </Dropdown>
        </label>
      </div>
      {warning && (
        <div className="dn-info warn" role="note">
          <TriangleAlert />
          <span>{warning}</span>
        </div>
      )}
    </>
  );
}

const note = (text: string, warn = false) => (
  <div className={warn ? 'dn-info warn' : 'dn-info'} role="note">
    {warn ? <TriangleAlert /> : <Info />}
    <span>{text}</span>
  </div>
);

// One form for the four expense entries: submit or resubmit a claim, record a vendor payment,
// and the Treasurer's own reimbursement. Rules mirror the database commands; it enforces them.
export function ExpenseForm({ mode, me, uid, event, claim, done }: Props) {
  const admin = me.role === 'treasurer_admin';
  const resubmit = mode === 'resubmit';
  const isClaim = mode === 'claim' || resubmit;
  const vendorPay = mode === 'vendor';
  const own = mode === 'own';
  const formRef = useRef<HTMLFormElement>(null);
  const [valid, setValid] = useState(false);
  const [amountText, setAmountText] = useState(claim ? String(claim.claimed_amount_paise / 100) : '');
  const [funding, setFunding] = useState<string>('committee_bank');
  const contacts = useQuery({ queryKey: ['contacts', uid], queryFn: core.contacts });
  const categories = useQuery({
    queryKey: ['budget', me.user_id, me.role, event.event_id],
    queryFn: () => core.budget(event.event_id),
  });
  // Prefilled and late-loaded fields change validity without a user input event.
  useEffect(() => setValid(formRef.current?.checkValidity() ?? false));
  const commands = useMemo(() => expenseCommands(uid), [uid]);
  const amount = /^[0-9]+([.][0-9]{1,2})?$/.test(amountText) ? parseAmount(amountText) : 0;
  const cash = funding !== 'committee_bank' || (vendorPay && !admin);
  const save = useMutation({
    mutationFn: (f: FormData) =>
      mode === 'claim'
        ? commands.submitClaim(f)
        : resubmit && claim
          ? commands.resubmitClaim(claim.claim_id, f)
          : own
            ? commands.ownReimbursement(f)
            : commands.vendorPayment(admin, f),
    onSuccess: (r) =>
      done(
        (resubmit
          ? 'Claim resubmitted'
          : mode === 'claim'
            ? 'Claim submitted'
            : own
              ? 'Reimbursement recorded as settled'
              : r.status === 'pending'
                ? 'Submitted for verification'
                : 'Payment recorded') + (r.warnings?.length ? ' · Possible duplicate detected' : ''),
      ),
  });
  const year = event.year_number;
  const dates = {
    min: `${year}-01-01`,
    max: today().slice(0, 4) === String(year) ? today() : `${year}-12-31`,
  };
  const firstDate = year === Number(today().slice(0, 4)) ? today() : '';
  const error = save.error || contacts.error || categories.error;
  const label = resubmit
    ? 'Resubmit claim'
    : mode === 'claim'
      ? 'Submit claim'
      : own
        ? 'Record as settled'
        : 'Record payment';
  return (
    <form
      ref={formRef}
      className="entry dn-entry ex-entry"
      onInput={(e) => setValid(e.currentTarget.checkValidity())}
      onChange={(e) => setValid(e.currentTarget.checkValidity())}
      onSubmit={(e) => {
        e.preventDefault();
        if (!save.isPending && e.currentTarget.checkValidity()) save.mutate(new FormData(e.currentTarget));
      }}
    >
      <p>
        {event.event_name} · FY {year}
      </p>
      {resubmit && claim?.last_decision_reason && note(`Returned: ${claim.last_decision_reason}`, true)}
      <Party label="Vendor" name="vendor" contacts={contacts.data ?? []} initial={claim?.vendor_contact_id} />
      <CategoryFields
        categories={categories.data ?? []}
        amount={amount}
        initial={claim?.budget_child_category_id}
      />
      {categories.data?.length === 0 && (
        <p>{admin ? 'Add a category under Budget first.' : 'Ask your Treasurer to add a budget category.'}</p>
      )}
      <div className="pair">
        <label>
          {isClaim || own ? 'Amount' : 'Amount paid'} (₹)
          <input
            type="text"
            inputMode="decimal"
            name="amount"
            required
            pattern="[0-9]+([.][0-9]{1,2})?"
            placeholder="0.00"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
          />
        </label>
        <label>
          {vendorPay ? 'Payment date' : 'Bill date'}
          <input type="date" name="date" required {...dates} defaultValue={claim?.bill_date ?? firstDate} />
        </label>
      </div>
      {(isClaim || own) && (
        <label>
          <Paperclip /> Vendor bill · {resubmit ? 'Optional, replaces the current bill' : 'Required'}
          <input type="file" name="bill" required={!resubmit} accept="image/*,.pdf" />
        </label>
      )}
      {isClaim && amount > 0 && (
        <div className="dn-info" role="note">
          <Check />
          <span>
            {needsApproval(amount)
              ? 'Rs 2,000 or more: the Treasurer must explicitly approve this at settlement.'
              : 'Below Rs 2,000: eligible for automatic approval at settlement.'}
          </span>
        </div>
      )}
      {(vendorPay || own) && (
        <>
          {own && (
            <label>
              Date the committee repaid you
              <input type="date" name="paidOn" required {...dates} defaultValue={firstDate} />
            </label>
          )}
          {admin ? (
            <div className="pair">
              <label>
                Paid from
                <Dropdown name="funding" value={funding} onChange={(e) => setFunding(e.target.value)}>
                  {sources.map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </Dropdown>
              </label>
              <label>
                Payment method
                <Dropdown
                  name="method"
                  key={String(cash)}
                  defaultValue={cash ? 'cash' : 'upi'}
                  disabled={cash}
                >
                  {cash ? (
                    <option value="cash">Cash</option>
                  ) : (
                    banks.map(([v, t]) => (
                      <option key={v} value={v}>
                        {t}
                      </option>
                    ))
                  )}
                </Dropdown>
              </label>
            </div>
          ) : (
            <label>
              Paid from
              <input value="Committee cash I hold" readOnly />
            </label>
          )}
          <label>
            <Paperclip /> {own ? 'Proof of repayment to you' : 'Proof of the actual payment'} · Required
            <input type="file" name="payment_proof" required accept="image/*,.pdf" />
          </label>
          <label>
            Payment reference (optional)
            <input name="reference" />
          </label>
        </>
      )}
      <label>
        Comments (optional)
        <input name="comments" defaultValue={claim?.comments ?? ''} />
      </label>
      <div className="dn-info" role="note">
        {vendorPay && !admin ? <Clock /> : <Info />}
        <span>
          {isClaim
            ? 'One bill and one category per claim. A claim is not an expense until the Treasurer pays you in full and settles it.'
            : own
              ? 'Record only after the committee has repaid you in full. The claim is settled immediately and never enters the approval queue.'
              : admin
                ? 'Record only after the vendor has been paid. A confirmed expense counts towards event spending at once.'
                : 'This stays pending until the Treasurer verifies your proof. It uses cash you hold and creates no claim.'}
        </span>
      </div>
      {error && <p role="alert">{error.message}</p>}
      <button type="submit" className="primary" disabled={save.isPending || !valid || contacts.isFetching}>
        {!save.isPending && <Check />}
        {save.isPending ? 'Saving…' : label}
      </button>
    </form>
  );
}
