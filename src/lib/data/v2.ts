import { supabase, ok } from '../supabase';

export interface ActionItem { kind: string; subject_id: string; doc_no: string | null; title: string | null; amount: number | null; since: string | null; priority: number; flag: 'over_budget' | 'unplanned' | null }
export interface VolunteerActivity { user_id: string; donations: number; donations_amount: number; validated: number; pending: number; expenses: number; expenses_amount: number }
export interface SearchHit { kind: string; id: string; label: string; detail: string | null; amount: number | null }
export interface ClosingItem { item: string; n: number; amount: number }
export interface Persona { persona: string; is_primary_treasurer: boolean; designation: string | null }
export interface NotificationPref { kind: string; enabled: boolean }

/** v2.0 reads and writes. Every write is an RPC; the database checks permission and workflow state. */
export const v2 = {
  async myPersona(): Promise<Persona | null> { return ok(await supabase.rpc('my_persona')) as Persona | null; },
  async actionItems(yearId: string | null): Promise<ActionItem[]> { return (ok(await supabase.rpc('my_action_items', { p_year_id: yearId })) ?? []) as ActionItem[]; },
  async volunteerActivity(yearId: string, userId?: string): Promise<VolunteerActivity[]> {
    return (ok(await supabase.rpc('volunteer_activity', { p_year_id: yearId, p_user_id: userId ?? null })) ?? []) as VolunteerActivity[];
  },
  async search(query: string, yearId: string | null): Promise<SearchHit[]> { return (ok(await supabase.rpc('global_search', { p_query: query, p_year_id: yearId })) ?? []) as SearchHit[]; },
  async closingSummary(eventId: string): Promise<ClosingItem[]> { return (ok(await supabase.rpc('event_closing_summary', { p_event_id: eventId })) ?? []) as ClosingItem[]; },
  async finaliseEvent(eventId: string, reason?: string) { ok(await supabase.rpc('finalise_event', { p_event_id: eventId, p_reason: reason ?? null })); },
  async notificationPrefs(): Promise<NotificationPref[]> { return ok(await supabase.from('notification_preferences').select('kind,enabled')) as NotificationPref[]; },
  async setNotificationPref(kind: string, enabled: boolean) { ok(await supabase.rpc('set_notification_preference', { p_kind: kind, p_enabled: enabled })); },
  async recordVendorSponsorship(a: { sponsorshipId: string; amount: number; paidOn: string; vendorId?: string | null; vendorName?: string; txnRef?: string; notes?: string }) {
    return ok(await supabase.rpc('record_vendor_sponsorship', { p_sponsorship_id: a.sponsorshipId, p_amount: a.amount, p_paid_on: a.paidOn, p_vendor_id: a.vendorId ?? null,
      p_vendor_name: a.vendorName ?? null, p_txn_ref: a.txnRef ?? null, p_notes: a.notes ?? null })) as string;
  },
};
