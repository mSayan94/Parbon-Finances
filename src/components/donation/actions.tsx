import { useMutation } from '@tanstack/react-query';
import { Check, Info } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { donationCommands, type Kind, type PendingRow } from '@/lib/data/donation';
import type { Result } from '@/lib/data/entries';
import { money, today } from '@/lib/finance';

type Commands = ReturnType<typeof donationCommands>;
// Treasurer-only audited actions. Each posts through one database command.
export function ActionForm({
  submit,
  success,
  done,
  children,
  label,
}: {
  submit: (f: FormData) => Promise<unknown>;
  success: string | ((result: Result) => string);
  done: (message: string) => void;
  children: ReactNode;
  label: string;
}) {
  const save = useMutation({
    mutationFn: submit,
    onSuccess: (result) => done(typeof success === 'function' ? success(result as Result) : success),
  });
  // The action stays disabled until every required field is filled in.
  const form = useRef<HTMLFormElement>(null);
  const [valid, setValid] = useState(false);
  useEffect(() => setValid(form.current?.checkValidity() ?? false));
  return (
    <form
      ref={form}
      className="entry"
      onInput={(e) => setValid(e.currentTarget.checkValidity())}
      onChange={(e) => setValid(e.currentTarget.checkValidity())}
      onSubmit={(e) => {
        e.preventDefault();
        if (!save.isPending && e.currentTarget.checkValidity()) save.mutate(new FormData(e.currentTarget));
      }}
    >
      {children}
      {save.error && <p role="alert">{save.error.message}</p>}
      <button type="submit" className="primary" disabled={save.isPending || !valid}>
        {!save.isPending && <Check />}
        {save.isPending ? 'Saving…' : label}
      </button>
    </form>
  );
}
export const note = (text: string) => (
  <div className="dn-info" role="note">
    <Info />
    <span>{text}</span>
  </div>
);
export function useCommands(uid: string): Commands {
  return useMemo(() => donationCommands(uid), [uid]);
}
export const amountField = (value?: number) => (
  <label>
    Amount (₹)
    <input
      name="amount"
      type="text"
      inputMode="decimal"
      required
      pattern="[0-9]+([.][0-9]{1,2})?"
      defaultValue={value === undefined ? '' : value / 100}
    />
  </label>
);
export const reasonField = (text: string) => (
  <label>
    {text}
    <input name="reason" required />
  </label>
);

export function ConfirmPayment({
  kind,
  row,
  commands,
  done,
}: {
  kind: Kind;
  row: PendingRow;
  commands: Commands;
  done: (m: string) => void;
}) {
  const [exception, setException] = useState(false);
  const vendor = row.destination === 'vendor';
  const hasFile = row.attachments.length > 0;
  const cash = row.payment_method === 'cash';
  return (
    <ActionForm
      label="Confirm payment"
      success="Payment confirmed"
      done={done}
      submit={(f) => commands.verify(kind, row.payment_id, f)}
    >
      <div className="dn-sum">
        <span>{row.party_name}</span>
        <strong>{money(row.amount_paise)}</strong>
      </div>
      {note(
        vendor
          ? 'Confirm that the vendor received this payment. The contribution and its expense are posted together; committee Bank and Cash stay unchanged.'
          : cash
            ? 'Confirm that the committee received this cash.'
            : 'Confirm that the payment reached the committee account.',
      )}
      {!hasFile && !cash && (
        <label>
          Payment proof · {vendor || !exception ? 'Required' : 'Optional'}
          <input type="file" name="payment_proof" required={vendor || !exception} />
        </label>
      )}
      <label>
        Payment reference (optional)
        <input name="reference" defaultValue={row.payment_reference ?? ''} />
      </label>
      {!vendor && !hasFile && !cash && (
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
      <label className="dn-check">
        <input type="checkbox" required />I have checked this payment against the evidence
      </label>
    </ActionForm>
  );
}
export function RejectPayment({
  kind,
  row,
  commands,
  done,
}: {
  kind: Kind;
  row: PendingRow;
  commands: Commands;
  done: (m: string) => void;
}) {
  return (
    <ActionForm
      label="Reject payment"
      success={(r) =>
        r.promise_cancelled
          ? 'Payment rejected. The promise created with it was cancelled automatically.'
          : 'Payment rejected'
      }
      done={done}
      submit={(f) => commands.reject(kind, row.payment_id, f)}
    >
      <div className="dn-sum">
        <span>{row.party_name}</span>
        <strong>{money(row.amount_paise)}</strong>
      </div>
      {note(
        'The payment stays in history and never reaches committee funds or the linked promise. A promise that was created only with this payment is cancelled with it; a promise recorded on its own is kept.',
      )}
      {reasonField('Reason for rejection')}
    </ActionForm>
  );
}
export function CancelPromise({
  kind,
  id,
  party,
  open,
  commands,
  done,
}: {
  kind: Kind;
  id: string;
  party: string;
  open: number;
  commands: Commands;
  done: (m: string) => void;
}) {
  return (
    <ActionForm
      label="Cancel outstanding"
      success="Outstanding promise cancelled"
      done={done}
      submit={(f) => commands.cancel(kind, id, f)}
    >
      <div className="dn-sum">
        <span>{party}</span>
        <strong>{money(open)}</strong>
      </div>
      {note('Cancels what is still owed. The promise and payments already received remain in history.')}
      {reasonField('Reason for cancelling')}
    </ActionForm>
  );
}
export function EditPromise({
  id,
  amount,
  commands,
  done,
}: {
  id: string;
  amount: number;
  commands: Commands;
  done: (m: string) => void;
}) {
  return (
    <ActionForm
      label="Save correction"
      success="Promise corrected"
      done={done}
      submit={(f) => commands.correctPromise(id, f)}
    >
      {note('Corrects the amount originally promised. Payments already received stay linked.')}
      {amountField(amount)}
      {reasonField('Reason for correction')}
    </ActionForm>
  );
}
export function EditPayment({
  kind,
  id,
  amount,
  date,
  direct,
  commands,
  done,
}: {
  kind: Kind;
  id: string;
  amount: number;
  date: string;
  direct: boolean;
  commands: Commands;
  done: (m: string) => void;
}) {
  return (
    <ActionForm
      label="Save correction"
      success="Correction recorded"
      done={done}
      submit={(f) => commands.correctPayment(kind, id, f)}
    >
      {note(
        `The original is reversed and a replacement is recorded; both stay in history.${
          direct ? ' The linked vendor expense is corrected with it.' : ''
        }`,
      )}
      <div className="pair">
        {amountField(amount)}
        <label>
          Payment date
          <input name="date" type="date" required defaultValue={date} max={today()} />
        </label>
      </div>
      <label>
        Payment reference (optional)
        <input name="reference" placeholder="Leave blank to keep the current reference" />
      </label>
      {reasonField('Reason for correction')}
    </ActionForm>
  );
}
