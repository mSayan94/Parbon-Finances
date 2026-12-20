import { useQuery } from '@tanstack/react-query';
import { ChevronRight, ReceiptText, Store } from 'lucide-react';
import {
  type ClaimRow,
  type ExpenseRecord,
  expenseData,
  isDirectClass,
  needsApproval,
} from '@/lib/data/expense';
import type { Role } from '@/lib/data/home';
import { dateLabel, money } from '@/lib/finance';
import { Badge, Evidence, Facts } from '../donation/details';
import { claimLabel, expenseLabel, fundingLabel, methodLabel, verifiedElsewhere } from './model';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const actionNames: Record<string, string> = {
  claim_submitted: 'Claim submitted',
  claim_resubmitted: 'Claim resubmitted',
  claim_returned: 'Returned by the Treasurer',
  claim_rejected: 'Rejected by the Treasurer',
  claim_settled: 'Approved and settled',
  expense_recorded: 'Payment recorded',
  expense_verified: 'Payment verified',
  expense_rejected: 'Payment rejected',
  vendor_payment_declared: 'Vendor payment declared',
  vendor_payment_confirmed: 'Vendor payment confirmed',
  correction_reversal: 'Reversed by a correction',
  correction_replacement: 'Replaced by a correction',
};
const actionLabel = (a: string) =>
  actionNames[a] ?? a.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

type Entry = { id: string; title: string; when: string; detail: string | null };
// A volunteer's audit view only lists their own actions, so the Treasurer's decision on their claim
// is added from the claim row when it is not already in the list.
function Timeline({ id, uid, role, claim }: { id: string; uid: string; role: Role; claim?: ClaimRow }) {
  const history = useQuery({
    queryKey: ['ex-history', uid, role, id],
    queryFn: () => expenseData.history(id),
  });
  const entries: Entry[] = (history.data ?? []).map((h) => ({
    id: h.id,
    title: actionLabel(h.action),
    when: h.changed_at,
    detail: h.reason,
  }));
  if (
    claim?.last_decision_action &&
    claim.last_decision_at &&
    !(history.data ?? []).some((h) => h.action === claim.last_decision_action)
  )
    entries.push({
      id: 'decision',
      title: actionLabel(claim.last_decision_action),
      when: claim.last_decision_at,
      detail: claim.last_decision_reason,
    });
  entries.sort((a, b) => b.when.localeCompare(a.when));
  return (
    <section className="dn-block">
      <h3>Activity history</h3>
      {history.isPending ? (
        <p>Loading history…</p>
      ) : history.error ? (
        <p role="alert">{history.error.message}</p>
      ) : entries.length ? (
        <ol className="dn-timeline">
          {entries.map((h) => (
            <li key={h.id}>
              <b>{h.title}</b>
              <span>
                {when(h.when)}
                {h.detail && ` · ${h.detail}`}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p>No history is visible to your account.</p>
      )}
    </section>
  );
}
const Link = ({
  onClick,
  children,
  small,
}: {
  onClick: () => void;
  children: React.ReactNode;
  small?: string;
}) => (
  <div className="dn-links">
    <button type="button" onClick={onClick}>
      <span>
        {children}
        {small && <small>{small}</small>}
      </span>
      <ChevronRight />
    </button>
  </div>
);

export function ClaimDetail({
  c,
  uid,
  role,
  expense,
  openExpense,
}: {
  c: ClaimRow;
  uid: string;
  role: Role;
  expense?: ExpenseRecord;
  openExpense: (e: ExpenseRecord) => void;
}) {
  const status = claimLabel(c.status, role);
  const bill = c.bill_file_id
    ? [{ id: c.bill_file_id, file_kind: 'bill', filename: c.bill_reference ?? 'Vendor bill' }]
    : [];
  const own = c.approval_type === 'treasurer_own_with_proof';
  return (
    <>
      <div className="dn-hero-card">
        <span>{c.submitted_by_name}</span>
        <strong>{money(c.claimed_amount_paise)}</strong>
        <Badge status={status} />
      </div>
      {c.last_decision_reason && c.status !== 'settled' && (
        <div className="dn-info warn" role="note">
          <span>{c.last_decision_reason}</span>
        </div>
      )}
      <section className="dn-block">
        <h3>Claim information</h3>
        <Facts
          items={[
            ['Submitted by', c.submitted_by_name],
            ['Vendor', c.vendor_name],
            ['Parent category', c.parent_category_name],
            ['Child category', c.child_category_name],
            ['Bill date', dateLabel(c.bill_date)],
            ['Comments', c.comments],
            [
              'Approval requirement',
              own
                ? 'Treasurer reimbursement with proof'
                : needsApproval(c.claimed_amount_paise)
                  ? 'Explicit Treasurer approval'
                  : 'Automatic eligibility',
            ],
          ]}
        />
      </section>
      <section className="dn-block">
        <h3>Bill attachment</h3>
        {role === 'member_auditor' ? (
          <p>Evidence is available to authorised users.</p>
        ) : (
          <Evidence files={bill} />
        )}
      </section>
      {c.status === 'settled' && (
        <section className="dn-block">
          <h3>Settlement</h3>
          <Facts
            items={[
              ['Amount paid', c.settled_amount_paise === null ? null : money(c.settled_amount_paise)],
              [
                'Claimed amount',
                c.settled_amount_paise !== c.claimed_amount_paise ? money(c.claimed_amount_paise) : null,
              ],
              ['Payment date', c.settled_on ? dateLabel(c.settled_on) : null],
              ['Payment method', methodLabel(c.settled_payment_method)],
              ['Paid by', c.settled_by_name],
              ['Payment reference', c.settled_payment_reference],
              [
                'Approval',
                own
                  ? 'Settled with proof of repayment'
                  : c.approval_type === 'explicit_treasurer_approval'
                    ? 'Explicit at settlement'
                    : 'Automatic at settlement',
              ],
            ]}
          />
          {role !== 'member_auditor' && <Evidence files={c.settlement_attachments ?? []} />}
          {expense && (
            <Link
              onClick={() => openExpense(expense)}
              small={`${expense.funding_class === 'committee_bank' ? 'Bank' : 'Cash'} · ${dateLabel(expense.paid_on)}`}
            >
              View linked paid expense · <b>{money(expense.amount_paise)}</b>
            </Link>
          )}
        </section>
      )}
      <Timeline id={c.claim_id} uid={uid} role={role} claim={c} />
    </>
  );
}

export function ExpenseDetail({
  r,
  uid,
  role,
  claim,
  records,
  openClaim,
  openRecord,
  openDonation,
}: {
  r: ExpenseRecord;
  uid: string;
  role: Role;
  claim?: ClaimRow;
  records: ExpenseRecord[];
  openClaim: (c: ClaimRow) => void;
  openRecord: (e: ExpenseRecord) => void;
  openDonation: (kind: 'donation' | 'sponsorship') => void;
}) {
  const admin = role === 'treasurer_admin';
  const status = expenseLabel(r);
  const direct = isDirectClass(r.funding_class);
  const original = r.reverses_id ?? r.replaces_id;
  const find = (id: string | null) => records.find((x) => x.expense_id === id);
  const related: [string, ExpenseRecord][] = [];
  const next = r.replaced_by_id ? find(r.replaced_by_id) : undefined;
  const prev = original ? find(original) : undefined;
  if (next) related.push(['View replacement', next]);
  if (prev) related.push(['View original expense', prev]);
  return (
    <>
      <div className="dn-hero-card">
        <span>{r.vendor_name}</span>
        <strong
          className={r.entry_kind === 'reversal' ? 'negative' : r.status === 'posted' ? 'positive' : ''}
        >
          {r.entry_kind === 'reversal' ? '−' : ''}
          {money(r.amount_paise)}
        </strong>
        <Badge status={status} />
      </div>
      {r.status === 'pending' && (
        <div className="dn-info warn" role="note">
          <span>
            {verifiedElsewhere(r)
              ? 'Awaiting verification with its linked contribution in the Donation module. It does not yet count as spending.'
              : 'Awaiting Treasurer verification. It is excluded from confirmed expenses and committee cash.'}
          </span>
        </div>
      )}
      {r.status === 'rejected' && (
        <div className="dn-info warn" role="note">
          <span>
            Rejected{r.rejected_by_name ? ` by ${r.rejected_by_name}` : ''}
            {r.rejected_at ? ` on ${dateLabel(r.rejected_at.slice(0, 10))}` : ''}
            {r.rejection_reason ? `: ${r.rejection_reason}.` : '.'} It never counted as spending.
          </span>
        </div>
      )}
      {r.reversed_by_id && r.status === 'posted' && (
        <div className="dn-info" role="note">
          <span>This expense was corrected. The replacement is the amount that counts.</span>
        </div>
      )}
      {direct && (
        <section className="dn-block">
          <h3>Paid by a {r.funding_class === 'sponsor_direct' ? 'sponsor' : 'donor'}</h3>
          <div className="dn-info" role="note">
            <Store />
            <span>Counts towards event spending. Committee Bank and Cash are unchanged.</span>
          </div>
        </section>
      )}
      <section className="dn-block">
        <h3>Expense information</h3>
        <Facts
          items={[
            ['Vendor', r.vendor_name],
            ['Parent category', r.parent_category_name],
            ['Child category', r.child_category_name],
            ['Payment date', dateLabel(r.paid_on)],
            ['Payment method', methodLabel(r.payment_method)],
            ['Funding source', fundingLabel(r.funding_class, r.funding_source, admin)],
            ['Cash held by', r.cash_holder_name],
            ['Recorded by', r.recorded_by_name],
            ['Recorded', when(r.recorded_at)],
            ['Payment reference', r.payment_reference],
            ['Confirmed by', r.verified_by_name],
            ['Confirmed on', r.verified_at ? when(r.verified_at) : null],
            ['Evidence exception', r.evidence_exception_reason],
            ['Comments', r.comments],
          ]}
        />
      </section>
      {r.claim_id && (
        <section className="dn-block">
          <h3>Linked reimbursement</h3>
          {claim ? (
            <Link onClick={() => openClaim(claim)} small={claimLabel(claim.status, role)}>
              Claim by <b>{claim.submitted_by_name}</b> · {money(claim.claimed_amount_paise)} claimed
            </Link>
          ) : (
            <p>
              Reimbursement{r.claim_submitter_name ? ` for ${r.claim_submitter_name}` : ''}. Claim details are
              private to the volunteer and the Treasurer.
            </p>
          )}
        </section>
      )}
      {r.linked_kind && (
        <section className="dn-block">
          <h3>Linked contribution</h3>
          <Link
            onClick={() => openDonation(r.linked_kind as 'donation' | 'sponsorship')}
            small={`${r.linked_kind === 'sponsorship' ? 'Sponsorship' : 'Donation'} · opens in the Donation module`}
          >
            <b>{r.linked_party_name}</b> · {money(r.amount_paise)}
          </Link>
        </section>
      )}
      <section className="dn-block">
        <h3>Supporting evidence</h3>
        {role === 'member_auditor' ? (
          <p>Evidence is available to authorised users.</p>
        ) : (
          <Evidence key={r.expense_id} files={r.attachments} />
        )}
      </section>
      {(r.correction_reason || related.length > 0) && (
        <section className="dn-block">
          <h3>Correction</h3>
          <Facts
            items={[
              [
                'Type',
                r.entry_kind === 'reversal'
                  ? 'Reverses an earlier expense'
                  : r.entry_kind === 'replacement'
                    ? 'Replaces an earlier expense'
                    : 'Corrected by a later entry',
              ],
              ['Reason', r.correction_reason],
              ['Corrected on', r.corrected_at ? when(r.corrected_at) : null],
            ]}
          />
          {related.map(([label, x]) => (
            <Link key={label} onClick={() => openRecord(x)} small={expenseLabel(x)}>
              <ReceiptText /> {label} · <b>{money(x.amount_paise)}</b>
            </Link>
          ))}
        </section>
      )}
      <Timeline id={r.expense_id} uid={uid} role={role} />
    </>
  );
}
