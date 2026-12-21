'use client';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronRight,
  Clock,
  Landmark,
  type LucideIcon,
  Paperclip,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { fundCommands, funds, statusLabel, type Transfer, transferLabel } from '@/lib/data/funds';
import { type Balance, type FinanceEvent, type Holder, type Profile, rows } from '@/lib/data/home';
import { dateLabel, money, parseAmount, roles, today } from '@/lib/finance';
import { ActionForm, note } from '../donation/actions';
import { Evidence } from '../donation/details';
import { Drawer } from '../donation/drawer';
import type { Open } from '../nav';
import { Dropdown } from '../select';

export type FundView = null | 'breakdown' | 'pending' | { transfer: string };
type Recipient = { user_id: string; display_name: string; is_main_treasurer: boolean };

// Queries shared by the Home card, the drawers and the entry sheet. Only the roles that move cash load them.
export function useFunds(me: Profile, uid: string) {
  const moves = me.role !== 'member_auditor';
  const key = [uid, me.role];
  const transfers = useQuery({ queryKey: ['transfers', ...key], queryFn: funds.transfers, enabled: moves });
  const custody = useQuery({ queryKey: ['custody', ...key], queryFn: funds.custody, enabled: moves });
  // A failed or pending query is "unknown", never zero: callers must not show a balance they do not have.
  return {
    transfers: transfers.data ?? [],
    custody: custody.data?.custody_paise ?? null,
    hasCash: custody.data ? custody.data.has_cash : null,
    loading: transfers.isPending,
    failed: !!(transfers.error || custody.error),
    retry: () => {
      transfers.refetch();
      custody.refetch();
    },
  };
}
const kindIcon = (t: Transfer): LucideIcon =>
  t.transfer_kind === 'cash_handover' ? ArrowLeftRight : Landmark;
const Badge = ({ status }: { status: Transfer['status'] }) => (
  <span className={`fd-badge ${status}`}>{statusLabel(status)}</span>
);
const route = (t: Transfer) => `${t.from_holder_name} → ${t.to_holder_name ?? 'Parbon bank'}`;

// The call to action under the balance card, plus the pending-transfer notice.
export function TransferCta({
  me,
  current,
  funds: f,
  open,
  view,
}: {
  me: Profile;
  current: FinanceEvent;
  funds: ReturnType<typeof useFunds>;
  open: Open;
  view: (v: FundView) => void;
}) {
  const admin = me.role === 'treasurer_admin';
  if (me.role === 'member_auditor') return null;
  const pending = f.transfers.filter((t) => t.status === 'pending' && t.entry_kind === 'original');
  const mine = pending.find((t) => t.from_holder_user_id === me.user_id);
  const active = current.status === 'active';
  const blocked = !active || !f.hasCash || (!admin && !!mine);
  const hint = !active
    ? 'Transfers need an active event.'
    : f.failed
      ? 'Your cash status could not be loaded. Please try again.'
      : f.hasCash === null
        ? 'Checking your cash status…'
        : mine
          ? 'Your transfer is waiting for Treasurer confirmation.'
          : !f.hasCash
            ? 'You are not holding any committee cash.'
            : admin
              ? `You hold ${money(f.custody ?? 0)} of committee cash. Move it into the committee bank account.`
              : 'Hand your committee cash over to a Treasurer, or transfer it to the committee bank.';
  return (
    <>
      {active && (
        <section className="fd-cta" aria-label={admin ? 'Deposit cash to bank' : 'Transfer cash to Parbon'}>
          <span className="fd-icon">
            <ArrowLeftRight />
          </span>
          <div>
            <b>{admin ? 'Deposit Cash to Bank' : 'Transfer Cash to Parbon'}</b>
            <small>{hint}</small>
          </div>
          <button
            type="button"
            className="primary"
            disabled={blocked}
            onClick={() => open('Cash handovers and deposits')}
          >
            {admin ? 'Deposit cash' : 'Transfer cash'} <ArrowRight />
          </button>
          {f.failed && (
            <button type="button" onClick={f.retry}>
              Retry
            </button>
          )}
        </section>
      )}
      {admin && pending.length > 0 && (
        <div className="fd-alert" role="status">
          <span className="fd-icon warn">
            <Clock />
          </span>
          <div>
            <b>
              {pending.length} cash transfer{pending.length === 1 ? '' : 's'} awaiting confirmation
            </b>
            <small>Verify the actual receipt before committee cash custody changes.</small>
          </div>
          <button type="button" onClick={() => view('pending')}>
            Review <ArrowRight />
          </button>
        </div>
      )}
      {!admin && mine && (
        <div className="fd-alert" role="status">
          <span className="fd-icon warn">
            <Clock />
          </span>
          <div>
            <b>Transfer awaiting Treasurer confirmation</b>
            <small>Committee balances update after verification.</small>
          </div>
          <button type="button" onClick={() => view({ transfer: mine.transfer_id })}>
            View transfer <ArrowRight />
          </button>
        </div>
      )}
    </>
  );
}

function TransferRow({ t, admin, onOpen }: { t: Transfer; admin: boolean; onOpen: () => void }) {
  const Icon = kindIcon(t);
  return (
    <button type="button" className="fd-row" onClick={onOpen}>
      <span className="fd-icon">
        <Icon />
      </span>
      <span className="grow">
        <b>
          {t.transfer_kind === 'cash_handover'
            ? 'Cash handover'
            : t.transfer_kind === 'bank_deposit'
              ? 'Deposit to bank'
              : 'Transfer to bank'}
        </b>
        <small>
          {admin
            ? `${t.from_holder_name} → ${t.to_holder_name ?? 'Parbon bank'}`
            : `${t.to_holder_name ?? 'Parbon bank'}`}
        </small>
        <small>{dateLabel(t.transfer_on)}</small>
      </span>
      <span className="fd-amount">
        <b>{money(t.amount_paise)}</b>
        <Badge status={t.status} />
      </span>
      <ChevronRight />
    </button>
  );
}
const List = ({ children }: { children: ReactNode }) => <div className="fd-list">{children}</div>;
const Empty = ({ text }: { text: string }) => <p className="empty">{text}</p>;

export function FundsDrawers({
  me,
  uid,
  current,
  balance,
  holders,
  f,
  view,
  setView,
  done,
}: {
  me: Profile;
  uid: string;
  current?: FinanceEvent;
  balance: Balance;
  holders: Holder[];
  f: ReturnType<typeof useFunds>;
  view: FundView;
  setView: (v: FundView) => void;
  done: (message: string) => void;
}) {
  const admin = me.role === 'treasurer_admin';
  const [back, setBack] = useState<'breakdown' | 'pending' | null>(null);
  if (!view) return null;
  const close = () => {
    setBack(null);
    setView(null);
  };
  const openTransfer = (t: Transfer, from: 'breakdown' | 'pending') => {
    setBack(from);
    setView({ transfer: t.transfer_id });
  };
  if (typeof view === 'object') {
    const t = f.transfers.find((x) => x.transfer_id === view.transfer);
    return t ? (
      <TransferDetail
        t={t}
        me={me}
        uid={uid}
        current={current}
        back={back ? () => setView(back) : undefined}
        close={close}
        done={(m) => {
          close();
          done(m);
        }}
      />
    ) : null;
  }
  if (view === 'pending') {
    const list = f.transfers.filter((t) => t.status === 'pending' && t.entry_kind === 'original');
    return (
      <Drawer
        title="Transfers awaiting confirmation"
        subtitle="Confirm only after the cash or bank credit is received"
        onClose={close}
      >
        {list.length ? (
          <List>
            {list.map((t) => (
              <TransferRow key={t.transfer_id} t={t} admin onOpen={() => openTransfer(t, 'pending')} />
            ))}
          </List>
        ) : (
          <Empty text="No transfers are waiting." />
        )}
      </Drawer>
    );
  }
  const holding = holders.filter((h) => h.custody_paise > 0);
  const history = f.transfers.filter((t) => t.entry_kind === 'original');
  return (
    <Drawer title="Committee balances" subtitle="Current committee-wide funds" onClose={close}>
      <div className="fd-totals">
        <div className="main">
          <span>Total committee funds</span>
          <strong>{money(balance.total_committee_funds_paise)}</strong>
        </div>
        <div>
          <span>Bank</span>
          <strong>{money(balance.bank_paise)}</strong>
        </div>
        <div>
          <span>Cash</span>
          <strong>{money(balance.cash_paise)}</strong>
        </div>
      </div>
      {admin && (
        <section className="fd-block">
          <h3>Cash custody</h3>
          {holding.length ? (
            <List>
              {holding.map((h) => (
                <div className="fd-row static" key={h.holder_user_id}>
                  <span className="fd-icon">
                    <Wallet />
                  </span>
                  <span className="grow">
                    <b>{h.holder_name}</b>
                    <small>{roles[h.holder_role]}</small>
                  </span>
                  <b>{money(h.custody_paise)}</b>
                </div>
              ))}
            </List>
          ) : (
            <Empty text="No cash is held by anyone." />
          )}
        </section>
      )}
      <section className="fd-block">
        <h3>{admin ? 'Transfer history' : 'My transfers'}</h3>
        {history.length ? (
          <List>
            {history.map((t) => (
              <TransferRow
                key={t.transfer_id}
                t={t}
                admin={admin}
                onOpen={() => openTransfer(t, 'breakdown')}
              />
            ))}
          </List>
        ) : (
          <Empty
            text={
              admin ? 'Recorded handovers and deposits appear here.' : 'Your own handovers will appear here.'
            }
          />
        )}
      </section>
    </Drawer>
  );
}

export function TransferDetail({
  t,
  me,
  uid,
  current,
  back,
  close,
  done,
}: {
  t: Transfer;
  me: Profile;
  uid: string;
  current?: FinanceEvent;
  back?: () => void;
  close: () => void;
  done: (m: string) => void;
}) {
  const admin = me.role === 'treasurer_admin';
  const commands = fundCommands(uid);
  const [step, setStep] = useState<'view' | 'confirm' | 'reject'>('view');
  const files = useQuery({
    queryKey: ['transfer-files', t.transfer_id],
    queryFn: () => funds.files(t.transfer_id),
  });
  const canDecide =
    admin && t.status === 'pending' && current?.event_id === t.event_id && current.status === 'active';
  const viewing = step === 'view';
  return (
    <Drawer
      title={
        step === 'confirm' ? 'Confirm transfer' : step === 'reject' ? 'Reject transfer' : 'Transfer details'
      }
      subtitle={transferLabel(t.transfer_kind)}
      onClose={close}
      back={viewing ? back : () => setStep('view')}
      footer={
        viewing && canDecide ? (
          <>
            <button type="button" className="ghost" onClick={() => setStep('reject')}>
              Reject
            </button>
            <button type="button" className="primary" onClick={() => setStep('confirm')}>
              <Check /> Confirm receipt
            </button>
          </>
        ) : undefined
      }
    >
      <div className="dn-sum">
        <span>{route(t)}</span>
        <strong>{money(t.amount_paise)}</strong>
        <Badge status={t.status} />
      </div>
      {viewing && (
        <>
          {t.status === 'pending' &&
            note('Waiting for Treasurer confirmation. Committee balances change only after it is confirmed.')}
          {t.status === 'rejected' &&
            note(
              `Rejected${t.verified_by_name ? ` by ${t.verified_by_name}` : ''}: ${t.decision_reason}. No balance changed. You can submit a new transfer.`,
            )}
          <dl className="dn-facts">
            <div>
              <dt>Method</dt>
              <dd>{transferLabel(t.transfer_kind)}</dd>
            </div>
            <div>
              <dt>Date</dt>
              <dd>{dateLabel(t.transfer_on)}</dd>
            </div>
            <div>
              <dt>From</dt>
              <dd>{t.from_holder_name}</dd>
            </div>
            <div>
              <dt>To</dt>
              <dd>{t.to_holder_name ?? 'Parbon bank'}</dd>
            </div>
            <div>
              <dt>Reference</dt>
              <dd>{t.payment_reference ?? '—'}</dd>
            </div>
            {t.verified_at && (
              <div>
                <dt>{t.status === 'rejected' ? 'Rejected by' : 'Confirmed by'}</dt>
                <dd>
                  {t.verified_by_name} · {dateLabel(t.verified_at.slice(0, 10))}
                </dd>
              </div>
            )}
          </dl>
          <section className="fd-block">
            <h3>Evidence</h3>
            {t.file_count || files.data?.length ? (
              <Evidence files={files.data ?? []} />
            ) : (
              <p className="muted-note">
                {t.transfer_kind === 'cash_handover'
                  ? 'A cash handover has no attachment.'
                  : 'No attachment is on record.'}
              </p>
            )}
          </section>
          {t.status !== 'pending' && !admin
            ? null
            : note(
                t.transfer_kind === 'cash_handover'
                  ? 'A handover moves cash custody between committee members. Total committee funds stay the same.'
                  : 'This moves committee cash into the bank. Total committee funds stay the same.',
              )}
        </>
      )}
      {step === 'confirm' && (
        <ActionForm
          label="Confirm receipt"
          success="Transfer confirmed. Committee funds unchanged."
          done={done}
          submit={() => commands.confirm(t.transfer_id)}
        >
          {note('Confirm only after you have received the actual cash or seen the bank credit.')}
          <label className="dn-check">
            <input type="checkbox" required /> I confirm the transfer of {money(t.amount_paise)} from{' '}
            {t.from_holder_name} was received.
          </label>
        </ActionForm>
      )}
      {step === 'reject' && (
        <ActionForm
          label="Reject transfer"
          success="Transfer rejected"
          done={done}
          submit={(f) => commands.reject(t.transfer_id, f)}
        >
          {note('The transfer stays in history and balances do not change. The volunteer sees your reason.')}
          <label>
            Reason for rejection
            <input name="reason" required />
          </label>
        </ActionForm>
      )}
    </Drawer>
  );
}

const methods: { id: string; kind: string; label: string; text: string; Icon: LucideIcon; cash?: boolean }[] =
  [
    {
      id: 'cash',
      kind: 'cash_handover',
      label: 'Cash',
      text: 'Hand over to a Treasurer',
      Icon: Wallet,
      cash: true,
    },
    {
      id: 'upi',
      kind: 'upi_handover',
      label: 'UPI',
      text: 'Transfer to the Parbon bank account',
      Icon: Smartphone,
    },
    {
      id: 'bank',
      kind: 'upi_handover',
      label: 'Bank Transfer',
      text: 'Transfer to the Parbon bank account',
      Icon: Landmark,
    },
  ];

// The entry sheet. A volunteer submits their whole custody; a Treasurer deposits any part of their own.
export function TransferFlow({
  me,
  uid,
  current,
  custody,
  done,
}: {
  me: Profile;
  uid: string;
  current: FinanceEvent;
  custody: number | null;
  done: (message: string) => void;
}) {
  const admin = me.role === 'treasurer_admin';
  const commands = fundCommands(uid);
  const [method, setMethod] = useState<string>();
  const [tooMuch, setTooMuch] = useState(false);
  const recipients = useQuery({
    queryKey: ['recipients', uid],
    queryFn: () =>
      rows<Recipient>(
        'v_transfer_recipients',
        'user_id,display_name,is_main_treasurer',
        'display_name,user_id',
      ),
    enabled: !admin,
  });
  const options = admin ? methods.filter((m) => !m.cash) : methods;
  const chosen = options.find((m) => m.id === method);
  const dates = { min: `${current.year_number}-01-01`, max: today(), defaultValue: today() };
  if (!chosen)
    return (
      <>
        {options.map(({ id, label, text, Icon }) => (
          <button type="button" key={id} className="choice" aria-label={label} onClick={() => setMethod(id)}>
            <span className="choice-icon">
              <Icon />
            </span>
            <span className="choice-text">
              <b>{label}</b>
              <small>{text}</small>
            </span>
            <ChevronRight />
          </button>
        ))}
        <p className="menu-hint">
          {admin
            ? `You hold ${money(custody ?? 0)}. You can deposit all or part of it.`
            : 'Enter the full amount of committee cash you hold. Your balance is not shown here.'}
        </p>
      </>
    );
  const electronic = !chosen.cash;
  const treasurers = recipients.data ?? [];
  const submit = (f: FormData) => {
    if (admin) {
      if (parseAmount(String(f.get('amount') ?? '')) > (custody ?? 0))
        throw new Error('The amount exceeds the cash you hold.');
      return commands.deposit(f, me.user_id);
    }
    f.set('kind', chosen.kind);
    return commands.submit(f);
  };
  return (
    <ActionForm
      key={chosen.id}
      label={admin ? 'Record deposit' : 'Submit for confirmation'}
      success={
        admin ? 'Cash deposited. Committee funds unchanged.' : 'Transfer submitted for Treasurer confirmation'
      }
      done={done}
      submit={submit}
    >
      <button type="button" className="back" onClick={() => setMethod(undefined)}>
        Change method
      </button>
      {note(
        admin
          ? 'Record the deposit after you have put the cash into the committee bank account.'
          : 'Record this only after you have completed the actual handover or payment. A Treasurer confirms receipt before balances update.',
      )}
      {admin && (
        <div className="dn-sum">
          <span>Cash held by you · {chosen.label}</span>
          <strong>{money(custody ?? 0)}</strong>
        </div>
      )}
      <label>
        {admin ? 'Amount deposited (₹)' : `Amount transferred (₹) · ${chosen.label}`}
        <input
          name="amount"
          type="text"
          inputMode="decimal"
          required
          pattern="[0-9]+([.][0-9]{1,2})?"
          aria-invalid={tooMuch}
          onInput={(e) => {
            // A Treasurer cannot deposit more than they hold: block the action before it reaches the database.
            const over = admin && custody !== null && parseAmount(e.currentTarget.value) > custody;
            e.currentTarget.setCustomValidity(over ? 'Insufficient cash balance' : '');
            setTooMuch(over);
          }}
        />
      </label>
      {tooMuch && (
        <p role="alert" className="fd-over">
          Insufficient cash balance. You can deposit a maximum of {money(custody ?? 0)}.
        </p>
      )}
      {!admin && chosen.cash && (
        <label>
          Receiving Treasurer
          <Dropdown name="to" required defaultValue="">
            <option value="" disabled>
              Choose a Treasurer
            </option>
            {treasurers.map((r) => (
              <option key={r.user_id} value={r.user_id}>
                {r.display_name}
                {r.is_main_treasurer ? ' · Main Treasurer' : ''}
              </option>
            ))}
          </Dropdown>
        </label>
      )}
      <label>
        Transfer date
        <input type="date" name="date" required {...dates} />
      </label>
      {electronic && (
        <>
          <label>
            <Paperclip /> Payment proof · Required
            <input type="file" name="payment_proof" required={!admin} accept="image/*,.pdf" />
          </label>
          <label>
            Payment reference (optional)
            <input name="reference" />
          </label>
          {admin && (
            <label>
              Evidence exception (only if no proof is available)
              <input name="exception" />
            </label>
          )}
        </>
      )}
      <label className="dn-check">
        <input type="checkbox" name="actual" required />
        {electronic
          ? 'I have completed the transfer to the committee bank.'
          : 'I have handed over the cash to the selected Treasurer.'}
      </label>
    </ActionForm>
  );
}
