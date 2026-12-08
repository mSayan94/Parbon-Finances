import { createClient } from '@supabase/supabase-js';
import { CONFIG } from './config';

/** The active organisation, sent on every request as x-organisation-id. The database honours it only for an
 *  active member; anything else resolves to no rows. Changing it never grants access, it only selects. */
let activeOrg: string | null = null;
export const setActiveOrg = (id: string | null) => { activeOrg = id; };
export const getActiveOrg = () => activeOrg;

/** "View as" mode: the screens show what another user would see, but the person is still signed in as themselves.
 *  So nothing may be written while it is on. Reads and the read-only functions below go through; everything else is refused here. */
let readOnlyView = false;
export const setReadOnlyView = (on: boolean) => { readOnlyView = on; };
export const READ_ONLY_RPC = new Set(['list_joinable_organisations', 'my_access_requests', 'org_members_directory', 'balance_sheet', 'cash_flow', 'dashboard_totals', 'find_duplicate_expenses', 'income_expenditure', 'my_pending_work', 'my_persona', 'my_action_items', 'volunteer_activity', 'global_search', 'event_closing_summary', 'my_permissions', 'suggest_matches', 'verify_audit_chain', 'year_on_year', 'log_event']);
export const VIEW_AS_MESSAGE = 'You are viewing as another user (read only). Exit that view to make changes.';
export function blockedInViewAs(method: string, url: string): boolean {
  if (!readOnlyView || method === 'GET' || method === 'HEAD') return false;
  const path = new URL(url, 'http://x').pathname;
  if (path.includes('/rest/v1/rpc/')) return !READ_ONLY_RPC.has(path.split('/rpc/')[1] ?? '');
  if (path.includes('/storage/v1/object/sign/')) return false;
  if (path.includes('/functions/v1/')) return true;
  return path.includes('/rest/v1/') || path.includes('/storage/v1/');
}

export const supabase = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: {
    fetch: (input, init = {}) => {
      const headers = new Headers(init.headers);
      if (activeOrg) headers.set('x-organisation-id', activeOrg);
      if (blockedInViewAs((init.method ?? 'GET').toUpperCase(), String(input instanceof Request ? input.url : input)))
        return Promise.resolve(new Response(JSON.stringify({ message: VIEW_AS_MESSAGE }), { status: 403, headers: { 'content-type': 'application/json' } }));
      return fetch(input, { ...init, headers });
    },
  },
});

export class DbError extends Error {}
/** Unwrap a Supabase result: throw the database's own message (it is written for people). */
export function ok<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new DbError(r.error.message);
  return r.data as T;
}
