import { Paperclip } from 'lucide-react';
import { useState } from 'react';
import { type ClaimRow, type ExpenseCommands, type ExpenseRecord, needsApproval } from '@/lib/data/expense';
import { money, today } from '@/lib/finance';
import { ActionForm, note, reasonField } from '../donation/actions';
import { Evidence } from '../donation/details';
import { Dropdown } from '../select';

type Done = (message: string) => void;
const Sum = ({ who, amount }: { who: string; amount: number }) => (
  <div className="dn-sum">
    <span>{who}</span>
    <strong>{money(amount)}</strong>
  </div>
);
const banks = [
  ['upi', 'UPI'],
  ['bank_transfer', 'Bank transfer'],
] as const;

// Settle in full after paying the volunteer. One database command posts the expense and settles the claim.
export function SettleClaim({
  claim,
  commands,
  done,
  min,
}: {
  claim: ClaimRow;
  commands: ExpenseCommands;
  done: Done;
  min: string;
}) {
  const explicit = needsApproval(claim.claimed_amount_paise);
  const label = explicit ? 'Approve and Settle' : 'Settle';
  const [funding, setFunding] = useState('committee_bank');
  const [exception, setException] = useState(false);
  return (
    <ActionForm
      label={label}
      success={explicit ? 'Reimbursement approved and settled' : 'Reimbursement settled'}
      done={done}
      submit={(f) => commands.settle(claim, f)}
    >
      <Sum who={`Pay ${claim.submitted_by_name} in full`} amount={claim.claimed_amount_paise} />
      {note(
        explicit
          ? 'Rs 2,000 or more: explicit Treasurer approval is required. Settle only after you have paid the full amount.'
          : 'Below Rs 2,000: eligible for automatic approval. Settle only after you have paid the full amount.',
      )}
      <div className="pair">
        <label>
          Paid from
          <Dropdown name="funding" value={funding} onChange={(e) => setFunding(e.target.value)}>
            <option value="committee_bank">Committee bank</option>
            <option value="treasurer_cash">Treasurer-held cash</option>
          </Dropdown>
        </label>
        <label>
          Payment method
          <Dropdown
            name="method"
            key={funding}
            defaultValue={funding === 'committee_bank' ? 'upi' : 'cash'}
            disabled={funding !== 'committee_bank'}
          >
            {funding === 'committee_bank' ? (
              banks.map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))
            ) : (
              <option value="cash">Cash</option>
            )}
          </Dropdown>
        </label>
      </div>
      <label>
        Payment date
        <input type="date" name="paidOn" required min={min} max={today()} defaultValue={today()} />
      </label>
      <label>
        Amount paid (₹)
        <input value={claim.claimed_amount_paise / 100} readOnly aria-label="Amount paid" />
      </label>
      <label>
        <Paperclip /> Payment proof · {exception ? 'Optional' : 'Required'}
        <input type="file" name="payment_proof" required={!exception} accept="image/*,.pdf" />
      </label>
      <label>
        Payment reference (optional)
        <input name="reference" />
      </label>
      <label className="dn-check">
        <input
          type="checkbox"
          name="exception"
          checked={exception}
          onChange={(e) => setException(e.target.checked)}
        />
        Proof unavailable. Record a justified exception
      </label>
      {exception && (
        <label>
          Reason for the exception
          <input name="exceptionReason" required />
        </label>
      )}
      <label className="dn-check">
        <input type="checkbox" name="paid" required />I have paid {claim.submitted_by_name} the full{' '}
        {money(claim.claimed_amount_paise)}
      </label>
      {explicit && (
        <label className="dn-check">
          <input type="checkbox" name="approve" required />I explicitly approve this reimbursement
        </label>
      )}
    </ActionForm>
  );
}

export function ReasonClaim({
  claim,
  kind,
  commands,
  done,
}: {
  claim: ClaimRow;
  kind: 'return' | 'reject';
  commands: ExpenseCommands;
  done: Done;
}) {
  const returning = kind === 'return';
  return (
    <ActionForm
      label={returning ? 'Return claim' : 'Reject claim'}
      success={returning ? 'Claim returned' : 'Claim rejected'}
      done={done}
      submit={(f) =>
        returning ? commands.returnClaim(claim.claim_id, f) : commands.rejectClaim(claim.claim_id, f)
      }
    >
      <Sum who={`${claim.submitted_by_name} · ${claim.vendor_name}`} amount={claim.claimed_amount_paise} />
      {note(
        returning
          ? 'The volunteer can correct and resubmit this claim.'
          : 'The claim stays in history and never counts as a paid expense.',
      )}
      {reasonField(returning ? 'Reason for return' : 'Reason for rejection')}
    </ActionForm>
  );
}

// The Treasurer must be able to open the evidence before confirming it.
export function VerifyExpense({
  record,
  commands,
  done,
}: {
  record: ExpenseRecord;
  commands: ExpenseCommands;
  done: Done;
}) {
  return (
    <ActionForm
      label="Confirm payment"
      success="Payment confirmed"
      done={done}
      submit={(f) => commands.verify(record.expense_id, f)}
    >
      <Sum
        who={`${record.vendor_name} · ${record.recorded_by_name ?? 'Volunteer'}`}
        amount={record.amount_paise}
      />
      <section className="dn-block">
        <h3>Payment proof</h3>
        <Evidence files={record.attachments} />
      </section>
      {note(
        'Confirm only after checking the proof. Event spending and the volunteer’s cash custody update together.',
      )}
      <label>
        Payment reference (optional)
        <input name="reference" defaultValue={record.payment_reference ?? ''} />
      </label>
      <label className="dn-check">
        <input type="checkbox" required />I have verified the vendor payment proof
      </label>
    </ActionForm>
  );
}

export function RejectExpense({
  record,
  commands,
  done,
}: {
  record: ExpenseRecord;
  commands: ExpenseCommands;
  done: Done;
}) {
  return (
    <ActionForm
      label="Reject payment"
      success="Payment rejected"
      done={done}
      submit={(f) => commands.rejectExpense(record.expense_id, f)}
    >
      <Sum
        who={`${record.vendor_name} · ${record.recorded_by_name ?? 'Volunteer'}`}
        amount={record.amount_paise}
      />
      {note('The record stays in history and never counts as spending or reduces the volunteer’s cash.')}
      {reasonField('Reason for rejection')}
    </ActionForm>
  );
}

export function CorrectExpense({
  record,
  commands,
  done,
  min,
}: {
  record: ExpenseRecord;
  commands: ExpenseCommands;
  done: Done;
  min: string;
}) {
  return (
    <ActionForm
      label="Save correction"
      success="Correction saved"
      done={done}
      submit={(f) => commands.correct(record.expense_id, f)}
    >
      {note(
        record.claim_id
          ? 'The original is reversed and a replacement saved. The linked reimbursement shows the corrected settlement and keeps the claimed amount.'
          : 'The original is reversed and a replacement saved, both kept in the audit history.',
      )}
      <label>
        Correct amount (₹)
        <input
          name="amount"
          inputMode="decimal"
          required
          pattern="[0-9]+([.][0-9]{1,2})?"
          defaultValue={record.amount_paise / 100}
        />
      </label>
      <label>
        Payment date
        <input type="date" name="date" required min={min} max={today()} defaultValue={record.paid_on} />
      </label>
      <label>
        Payment reference (optional)
        <input name="reference" defaultValue={record.payment_reference ?? ''} />
      </label>
      {reasonField('Reason for the correction')}
    </ActionForm>
  );
}
