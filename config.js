/**
 * Parbon Fund Tracker — build + Google configuration.
 *
 * This file is PUBLIC (it is committed and served to every visitor). Nothing in
 * it is a secret, and nothing in it opens anything by itself:
 *   - GOOGLE_CLIENT_ID only identifies this app to Google.
 *   - SHEET_ID only names a spreadsheet; Google opens it solely for an account
 *     the spreadsheet is shared with.
 * Never put an access token, a password, or any donor data here.
 *
 * Loaded by the page as a plain <script>, hence `self` rather than `window`.
 */
self.PF_CONFIG = {
  /** OAuth client ID from Google Cloud (see DEPLOY.md). Empty = ask once on first launch. */
  GOOGLE_CLIENT_ID: '',

  /** The spreadsheet's ID. Empty = ask once on first launch (paste the link). */
  SHEET_ID: '',

  /**
   * Shown to the user and used to name the service worker's cache. Bump it on
   * every release with  ./scripts/release.sh <version>  which keeps this and
   * sw.js in step — they MUST match or the update check cannot work.
   */
  APP_VERSION: '2.0.0',

  /** How often to re-read the sheet while the app is on screen. */
  POLL_INTERVAL_MS: 25000,

  /** Give up on one Google call after this long and treat it as a network blip. */
  REQUEST_TIMEOUT_MS: 25000,
};
