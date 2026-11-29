/**
 * Parbon Fund Tracker — build + endpoint configuration.
 *
 * This file is PUBLIC. It is committed to the repository and served to every
 * visitor. Never put the passcode, a session token, the Google Sheet ID, or
 * anything about a donor in here.
 *
 * Loaded both by the page (as a plain <script>) and, in spirit, by the service
 * worker — hence `self` rather than `window`.
 */
self.PF_CONFIG = {
  /**
   * The Apps Script API deployment's /exec URL.
   *
   * Paste it here after "Deploy > New deployment > Web app" and it applies to
   * everyone. Leave it empty and the app asks for it once on first launch and
   * remembers it on that device (localStorage 'pf-api-url') — useful while
   * testing, and the only option if you would rather the endpoint not sit in a
   * public repository at all.
   *
   * Must end in /exec (not /dev — /dev only ever works for you, while signed in).
   */
  API_BASE_URL: '',

  /**
   * Shown to the user and used to name the service worker's cache. Bump it on
   * every release with  ./scripts/release.sh <version>  which keeps this and
   * sw.js in step — they MUST match or the update check cannot work.
   */
  APP_VERSION: '2.0.0',

  /** How often to re-read the sheet while the app is on screen. */
  POLL_INTERVAL_MS: 25000,

  /** Give up on one API call after this long and treat it as a network blip. */
  REQUEST_TIMEOUT_MS: 25000,
};
