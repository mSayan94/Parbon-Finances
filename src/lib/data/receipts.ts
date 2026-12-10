import { supabase, ok } from '../supabase';
import type { Proof } from './proof';

export interface DonationRow { id: string; doc_no: string; amount: number; received_on: string; status: string; txn_ref: string | null; notes: string | null; mode_id: string; pledge_id: string; void_reason: string | null; pledges: { donor_id: string } | null }
export interface PledgeStatus { pledge_id: string; donor_id: string; committed_amount: number; via_accounts: number; via_donor_payment: number; received: number; balance_due: number; status: string }
export interface SponsorshipStatus { sponsorship_id: string; sponsor_id: string; event_id: string | null; committed_amount: number; received: number; paid_to_us: number; paid_to_vendors: number; outstanding: number; status: string }
export interface SponsorPayment { id: string; doc_no: string; sponsorship_id: string; amount: number; received_on: string; status: string; txn_ref: string | null; mode_id: string }

export interface DonorHistory { id: string; doc_no: string; amount: number; received_on: string; status: string; year_id: string; mode_id: string }
export interface DonorPledge { id: string; year_id: string; committed_amount: number }

export const receipts = {
  async donorHistory(donorId: string) {
    const [pays, pledges] = await Promise.all([
      supabase.from('donation_payments').select('id,doc_no,amount,received_on,status,year_id,mode_id,pledges!inner(donor_id)').eq('pledges.donor_id', donorId).order('received_on', { ascending: false }),
      supabase.from('pledges').select('id,year_id,committed_amount').eq('donor_id', donorId),
    ]);
    return { payments: ok(pays) as unknown as DonorHistory[], pledges: ok(pledges) as unknown as DonorPledge[] };
  },
  async donations(yearId: string) {
    return ok(await supabase.from('donation_payments').select('id,doc_no,amount,received_on,status,txn_ref,notes,mode_id,pledge_id,void_reason,pledges(donor_id)')
      .eq('year_id', yearId).order('received_on', { ascending: false }).order('doc_no', { ascending: false })) as unknown as DonationRow[];
  },
  async pledges(yearId: string) { return ok(await supabase.from('v_pledge_status').select('*').eq('year_id', yearId)) as unknown as PledgeStatus[]; },
  async sponsorshipStatus(yearId: string) { return ok(await supabase.from('v_sponsorship_status').select('*').eq('year_id', yearId)) as unknown as SponsorshipStatus[]; },
  async sponsorPayments(yearId: string) {
    return ok(await supabase.from('sponsorship_payments').select('id,doc_no,sponsorship_id,amount,received_on,status,txn_ref,mode_id').eq('year_id', yearId)
      .order('received_on', { ascending: false })) as unknown as SponsorPayment[];
  },
  async recordDonation(a: { yearId: string; donorId: string; amount: number; modeId: string; receivedOn: string; txnRef?: string; committed?: number | null; categoryId?: string | null; notes?: string; proof: Proof | null }) {
    return ok(await supabase.rpc('record_donation', { p_year_id: a.yearId, p_donor_id: a.donorId, p_amount: a.amount, p_mode_id: a.modeId, p_received_on: a.receivedOn,
      p_txn_ref: a.txnRef || null, p_committed: a.committed ?? null, p_category_id: a.categoryId || null, p_notes: a.notes || null, p_proof: a.proof })) as string;
  },
  async voidDonation(id: string, reason: string) { ok(await supabase.rpc('void_donation', { p_payment_id: id, p_reason: reason })); },
  async setPledge(yearId: string, donorId: string, committed: number, categoryId?: string | null) {
    return ok(await supabase.rpc('set_pledge', { p_year_id: yearId, p_donor_id: donorId, p_committed: committed, p_category_id: categoryId || null })) as string;
  },
  async createSponsorship(a: { yearId: string; sponsorId: string; committed: number; packageId?: string | null; eventId: string; benefits?: string }) {
    return ok(await supabase.rpc('create_sponsorship', { p_year_id: a.yearId, p_sponsor_id: a.sponsorId, p_committed: a.committed, p_package_id: a.packageId || null, p_event_id: a.eventId || null, p_benefits: a.benefits || null })) as string;
  },
  /** Money from a sponsor for an event: reduces the open promise for that event, or records the amount as a new promise and pays it in full. */
  async receiveFromSponsor(a: { yearId: string; sponsorId: string; eventId: string; amount: number; modeId: string; receivedOn: string; txnRef?: string; notes?: string; proof: Proof | null }) {
    return ok(await supabase.rpc('receive_from_sponsor', { p_year_id: a.yearId, p_sponsor_id: a.sponsorId, p_event_id: a.eventId, p_amount: a.amount, p_mode_id: a.modeId, p_received_on: a.receivedOn,
      p_txn_ref: a.txnRef || null, p_notes: a.notes || null, p_proof: a.proof })) as unknown as { sponsorship_id: string; payment_id: string; new_promise: boolean };
  },
  async recordSponsorPayment(a: { sponsorshipId: string; amount: number; modeId: string; receivedOn: string; txnRef?: string; notes?: string; proof: Proof | null }) {
    return ok(await supabase.rpc('record_sponsorship_payment', { p_sponsorship_id: a.sponsorshipId, p_amount: a.amount, p_mode_id: a.modeId, p_received_on: a.receivedOn,
      p_txn_ref: a.txnRef || null, p_notes: a.notes || null, p_proof: a.proof })) as string;
  },
  async voidSponsorPayment(id: string, reason: string) { ok(await supabase.rpc('void_sponsorship_payment', { p_id: id, p_reason: reason })); },
};
