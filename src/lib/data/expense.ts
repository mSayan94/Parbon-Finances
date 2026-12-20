import { parseAmount } from '../finance';
import { ok, supabase } from '../supabase';
import { type Result, retryable, uploadProof } from './entries';
import { rows } from './home';

// Fixed workflow rule from the database (parbon.approval_threshold_paise): claims of Rs 2,000 or more
// need explicit Treasurer approval at settlement. Display only; the database enforces it.
export const APPROVAL_THRESHOLD_PAISE = 200000;
export const needsApproval = (paise: number) => paise >= APPROVAL_THRESHOLD_PAISE;

export type FileRef = { id: string; file_kind: string; filename: string };
export type Attachment = FileRef & { mime_type?: string; size_bytes?: number };
export type FundingClass = 'committee_bank' | 'committee_cash' | 'donor_direct' | 'sponsor_direct';
export const isDirectClass = (c: FundingClass) => c === 'donor_direct' || c === 'sponsor_direct';

// One row of v_expense_records (database/020). Sensitive columns are null unless the role may see them.
export type ExpenseRecord = {
  expense_id: string;
  event_id: string;
  claim_id: string | null;
  vendor_contact_id: string;
  vendor_name: string;
  budget_child_category_id: string;
  parent_category_name: string;
  child_category_name: string;
  amount_paise: number;
  signed_amount_paise: number;
  paid_on: string;
  payment_method: 'cash' | 'upi' | 'bank_transfer' | null;
  status: 'pending' | 'posted' | 'rejected';
  entry_kind: 'original' | 'reversal' | 'replacement';
  funding_class: FundingClass;
  funding_source: string | null;
  reverses_id: string | null;
  replaces_id: string | null;
  reversed_by_id: string | null;
  replaced_by_id: string | null;
  is_effective: boolean;
  recorded_at: string;
  verified_at: string | null;
  verified_by_name: string | null;
  payment_reference: string | null;
  comments: string | null;
  recorded_by_name: string | null;
  evidence_exception_reason: string | null;
  cash_holder_name: string | null;
  claim_submitter_name: string | null;
  linked_kind: 'donation' | 'sponsorship' | null;
  linked_payment_id: string | null;
  linked_promise_id: string | null;
  linked_party_name: string | null;
  rejection_reason: string | null;
  rejected_at: string | null;
  rejected_by_name: string | null;
  correction_reason: string | null;
  corrected_at: string | null;
  attachments: Attachment[];
};
export type ClaimStatus = 'submitted' | 'returned' | 'settled' | 'rejected';
// One row of v_reimbursement_requests (volunteers receive only their own claims).
export type ClaimRow = {
  claim_id: string;
  event_id: string;
  parent_category_name: string;
  child_category_name: string;
  budget_child_category_id: string;
  submitted_by_user_id: string;
  submitted_by_name: string;
  vendor_contact_id: string;
  vendor_name: string;
  bill_date: string;
  claimed_amount_paise: number;
  comments: string | null;
  bill_file_id: string | null;
  bill_reference: string | null;
  status: ClaimStatus;
  last_decision_reason: string | null;
  last_decision_action: string | null;
  last_decision_at: string | null;
  approval_type: string | null;
  current_settlement_expense_id: string | null;
  settled_amount_paise: number | null;
  settled_on: string | null;
  settled_payment_method: string | null;
  settled_payment_reference: string | null;
  settled_at: string | null;
  settled_by_name: string | null;
  settlement_attachments: FileRef[] | null;
  created_at: string;
};
export type HistoryRow = { id: string; action: string; changed_at: string; reason: string | null };

const record_fields = [
  'expense_id,event_id,claim_id,vendor_contact_id,vendor_name,budget_child_category_id,parent_category_name,child_category_name',
  'amount_paise,signed_amount_paise,paid_on,payment_method,status,entry_kind,funding_class,funding_source',
  'reverses_id,replaces_id,reversed_by_id,replaced_by_id,is_effective,recorded_at,verified_at,verified_by_name',
  'payment_reference,comments,recorded_by_name,evidence_exception_reason,cash_holder_name,claim_submitter_name',
  'linked_kind,linked_payment_id,linked_promise_id,linked_party_name',
  'rejection_reason,rejected_at,rejected_by_name,correction_reason,corrected_at,attachments',
].join(',');
const claim_fields = [
  'claim_id,event_id,parent_category_name,child_category_name,budget_child_category_id,submitted_by_user_id,submitted_by_name',
  'vendor_contact_id,vendor_name,bill_date,claimed_amount_paise,comments,bill_file_id,bill_reference,status',
  'last_decision_reason,last_decision_action,last_decision_at,approval_type,current_settlement_expense_id',
  'settled_amount_paise,settled_on,settled_payment_method,settled_payment_reference,settled_at,settled_by_name,settlement_attachments,created_at',
].join(',');

export const expenseData = {
  records: (event_id: string) =>
    rows<ExpenseRecord>(
      'v_expense_records',
      record_fields,
      'paid_on,recorded_at,expense_id',
      { event_id },
      true,
    ),
  claims: (event_id: string) =>
    rows<ClaimRow>(
      'v_reimbursement_requests',
      claim_fields,
      'bill_date,created_at,claim_id',
      { event_id },
      true,
    ),
  async history(id: string) {
    return ok(
      await supabase
        .from('v_change_history')
        .select('id,action,changed_at,reason')
        .eq('entity_id', id)
        .order('changed_at', { ascending: false }),
    ) as HistoryRow[];
  },
};

// ---------------------------------------------------------------------------------------------
// Figures. Everything below is derived from rows the database already authorised, in integer paise.
// ---------------------------------------------------------------------------------------------
const sum = (list: { amount: number }[]) => list.reduce((n, r) => n + r.amount, 0);
/** Confirmed expenditure only: posted, not a reversal, not already reversed. Pending and rejected never count. */
export const effective = (records: ExpenseRecord[]) => records.filter((r) => r.is_effective);
export function summarise(records: ExpenseRecord[], claims: ClaimRow[]) {
  const live = effective(records);
  const amounts = (list: ExpenseRecord[]) => sum(list.map((r) => ({ amount: r.amount_paise })));
  const direct = live.filter((r) => isDirectClass(r.funding_class));
  const open = claims.filter((c) => c.status === 'submitted');
  const returned = claims.filter((c) => c.status === 'returned');
  const settled = claims.filter((c) => c.status === 'settled');
  // A pending vendor payment that belongs to a donation or sponsorship is verified in the Donation module.
  const waiting = records.filter((r) => r.status === 'pending' && !r.linked_kind);
  return {
    total: amounts(live),
    bank: amounts(live.filter((r) => r.funding_class === 'committee_bank')),
    cash: amounts(live.filter((r) => r.funding_class === 'committee_cash')),
    direct: amounts(direct),
    reimbursed: amounts(live.filter((r) => r.claim_id)),
    committee: amounts(live.filter((r) => !r.claim_id && !isDirectClass(r.funding_class))),
    pendingClaims: open.reduce((n, c) => n + c.claimed_amount_paise, 0),
    pendingClaimCount: open.length,
    returnedClaims: returned.reduce((n, c) => n + c.claimed_amount_paise, 0),
    returnedClaimCount: returned.length,
    // What was actually paid, so a corrected settlement shows its current amount.
    settledClaims: settled.reduce((n, c) => n + (c.settled_amount_paise ?? c.claimed_amount_paise), 0),
    settledClaimCount: settled.length,
    waiting: amounts(waiting),
    waitingCount: waiting.length,
  };
}
export type Totals = ReturnType<typeof summarise>;

// ---------------------------------------------------------------------------------------------
// Commands. Each posts through one database command; retry keys and uploaded files are stable
// for one open form so a lost response never double-posts.
// ---------------------------------------------------------------------------------------------
export type Sources = { claim: Record<string, unknown>; payment: Record<string, unknown> };
export function expenseCommands(uid: string) {
  const run = retryable();
  const uploaded = new WeakMap<File, Awaited<ReturnType<typeof uploadProof>>>();
  const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
  const upload = async (f: FormData, k: string, kind: string) => {
    const raw = f.get(k);
    if (!(raw instanceof File) || !raw.size) return null;
    const done = uploaded.get(raw) ?? (await uploadProof(raw, uid, kind));
    uploaded.set(raw, done);
    return done;
  };
  const vendor = async (f: FormData) => {
    if (text(f, 'vendor') !== 'new') return text(f, 'vendor');
    const made = await run('create_contact', {
      p_display_name: text(f, 'vendorName'),
      p_contact_kind: text(f, 'vendorKind') || 'person',
    });
    return made.contact_id;
  };
  const common = async (f: FormData) => ({
    p_vendor_contact_id: await vendor(f),
    p_budget_child_category_id: text(f, 'category'),
    p_comments: text(f, 'comments') || null,
  });
  const reference = (f: FormData) => text(f, 'reference') || null;
  const need = <T>(value: T | null, message: string) => {
    if (!value) throw new Error(message);
    return value;
  };
  return {
    async submitClaim(f: FormData) {
      const bill = need(await upload(f, 'bill', 'bill'), 'Attach the vendor bill.');
      return run('submit_claim', {
        ...(await common(f)),
        p_bill_date: text(f, 'date'),
        p_claimed_amount_paise: parseAmount(text(f, 'amount')),
        p_bill: bill,
      });
    },
    async resubmitClaim(id: string, f: FormData) {
      const bill = await upload(f, 'bill', 'bill');
      return run('resubmit_claim', {
        p_claim_id: id,
        ...(await common(f)),
        p_bill_date: text(f, 'date'),
        p_claimed_amount_paise: parseAmount(text(f, 'amount')),
        p_bill: bill,
      });
    },
    async vendorPayment(admin: boolean, f: FormData) {
      const proof = need(
        await upload(f, 'payment_proof', 'payment_proof'),
        'Attach proof of the actual payment.',
      );
      const fundingSource = admin ? text(f, 'funding') : 'volunteer_cash';
      return run('record_expense', {
        ...(await common(f)),
        p_amount_paise: parseAmount(text(f, 'amount')),
        p_paid_on: text(f, 'date'),
        p_funding_source: fundingSource,
        p_payment_method: fundingSource === 'committee_bank' ? text(f, 'method') : 'cash',
        p_payment_reference: reference(f),
        p_files: [proof],
      });
    },
    async ownReimbursement(f: FormData) {
      const bill = need(await upload(f, 'bill', 'bill'), 'Attach the vendor bill.');
      const proof = need(
        await upload(f, 'payment_proof', 'payment_proof'),
        'Attach proof that the committee repaid you.',
      );
      const fundingSource = text(f, 'funding');
      return run('record_own_reimbursement', {
        ...(await common(f)),
        p_bill_date: text(f, 'date'),
        p_amount_paise: parseAmount(text(f, 'amount')),
        p_bill: bill,
        p_payment_proof: proof,
        p_funding_source: fundingSource,
        p_payment_method: fundingSource === 'committee_bank' ? text(f, 'method') : 'cash',
        p_paid_on: text(f, 'paidOn'),
        p_payment_reference: reference(f),
      });
    },
    async settle(claim: ClaimRow, f: FormData): Promise<Result> {
      const proof = await upload(f, 'payment_proof', 'payment_proof');
      const exception = f.get('exception') === 'on' ? text(f, 'exceptionReason') : '';
      if (!proof && !exception) throw new Error('Attach the payment proof or record a justified exception.');
      const fundingSource = text(f, 'funding');
      return run('settle_claim', {
        p_claim_id: claim.claim_id,
        p_funding_source: fundingSource,
        p_payment_method: fundingSource === 'committee_bank' ? text(f, 'method') : 'cash',
        p_paid_on: text(f, 'paidOn'),
        // Explicit approval is only ever sent for claims that need it.
        p_approve: needsApproval(claim.claimed_amount_paise) && f.get('approve') === 'on',
        p_payment_reference: reference(f),
        p_files: proof ? [proof] : null,
        p_evidence_exception_reason: proof ? null : exception,
      });
    },
    returnClaim: (id: string, f: FormData) =>
      run('return_claim', { p_claim_id: id, p_reason: text(f, 'reason') }),
    rejectClaim: (id: string, f: FormData) =>
      run('reject_claim', { p_claim_id: id, p_reason: text(f, 'reason') }),
    async verify(id: string, f: FormData) {
      const extra = await upload(f, 'payment_proof', 'payment_proof');
      return run('verify_volunteer_expense', {
        p_expense_id: id,
        p_payment_reference: reference(f),
        p_files: extra ? [extra] : null,
      });
    },
    rejectExpense: (id: string, f: FormData) =>
      run('reject_pending_record', { p_kind: 'expense', p_id: id, p_reason: text(f, 'reason') }),
    correct: (id: string, f: FormData) =>
      run('correct_posted_record', {
        p_kind: 'paid_expense',
        p_id: id,
        p_changes: {
          amount_paise: parseAmount(text(f, 'amount')),
          paid_on: text(f, 'date'),
          ...(reference(f) ? { payment_reference: reference(f) } : {}),
        },
        p_reason: text(f, 'reason'),
      }),
  };
}
export type ExpenseCommands = ReturnType<typeof expenseCommands>;
