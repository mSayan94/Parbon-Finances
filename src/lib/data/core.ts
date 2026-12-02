/** The only module that talks to the database. Screens import from here, never from supabase directly.
 *  Reads go through RLS-filtered views; every write is an RPC (the client never writes money tables). */
import { supabase, ok } from '../supabase';
import type { CashFlowRow, Org, PendingWork, Settings, Totals, Year } from '../types';

export const core = {
  async organisations(userId: string): Promise<Org[]> {
    const rows = ok(await supabase.from('organisation_memberships')
      .select('organisations(id,name,slug)').eq('user_id', userId).eq('status', 'active'));
    return (rows as unknown as { organisations: Org }[]).map((r) => r.organisations).filter(Boolean);
  },
  async years(): Promise<Year[]> {
    return ok(await supabase.from('puja_years').select('id,label,start_date,end_date,status').order('start_date', { ascending: false }));
  },
  async settings(): Promise<Settings> {
    const rows = ok(await supabase.from('settings').select('key,value')) as { key: string; value: unknown }[];
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  },
  async myPermissions(): Promise<string[]> { return ok(await supabase.rpc('my_permissions')) ?? []; },
  async pendingWork(): Promise<PendingWork[]> { return ok(await supabase.rpc('my_pending_work')) ?? []; },
  async dashboardTotals(yearId: string): Promise<Totals> { return ok(await supabase.rpc('dashboard_totals', { p_year_id: yearId })); },
  async cashFlow(yearId: string): Promise<CashFlowRow[]> { return ok(await supabase.rpc('cash_flow', { p_year_id: yearId })) ?? []; },
  async profile(userId: string): Promise<{ full_name: string; email: string | null }> {
    return ok(await supabase.from('profiles').select('full_name,email').eq('id', userId).single());
  },
  async registerPush(sub: { platform: string; endpoint: string; p256dh: string; auth: string; label?: string }) {
    ok(await supabase.rpc('register_push_subscription', {
      p_platform: sub.platform, p_endpoint: sub.endpoint, p_p256dh: sub.p256dh, p_auth: sub.auth, p_device_label: sub.label ?? null }));
  },
};
