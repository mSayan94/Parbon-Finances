/**
 * Parbon Fund Tracker — build + project configuration.
 *
 * PUBLIC file (committed and served to every visitor). The publishable key is designed to be
 * public: it only identifies the project; every row is protected by database policies.
 * NEVER put a service-role / secret key, a password or any donor data here.
 */
self.PF_CONFIG = {
  SUPABASE_URL: 'https://cgcwadfwdlrhzckuxnqc.supabase.co',
  SUPABASE_KEY: 'sb_publishable_elFNX4chmwz3cVcFrqNQPA_sPY6BprT',
  /** Keep in step with sw.js (./scripts/release.sh <version>). */
  APP_VERSION: '2.2.0',
};
