import { createClient } from '@supabase/supabase-js';
import { CONFIG } from './config';
export class DbError extends Error {}
/** Unwrap a Supabase result: throw the database's own message (it is written for people). */
export function ok<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new DbError(r.error.message);
  return r.data as T;
}

export const supabase = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, {
  db: { schema: 'parbon' },
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
