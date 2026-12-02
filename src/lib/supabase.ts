import { createClient } from '@supabase/supabase-js';
import { CONFIG } from './config';

/** The active organisation, sent on every request as x-organisation-id. The database honours it only for an
 *  active member; anything else resolves to no rows. Changing it never grants access, it only selects. */
let activeOrg: string | null = null;
export const setActiveOrg = (id: string | null) => { activeOrg = id; };
export const getActiveOrg = () => activeOrg;

export const supabase = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: {
    fetch: (input, init = {}) => {
      const headers = new Headers(init.headers);
      if (activeOrg) headers.set('x-organisation-id', activeOrg);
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
