import { supabase, ok } from '../supabase';

export interface ActionItem { kind: string; subject_id: string; doc_no: string | null; title: string | null; amount: number | null; since: string | null; priority: number; flag: 'over_budget' | 'unplanned' | null }
export interface VolunteerActivity { user_id: string; donations: number; donations_amount: number; validated: number; pending: number; expenses: number; expenses_amount: number }
export interface SearchHit { kind: string; id: string; label: string; detail: string | null; amount: number | null }
export interface ClosingReport { event_name: string; as_of: string; opening_bank: number; opening_cash: number; previous_carry_forward: number; donations_received: number; sponsorship_received: number; direct_sponsorship: number; direct_donor_payments: number; gross_fund_position: number; expenditure: number; unpaid_expenses: number; reimbursements_owed: number; outstanding_obligations: number; closing_bank: number; closing_cash: number; unutilised_funds: number; restricted_funds: number; eligible_carry_forward: number; unallocated_expenditure: number; activities: { activity: string; budget: number; actual: number; unused: number }[] }
export interface ClosingItem { item: string; n: number; amount: number }
export interface Persona { persona: string; is_primary_treasurer: boolean; designation: string | null }
export interface NotificationPref { kind: string; enabled: boolean }

export interface PendingDonation { id: string; doc_no: string; amount: number; received_on: string; mode_id: string; txn_ref: string | null; created_by: string | null; pledges: { donor_id: string } | null }
export interface UnhandedCash { donation_payment_id: string; doc_no: string; received_on: string; amount: number; donor_id: string; collector_id: string | null }
export interface Handover { id: string; collector_id: string; handover_date: string; total_amount: number; status: string; notes: string | null; dispute_reason: string | null }
export interface Reimbursement { id: string; expense_id: string; amount: number; paid_to_vendor_on: string; status: string; created_for: string; returned_reason: string | null; decision_reason: string | null; expenses: { doc_no: string; description: string; bill_amount: number } | null }
export interface D2vExpense { id: string; doc_no: string; description: string; bill_amount: number; status: string; bill_date: string; requested_by: string; vendor_id: string | null; category_id: string }
export interface Member { user_id: string; full_name: string; persona: string; is_primary_treasurer: boolean; designation: string | null; status: string }
export interface CommitteeRow { id: string; person_name: string; designation: string; persona: string; is_primary_treasurer: boolean; started_on: string; ended_on: string | null; change_note: string | null }
export interface AccessRequest { id: string; email: string; full_name: string; note: string | null; status: string; created_at: string }
export interface ActivityBudget { id: string; event_id: string; activity_id: string; suggested_amount: number | null; approved_budget: number; status: string; revision: number; revision_reason: string | null }
export interface Activity { id: string; name: string; is_active: boolean; sort_order: number }
export interface FlagRow { [k: string]: unknown }

/** v2.0 reads and writes. Every write is an RPC; the database checks permission and workflow state. */
export const v2 = {
  async myPersona(): Promise<Persona | null> { return ok(await supabase.rpc('my_persona')) as Persona | null; },
  async actionItems(yearId: string | null): Promise<ActionItem[]> { return (ok(await supabase.rpc('my_action_items', { p_year_id: yearId })) ?? []) as ActionItem[]; },
  async volunteerActivity(yearId: string, userId?: string): Promise<VolunteerActivity[]> {
    return (ok(await supabase.rpc('volunteer_activity', { p_year_id: yearId, p_user_id: userId ?? null })) ?? []) as VolunteerActivity[];
  },
  async search(query: string, yearId: string | null): Promise<SearchHit[]> { return (ok(await supabase.rpc('global_search', { p_query: query, p_year_id: yearId })) ?? []) as SearchHit[]; },
  async closingSummary(eventId: string): Promise<ClosingItem[]> { return (ok(await supabase.rpc('event_closing_summary', { p_event_id: eventId })) ?? []) as ClosingItem[]; },
  async closingReport(eventId: string): Promise<ClosingReport> { return ok(await supabase.rpc('event_closing_report', { p_event_id: eventId })) as ClosingReport; },
  async finaliseEvent(eventId: string, reason?: string) { ok(await supabase.rpc('finalise_event', { p_event_id: eventId, p_reason: reason ?? null })); },
  async notificationPrefs(): Promise<NotificationPref[]> { return ok(await supabase.from('notification_preferences').select('kind,enabled')) as NotificationPref[]; },
  async setNotificationPref(kind: string, enabled: boolean) { ok(await supabase.rpc('set_notification_preference', { p_kind: kind, p_enabled: enabled })); },
  /** How the vendor was paid, on an ordinary bill or reimbursement. */
  async setExpensePaymentMode(expenseId: string, modeId: string) { ok(await supabase.rpc('set_expense_payment_mode', { p_expense_id: expenseId, p_mode_id: modeId })); },
  /** A sponsor paid the vendor for a bill. One call: the sponsor's promise for the event (or a new one), the bill as approved and paid, and the sponsor-funded payment. Bank and cash do not move. */
  async recordSponsorPaidExpense(a: { yearId: string; sponsorId: string; eventId: string; categoryId: string; vendorId: string; description: string; amount: number; paidOn: string; invoiceNo?: string; billDate?: string; txnRef?: string; unplannedReason?: string; billProof: unknown }) {
    return ok(await supabase.rpc('record_sponsor_paid_expense', { p_year_id: a.yearId, p_sponsor_id: a.sponsorId, p_event_id: a.eventId, p_category_id: a.categoryId, p_vendor_id: a.vendorId, p_description: a.description,
      p_amount: a.amount, p_paid_on: a.paidOn, p_invoice_no: a.invoiceNo || null, p_bill_date: a.billDate || null, p_txn_ref: a.txnRef || null, p_is_unplanned: !!a.unplannedReason, p_unplanned_reason: a.unplannedReason || null,
      p_bill_proof: a.billProof })) as unknown as { expense_id: string; sponsorship_id?: string; payment_id?: string; new_promise?: boolean; pending_approval: boolean };
  },
  // ---- donation validation and cash handover
  async pendingDonations(yearId: string) {
    return ok(await supabase.from('donation_payments').select('id,doc_no,amount,received_on,mode_id,txn_ref,created_by,pledges(donor_id)').eq('year_id', yearId).eq('status', 'pending_verification').order('received_on')) as unknown as PendingDonation[];
  },
  async verifyDonation(id: string) { ok(await supabase.rpc('verify_donation', { p_payment_id: id })); },
  async verifyDonations(yearId: string, ids?: string[]) { return ok(await supabase.rpc('verify_donations', { p_year_id: yearId, p_payment_ids: ids ?? null })) as number; },
  async rejectDonation(id: string, reason: string) { ok(await supabase.rpc('reject_donation', { p_payment_id: id, p_reason: reason })); },
  async unhandedCash(yearId: string) { return ok(await supabase.from('v_unhanded_cash_donations').select('donation_payment_id,doc_no,received_on,amount,donor_id,collector_id').eq('year_id', yearId)) as unknown as UnhandedCash[]; },
  async handovers(yearId: string) { return ok(await supabase.from('cash_handovers').select('id,collector_id,handover_date,total_amount,status,notes,dispute_reason').eq('year_id', yearId).order('handover_date', { ascending: false })) as unknown as Handover[]; },
  async submitHandover(a: { yearId: string; ids: string[]; date: string; notes?: string }) {
    return ok(await supabase.rpc('submit_cash_handover', { p_year_id: a.yearId, p_donation_payment_ids: a.ids, p_handover_date: a.date, p_notes: a.notes || null })) as string;
  },
  async reconcileHandover(id: string, accept: boolean, reason?: string) { ok(await supabase.rpc('reconcile_cash_handover', { p_handover_id: id, p_accept: accept, p_reason: reason || null })); },
  // ---- reimbursements and direct-to-vendor
  async reimbursements(yearId: string) {
    return ok(await supabase.from('expense_reimbursements').select('id,expense_id,amount,paid_to_vendor_on,status,created_for,returned_reason,decision_reason,expenses(doc_no,description,bill_amount)').eq('year_id', yearId).order('created_at', { ascending: false })) as unknown as Reimbursement[];
  },
  /** The reimbursement claims made against one bill (a bill can have several, paid in instalments). */
  async reimbursementsOf(expenseId: string) {
    return ok(await supabase.from('expense_reimbursements').select('id,expense_id,amount,paid_to_vendor_on,status,created_for,returned_reason,decision_reason,expenses(doc_no,description,bill_amount)').eq('expense_id', expenseId).order('created_at')) as unknown as Reimbursement[];
  },
  async submitReimbursement(a: { yearId: string; parentExpenseId?: string | null; categoryId: string; vendorId: string | null; createdFor?: string | null; description: string; billAmount: number; claimAmount: number; invoiceNo?: string; billDate?: string; paidOn?: string; eventId?: string | null; activityId?: string | null; unplannedReason?: string; proof: unknown | null; notes?: string }) {
    return ok(await supabase.rpc('submit_reimbursement', { p_year_id: a.yearId, p_category_id: a.categoryId, p_vendor_id: a.vendorId, p_created_for: a.createdFor ?? null, p_description: a.description, p_bill_amount: a.billAmount, p_claim_amount: a.claimAmount,
      p_invoice_no: a.invoiceNo || null, p_bill_date: a.billDate || null, p_paid_to_vendor_on: a.paidOn || null, p_event_id: a.eventId || null, p_activity_id: a.activityId || null,
      p_parent_expense_id: a.parentExpenseId || null, p_is_unplanned: !!a.unplannedReason, p_unplanned_reason: a.unplannedReason || null, p_proof: a.proof, p_notes: a.notes || null })) as unknown;
  },
  /** The Treasurer approves a claim and it is settled in the same step: posted as an expense and taken from the payment mode's account. */
  async approveReimbursementAndPay(id: string, modeId: string, comment?: string, txnRef?: string) { return ok(await supabase.rpc('approve_reimbursement_and_pay', { p_claim_id: id, p_mode_id: modeId, p_comment: comment || null, p_txn_ref: txnRef || null })) as string; },
  async approveReimbursement(id: string, comment?: string) { ok(await supabase.rpc('approve_reimbursement', { p_claim_id: id, p_comment: comment || null })); },
  async returnReimbursement(id: string, reason: string) { ok(await supabase.rpc('return_reimbursement', { p_claim_id: id, p_reason: reason })); },
  async rejectReimbursement(id: string, reason: string) { ok(await supabase.rpc('reject_reimbursement', { p_claim_id: id, p_reason: reason })); },
  async markReimbursementPaid(id: string, modeId: string, txnRef?: string) { return ok(await supabase.rpc('mark_reimbursement_paid', { p_claim_id: id, p_mode_id: modeId, p_txn_ref: txnRef || null })) as string; },
  async d2vPending(yearId: string) {
    return ok(await supabase.from('expenses').select('id,doc_no,description,bill_amount,status,bill_date,requested_by,vendor_id,category_id').eq('year_id', yearId).eq('expense_kind', 'd2v').in('status', ['pending_verification', 'returned']).order('bill_date')) as unknown as D2vExpense[];
  },
  async recordD2v(a: { yearId: string; categoryId: string; vendorId: string; description: string; billAmount: number; payAmount: number; modeId: string; paidOn: string; invoiceNo?: string; billDate?: string; txnRef?: string; eventId?: string | null; activityId?: string | null; billProof: unknown | null; paymentProof: unknown | null; justification?: string; unplannedReason?: string }) {
    return ok(await supabase.rpc('record_d2v_expense', { p_year_id: a.yearId, p_category_id: a.categoryId, p_vendor_id: a.vendorId, p_description: a.description, p_bill_amount: a.billAmount, p_pay_amount: a.payAmount,
      p_mode_id: a.modeId, p_paid_on: a.paidOn, p_invoice_no: a.invoiceNo || null, p_bill_date: a.billDate || null, p_txn_ref: a.txnRef || null, p_event_id: a.eventId || null, p_activity_id: a.activityId || null,
      p_is_unplanned: !!a.unplannedReason, p_unplanned_reason: a.unplannedReason || null, p_bill_proof: a.billProof, p_payment_proof: a.paymentProof, p_no_evidence_justification: a.justification || null })) as string;
  },
  async verifyD2v(id: string, comment?: string) { return ok(await supabase.rpc('verify_d2v_expense', { p_expense_id: id, p_comment: comment || null })) as string; },
  async returnExpense(id: string, reason: string) { ok(await supabase.rpc('return_expense', { p_expense_id: id, p_reason: reason })); },
  // ---- people, committee, access
  async memberDirectory() { return ok(await supabase.rpc('org_members_directory')) as Member[]; },
  async committee() { return ok(await supabase.from('committee_history').select('id,person_name,designation,persona,is_primary_treasurer,started_on,ended_on,change_note').order('started_on', { ascending: false })) as unknown as CommitteeRow[]; },
  async setMemberPersona(userId: string, persona: string, designation: string | null, reason: string | null) { ok(await supabase.rpc('set_member_persona', { p_user_id: userId, p_persona: persona, p_designation: designation, p_reason: reason })); },
  async setMemberStatus(userId: string, status: 'active' | 'inactive', reason: string) { ok(await supabase.rpc('set_member_status', { p_user_id: userId, p_status: status, p_reason: reason })); },
  async transferPrimaryTreasurer(toUserId: string, reason: string) { ok(await supabase.rpc('transfer_primary_treasurer', { p_to_user_id: toUserId, p_reason: reason })); },
  async accessRequests() { return ok(await supabase.from('access_requests').select('id,email,full_name,note,status,created_at').eq('status', 'pending').order('created_at')) as unknown as AccessRequest[]; },
  async decideAccessRequest(id: string, approve: boolean, persona: string, reason?: string) { ok(await supabase.rpc('decide_access_request', { p_request_id: id, p_approve: approve, p_persona: persona, p_reason: reason || null })); },
  async joinableOrgs() { return (ok(await supabase.rpc('list_joinable_organisations')) ?? []) as { id: string; name: string; slug: string }[]; },
  async myAccessRequests() { return (ok(await supabase.rpc('my_access_requests')) ?? []) as { id: string; organisation_id: string; org_name: string; status: string; decision_reason: string | null; created_at: string }[]; },
  async requestAccess(orgId: string, fullName: string, note?: string) { return ok(await supabase.rpc('request_organisation_access', { p_org_id: orgId, p_full_name: fullName, p_note: note || null })) as string; },
  async saveExpenseCategory(a: { id?: string; name: string; active: boolean; sort: number }) { return ok(await supabase.rpc('save_expense_category', { p_id: a.id ?? null, p_name: a.name, p_is_active: a.active, p_sort_order: a.sort })) as string; },
  async createCommitment(a: { yearId: string; donorId: string; committed: number; categoryId?: string | null; eventId: string; purpose?: string; restricted?: boolean; restrictionNote?: string; solicitorName?: string }) {
    return ok(await supabase.rpc('create_commitment', { p_year_id: a.yearId, p_donor_id: a.donorId, p_committed: a.committed, p_category_id: a.categoryId ?? null, p_event_id: a.eventId ?? null, p_purpose: a.purpose || null, p_is_restricted: !!a.restricted, p_restriction_note: a.restricted ? a.restrictionNote || null : null, p_solicitor_name: a.solicitorName?.trim() || null })) as string;
  },
  async overrideD2vAmount(id: string, amount: number, reason: string) { ok(await supabase.rpc('override_d2v_amount', { p_expense_id: id, p_new_amount: amount, p_reason: reason })); },
  async correctExpensePostPayment(a: { id: string; billDate?: string | null; categoryId?: string | null; paymentId?: string | null; modeId?: string | null; reason: string }) {
    ok(await supabase.rpc('correct_expense_post_payment', { p_expense_id: a.id, p_new_bill_date: a.billDate || null, p_new_category_id: a.categoryId || null, p_payment_id: a.paymentId || null, p_new_mode_id: a.modeId || null, p_reason: a.reason }));
  },
  async activateEvent(id: string) { ok(await supabase.rpc('activate_event', { p_event_id: id })); },
  async saveEventV2(a: { id?: string; yearId?: string; typeId?: string | null; name: string; description?: string; startsOn?: string; endsOn?: string }) {
    return ok(await supabase.rpc('save_event_v2', { p_id: a.id ?? null, p_year_id: a.yearId ?? null, p_event_type_id: a.typeId ?? null, p_name: a.name, p_description: a.description || null, p_starts_on: a.startsOn || null, p_ends_on: a.endsOn || null })) as string;
  },
  async reimbursementLiability() { return ok(await supabase.from('v_reimbursement_liability').select('*')) as unknown as Record<string, unknown>[]; },
  async flagsAll(yearId: string) { return ok(await supabase.from('v_flags').select('*').eq('year_id', yearId)) as unknown as FlagRow[]; },
  async activities() { return ok(await supabase.from('activities').select('id,name,is_active,sort_order').order('sort_order')) as unknown as Activity[]; },
  async activityBudgets(eventId: string) {
    return ok(await supabase.from('event_activity_budgets').select('id,event_id,activity_id,suggested_amount,approved_budget,status,revision,revision_reason').eq('event_id', eventId).eq('is_current', true)) as unknown as ActivityBudget[];
  },
  async suggestActivityBudget(eventId: string, activityId: string, amount: number, notes?: string) { return ok(await supabase.rpc('suggest_activity_budget', { p_event_id: eventId, p_activity_id: activityId, p_amount: amount, p_notes: notes || null })) as string; },
  async publishActivityBudget(eventId: string, activityId: string, amount: number, reason?: string) { return ok(await supabase.rpc('publish_activity_budget', { p_event_id: eventId, p_activity_id: activityId, p_amount: amount, p_reason: reason || null })) as string; },
  async resubmitExpense(a: { id: string; description: string; amount: number; categoryId: string; vendorId?: string | null; invoiceNo?: string; billDate?: string }) {
    ok(await supabase.rpc('resubmit_expense', { p_expense_id: a.id, p_description: a.description, p_bill_amount: a.amount, p_category_id: a.categoryId, p_vendor_id: a.vendorId ?? null, p_invoice_no: a.invoiceNo || null, p_bill_date: a.billDate || null }));
  },
  async resubmitReimbursement(a: { id: string; amount: number; paidOn: string; description?: string; notes?: string }) {
    ok(await supabase.rpc('resubmit_reimbursement', { p_claim_id: a.id, p_amount: a.amount, p_paid_to_vendor_on: a.paidOn, p_description: a.description || null, p_notes: a.notes || null }));
  },
};
