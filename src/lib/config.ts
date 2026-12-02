/**
 * The only file with origin-specific values. PUBLIC: committed and shipped to every browser.
 * The publishable key only identifies the project; every row is protected by database policies.
 * NEVER put a service-role key, a password or donor data here.
 */
export const CONFIG = {
  SUPABASE_URL: 'https://cgcwadfwdlrhzckuxnqc.supabase.co',
  SUPABASE_KEY: 'sb_publishable_elFNX4chmwz3cVcFrqNQPA_sPY6BprT',
  /** Public Web Push (VAPID) key. Empty until the send-push function is deployed; phone registration stays off while empty. */
  VAPID_PUBLIC_KEY: '',
  APP_VERSION: '3.0.0',
} as const;
