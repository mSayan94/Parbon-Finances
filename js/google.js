/**
 * Parbon Fund Tracker — Google sign-in and the Sheets REST client.
 *
 * There is no backend any more. The page signs in to Google (Google Identity
 * Services, token model) and calls the Google Sheets API directly with that
 * token. Access control is therefore Google's own: only an account the
 * spreadsheet is shared with can read or write it, and the spreadsheet itself
 * stays private. That is why the Sheet ID and OAuth client ID below are safe to
 * sit in config.js — neither is a secret, and neither opens anything on its own.
 *
 * Needs (once, see DEPLOY.md): a Google Cloud OAuth "Web application" client ID
 * with this site's address as an authorised JavaScript origin, and the Google
 * Sheets API enabled on that project.
 */
(function () {
  'use strict';

  var CFG = self.PF_CONFIG || {};
  var LS_CLIENT = 'pf-client-id';
  var LS_SHEET = 'pf-sheet-id';
  var LS_SIGNED_IN = 'pf-signed-in';
  var SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

  function lsGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  var memory = { client: '', sheet: '' };

  function getClientId() { return (lsGet(LS_CLIENT) || memory.client || CFG.GOOGLE_CLIENT_ID || '').trim(); }
  function getSheetId() { return (lsGet(LS_SHEET) || memory.sheet || CFG.SHEET_ID || '').trim(); }

  /** Accepts a bare ID or a pasted spreadsheet URL. */
  function parseSheetId(text) {
    var s = String(text || '').trim();
    var m = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]+)/);
    if (m) return m[1];
    return /^[A-Za-z0-9_-]{20,}$/.test(s) ? s : '';
  }

  function fail(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }

  /* ---------------------------------------------------------------
     TOKEN
  --------------------------------------------------------------- */
  var token = '';
  var expiresAt = 0;
  var gsiPromise = null;

  function loadGsi() {
    if (self.google && self.google.accounts && self.google.accounts.oauth2) return Promise.resolve();
    if (gsiPromise) return gsiPromise;
    gsiPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { gsiPromise = null; reject(fail('network', 'Could not load Google sign-in. Check the connection.')); };
      document.head.appendChild(s);
    });
    return gsiPromise;
  }

  /** prompt: '' = silent if already consented, 'select_account' = pick one. */
  function requestToken(prompt) {
    return loadGsi().then(function () {
      return new Promise(function (resolve, reject) {
        var client = self.google.accounts.oauth2.initTokenClient({
          client_id: getClientId(),
          scope: SCOPE,
          callback: function (resp) {
            if (resp && resp.access_token) {
              token = resp.access_token;
              expiresAt = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
              lsSet(LS_SIGNED_IN, '1');
              resolve(token);
            } else {
              reject(fail('auth', (resp && (resp.error_description || resp.error)) || 'Google did not sign you in.'));
            }
          },
          error_callback: function (err) {
            reject(fail('auth', (err && (err.message || err.type)) || 'Google sign-in was closed.'));
          },
        });
        client.requestAccessToken({ prompt: prompt });
      });
    });
  }

  function tokenValid() { return !!token && Date.now() < expiresAt - 60000; }

  /* ---------------------------------------------------------------
     SIGN-IN SCREEN (reuses the lock-screen styling)
  --------------------------------------------------------------- */
  var pending = null;
  var lockEl = null;

  function note(text) {
    var n = document.getElementById('pfLockNote');
    if (!n) return;
    n.hidden = !text;
    n.textContent = text || '';
  }

  function buildScreen() {
    if (lockEl) return lockEl;
    var el = document.createElement('div');
    el.className = 'pf-lock';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.innerHTML =
      '<form class="pf-lock-card" id="pfLockForm" novalidate>' +
        '<img class="pf-lock-logo" src="./icons/icon-192.png" alt="">' +
        '<h1 class="pf-lock-title display">Parbon Fund Tracker</h1>' +
        '<p class="pf-lock-sub">Sign in with the Google account that owns the accounts spreadsheet.</p>' +
        '<div class="pf-lock-note" id="pfLockNote" hidden></div>' +
        '<div class="pf-lock-field" id="pfLockClientField" hidden>' +
          '<label for="pfLockClient">Google client ID</label>' +
          '<input id="pfLockClient" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="123456-abc.apps.googleusercontent.com">' +
          '<small>From Google Cloud (see DEPLOY.md). Asked once, then remembered on this device.</small>' +
        '</div>' +
        '<div class="pf-lock-field" id="pfLockSheetField" hidden>' +
          '<label for="pfLockSheet">Spreadsheet link or ID</label>' +
          '<input id="pfLockSheet" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://docs.google.com/spreadsheets/d/…">' +
        '</div>' +
        '<button class="pf-lock-btn" id="pfLockBtn" type="submit">Sign in with Google</button>' +
        '<p class="pf-lock-foot">Parbon Sanskritik Samity · v' + (CFG.APP_VERSION || '?') + '</p>' +
      '</form>';
    document.body.appendChild(el);
    lockEl = el;
    return el;
  }

  function showScreen(message) {
    if (pending) return pending;
    pending = new Promise(function (resolve) {
      var el = buildScreen();
      var clientField = el.querySelector('#pfLockClientField');
      var sheetField = el.querySelector('#pfLockSheetField');
      var clientInput = el.querySelector('#pfLockClient');
      var sheetInput = el.querySelector('#pfLockSheet');
      var btn = el.querySelector('#pfLockBtn');
      var needClient = !getClientId();
      var needSheet = !getSheetId();
      clientField.hidden = !needClient;
      sheetField.hidden = !needSheet;
      note(message || '');
      el.classList.add('open');
      document.documentElement.classList.add('pf-locked');

      el.querySelector('#pfLockForm').onsubmit = function (e) {
        e.preventDefault();
        if (btn.disabled) return;
        if (needClient) {
          var c = clientInput.value.trim();
          if (!/\.apps\.googleusercontent\.com$/.test(c)) { note('That does not look like a Google client ID (it ends in .apps.googleusercontent.com).'); return; }
          memory.client = c; lsSet(LS_CLIENT, c);
        }
        if (needSheet) {
          var id = parseSheetId(sheetInput.value);
          if (!id) { note('Paste the spreadsheet link, or its ID.'); return; }
          memory.sheet = id; lsSet(LS_SHEET, id);
        }
        btn.disabled = true; btn.textContent = 'Opening Google…';
        // Called straight from the tap, so the browser allows the pop-up.
        requestToken('select_account').then(function () {
          // Prove the account can actually open the spreadsheet before closing.
          return rest('GET', '{id}' + '?fields=properties.title');
        }).then(function () {
          el.classList.remove('open');
          document.documentElement.classList.remove('pf-locked');
          btn.disabled = false; btn.textContent = 'Sign in with Google';
          pending = null;
          resolve();
        }).catch(function (err) {
          btn.disabled = false; btn.textContent = 'Sign in with Google';
          if (err.code === 'forbidden' || err.code === 'notfound') {
            // Wrong sheet, or a Google account without access: let it be fixed.
            sheetField.hidden = false; needSheet = true; sheetInput.value = '';
            memory.sheet = ''; lsDel(LS_SHEET);
          }
          note(err.message);
        });
      };
    });
    return pending;
  }

  /** A valid token, signing in first if there isn't one. */
  async function getToken() {
    if (tokenValid()) return token;
    if (getClientId() && getSheetId() && lsGet(LS_SIGNED_IN)) {
      try { return await requestToken(''); } catch (e) { /* needs a tap — fall through */ }
    }
    await showScreen('');
    return token;
  }

  /* ---------------------------------------------------------------
     SHEETS REST
  --------------------------------------------------------------- */
  var BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

  async function rest(method, path, body, _retried) {
    var t = tokenValid() ? token : await getToken();
    // The sheet ID is filled in only now: on a first launch it is typed in on the
    // sign-in screen that getToken() just waited for.
    path = path.replace('{id}', '/' + getSheetId());
    var timer = new AbortController();
    var to = setTimeout(function () { timer.abort(); }, Number(CFG.REQUEST_TIMEOUT_MS) || 25000);
    var res;
    try {
      res = await fetch(BASE + path, {
        method: method,
        headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
        signal: timer.signal,
      });
    } catch (e) {
      throw fail('network', e && e.name === 'AbortError'
        ? 'Google took too long to answer. The change may still have been saved — check the list before entering it again.'
        : 'Could not reach Google. Check the connection.');
    } finally {
      clearTimeout(to);
    }
    if (res.status === 401 && !_retried) {
      token = ''; expiresAt = 0;
      return rest(method, path, body, true);
    }
    var data = null;
    try { data = await res.json(); } catch (e) { /* non-JSON body */ }
    if (res.ok) return data || {};
    var msg = (data && data.error && data.error.message) || ('Google returned HTTP ' + res.status + '.');
    if (res.status === 401) throw fail('auth', 'Google sign-in has expired. Sign in again.');
    if (res.status === 403) throw fail('forbidden', 'This Google account is not allowed to open that spreadsheet (' + msg + ').');
    if (res.status === 404) throw fail('notfound', 'That spreadsheet could not be found. Check the link.');
    if (res.status === 429) throw fail('network', 'Google is rate-limiting requests. Wait a moment and try again.');
    throw fail('server', msg);
  }

  function enc(range) { return encodeURIComponent(range); }

  var sheets = {
    meta: function () {
      return rest('GET', '{id}' + '?fields=properties.timeZone,sheets.properties(sheetId,title)');
    },
    /** ranges -> array of 2-D value arrays. Dates come back as serial numbers. */
    read: async function (ranges) {
      var q = ranges.map(function (r) { return 'ranges=' + enc(r); }).join('&');
      var out = await rest('GET', '{id}' + '/values:batchGet?' +
        q + '&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER');
      return (out.valueRanges || []).map(function (v) { return v.values || []; });
    },
    /** [{range, values}] written as if typed in, so '2026-11-29' becomes a date. */
    write: function (data) {
      return rest('POST', '{id}' + '/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: data });
    },
    clear: function (ranges) {
      return rest('POST', '{id}' + '/values:batchClear', { ranges: ranges });
    },
    structure: function (requests) {
      return rest('POST', '{id}' + ':batchUpdate', { requests: requests });
    },
  };

  function signOut() {
    var t = token;
    token = ''; expiresAt = 0;
    lsDel(LS_SIGNED_IN);
    try { if (t && self.google && self.google.accounts) self.google.accounts.oauth2.revoke(t, function () {}); } catch (e) {}
    showScreen('Signed out.');
  }

  self.PF = self.PF || {};
  self.PF.google = { getToken: getToken, signOut: signOut, getSheetId: getSheetId, parseSheetId: parseSheetId };
  self.PF.sheets = sheets;
  // Kept so the footer button and any older call site keep working.
  self.PF.api = { lock: signOut };
})();
