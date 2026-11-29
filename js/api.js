/**
 * Parbon Fund Tracker — API transport.
 *
 * Replaces google.script.run. The app used to be served BY Apps Script, so it
 * could call server functions directly; it is now a static page on GitHub Pages
 * talking to a separate Apps Script "API" deployment over fetch.
 *
 * Everything the rest of the app needs is still spelled gsRun(name, ...args),
 * so no calling code had to change.
 *
 * Request shape (see Api.gs):
 *   POST <exec url>
 *   Content-Type: text/plain;charset=utf-8     <- NOT application/json, see below
 *   {"action":"getAllData","args":[],"passcode":"..."}
 *   -> {"ok":true,"data":...}
 *   -> {"ok":false,"error":"auth|locked|bad_request|unknown_action|server","message":"..."}
 *
 * Two things here are load-bearing and look like mistakes if you don't know why:
 *
 *  1. Content-Type is text/plain even though the body is JSON. Apps Script does
 *     not answer a CORS preflight (OPTIONS), and application/json is not a
 *     "simple" content type, so it would trigger one and the call would fail
 *     before it was ever sent. text/plain is simple, so the browser sends the
 *     POST straight away. Api.gs parses e.postData.contents itself.
 *
 *  2. credentials:'omit'. The deployment runs as the sheet's owner ("Execute
 *     as: Me"), so the caller's own Google session is irrelevant — and sending
 *     cookies cross-origin to a wildcard-CORS endpoint is refused by the
 *     browser outright.
 *
 * THE PASSCODE GATE IS TEMPORARY. One shared passcode, held in localStorage, is
 * all that stands between the URL and the data; it is here so the app can be
 * used while real accounts (password + fingerprint) are built. Treat the
 * passcode like a door key, not like a password.
 */
(function () {
  'use strict';

  var CFG = self.PF_CONFIG || {};
  var LS_PASSCODE = 'pf-passcode';
  var LS_API_URL = 'pf-api-url';

  /* ---------------------------------------------------------------
     Small storage helpers. Private-mode Safari throws on every write
     and an installed PWA can have its storage cleared under it, so
     nothing here may assume localStorage works.
  --------------------------------------------------------------- */
  function lsGet(key) {
    try { return localStorage.getItem(key) || ''; } catch (e) { return ''; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }
  function lsDel(key) {
    try { localStorage.removeItem(key); } catch (e) {}
  }

  /** Session-only fallback for when localStorage is unavailable: at least the
   *  passcode is not re-asked on every single call within one visit. */
  var memory = { passcode: '', apiUrl: '' };

  function getPasscode() { return lsGet(LS_PASSCODE) || memory.passcode; }
  function setPasscode(v) { memory.passcode = v; lsSet(LS_PASSCODE, v); }
  function clearPasscode() { memory.passcode = ''; lsDel(LS_PASSCODE); }

  /** Per-device override wins over the committed config, so the endpoint can be
   *  pointed at a test deployment (or kept out of the public repo entirely). */
  function getApiUrl() {
    return (lsGet(LS_API_URL) || memory.apiUrl || CFG.API_BASE_URL || '').trim();
  }
  function setApiUrl(v) { memory.apiUrl = v; lsSet(LS_API_URL, v); }

  function hasCredentials() { return !!(getApiUrl() && getPasscode()); }

  /**
   * A one-off id for this request, sent with every call.
   *
   * Why a finance app needs it: Apps Script answers a POST with a 302, and the
   * write has ALREADY HAPPENED by the time that redirect is issued. So a
   * timeout, an aborted request, or a dropped connection does NOT mean the
   * donation was not recorded — and a blind retry would record it twice.
   * Api.gs is meant to remember the ids it has already applied and return the
   * first result again instead of writing a second row. See DEPLOY.md.
   *
   * A server that ignores the field is no worse off than before.
   */
  function newRequestId() {
    try {
      if (self.crypto && self.crypto.randomUUID) return self.crypto.randomUUID();
    } catch (e) {}
    return 'rid-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function fail(code, message) {
    var err = new Error(message);
    err.code = code;
    return err;
  }

  /* ---------------------------------------------------------------
     THE CALL
  --------------------------------------------------------------- */
  function timeoutSignal(ms) {
    if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) {
      try { return { signal: AbortSignal.timeout(ms), cancel: function () {} }; } catch (e) {}
    }
    if (typeof AbortController === 'undefined') return { signal: undefined, cancel: function () {} };
    var ctrl = new AbortController();
    var t = setTimeout(function () { ctrl.abort(); }, ms);
    return { signal: ctrl.signal, cancel: function () { clearTimeout(t); } };
  }

  async function rawCall(action, args, requestId) {
    requestId = requestId || newRequestId();
    var url = getApiUrl();
    if (!url) throw fail('config', 'No API address has been set yet.');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw fail('network', 'This device is offline.');
    }

    var to = timeoutSignal(Number(CFG.REQUEST_TIMEOUT_MS) || 25000);
    var res;
    try {
      res = await fetch(url, {
        method: 'POST',
        // Deliberately text/plain — see the note at the top of this file.
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: action,
          args: args || [],
          passcode: getPasscode(),
          requestId: requestId,
        }),
        credentials: 'omit',
        // Apps Script answers a POST with a 302 to script.googleusercontent.com;
        // the browser follows it and that hop carries the CORS headers.
        redirect: 'follow',
        // Never let the HTTP cache or the service worker answer a write.
        cache: 'no-store',
        signal: to.signal,
      });
    } catch (e) {
      var timedOut = (e && e.name === 'TimeoutError') || (e && e.name === 'AbortError');
      // Deliberately worded to stop a double entry. A timeout here says nothing
      // about whether the sheet applied the change — it very often did.
      throw fail('network', timedOut
        ? 'The sheet did not answer in time. It may still have saved — check the list before entering it again.'
        : 'Could not reach the sheet.');
    } finally {
      to.cancel();
    }

    var text = await res.text();
    var payload;
    try {
      payload = JSON.parse(text);
    } catch (e) {
      // Apps Script hands back an HTML error page when the deployment is wrong
      // (not deployed as a web app, access not set to "Anyone", or a /dev URL
      // being opened by somebody who isn't signed in as the owner).
      throw fail('server', res.ok
        ? 'The API answered with something that is not JSON. Check the deployment URL ends in /exec and its access is set to "Anyone".'
        : 'The API returned an error (HTTP ' + res.status + ').');
    }

    if (payload && payload.ok) return payload.data;

    var code = (payload && payload.error) || 'server';
    var message = (payload && payload.message) || 'The sheet refused the request.';
    throw fail(code, message);
  }

  /* ---------------------------------------------------------------
     CREDENTIALS + LOCK SCREEN

     One shared promise, so that a burst of calls (the 25-second poll
     landing on top of a save, say) raises exactly one lock screen and
     they all resume behind the same unlock.
  --------------------------------------------------------------- */
  var pendingUnlock = null;

  function ensureCredentials() {
    if (hasCredentials()) return Promise.resolve();
    return promptUnlock('');
  }

  function promptUnlock(notice) {
    if (pendingUnlock) return pendingUnlock;
    pendingUnlock = new Promise(function (resolve) {
      showLock(notice, function () {
        pendingUnlock = null;
        resolve();
      });
    });
    return pendingUnlock;
  }

  var lockEl = null;

  function buildLock() {
    if (lockEl) return lockEl;
    var el = document.createElement('div');
    el.className = 'pf-lock';
    el.id = 'pfLock';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Unlock Parbon Fund Tracker');
    el.innerHTML =
      '<form class="pf-lock-card" id="pfLockForm" novalidate>' +
        '<img class="pf-lock-logo" src="./icons/icon-192.png" alt="">' +
        '<h1 class="pf-lock-title display">Parbon Fund Tracker</h1>' +
        '<p class="pf-lock-sub">Enter the passcode to open the accounts.</p>' +
        '<div class="pf-lock-note" id="pfLockNote" hidden></div>' +
        '<div class="pf-lock-field" id="pfLockUrlField" hidden>' +
          '<label for="pfLockUrl">API address</label>' +
          '<input id="pfLockUrl" type="url" inputmode="url" autocomplete="off" ' +
            'autocapitalize="off" spellcheck="false" placeholder="https://script.google.com/…/exec">' +
          '<small>The Apps Script web-app URL, ending in /exec. Asked once, then remembered on this device.</small>' +
        '</div>' +
        '<div class="pf-lock-field">' +
          '<label for="pfLockCode">Passcode</label>' +
          '<input id="pfLockCode" type="password" inputmode="text" autocomplete="current-password" ' +
            'autocapitalize="off" spellcheck="false" placeholder="••••••••">' +
        '</div>' +
        '<button class="pf-lock-btn" id="pfLockBtn" type="submit">Unlock</button>' +
        '<p class="pf-lock-foot">Parbon Sanskritik Samity · v' + (CFG.APP_VERSION || '?') + '</p>' +
      '</form>';
    document.body.appendChild(el);
    lockEl = el;
    return el;
  }

  function showLock(notice, onUnlocked) {
    var el = buildLock();
    var form = el.querySelector('#pfLockForm');
    var urlField = el.querySelector('#pfLockUrlField');
    var urlInput = el.querySelector('#pfLockUrl');
    var codeInput = el.querySelector('#pfLockCode');
    var btn = el.querySelector('#pfLockBtn');
    var note = el.querySelector('#pfLockNote');

    // Only ask for the address when there isn't one — normally config.js has it.
    var needsUrl = !getApiUrl();
    urlField.hidden = !needsUrl;
    if (needsUrl) urlInput.value = lsGet(LS_API_URL);

    setNote(note, notice, 'warn');
    el.classList.add('open');
    document.documentElement.classList.add('pf-locked');
    setTimeout(function () { (needsUrl ? urlInput : codeInput).focus(); }, 60);

    function setBusy(on) {
      btn.disabled = on;
      btn.textContent = on ? 'Checking…' : 'Unlock';
    }

    async function attempt(e) {
      if (e) e.preventDefault();
      if (btn.disabled) return;

      if (needsUrl) {
        var url = (urlInput.value || '').trim();
        if (!url) { setNote(note, 'Paste the API address first.', 'warn'); urlInput.focus(); return; }
        if (!/^https:\/\/script\.google(usercontent)?\.com\/.+/.test(url)) {
          setNote(note, 'That does not look like an Apps Script web-app URL.', 'warn'); urlInput.focus(); return;
        }
        if (!/\/exec\/?$/.test(url)) {
          setNote(note, 'The URL should end in /exec. A /dev URL only works for the owner.', 'warn'); urlInput.focus(); return;
        }
        setApiUrl(url);
      }

      var code = codeInput.value || '';
      if (!code) { setNote(note, 'Enter the passcode.', 'warn'); codeInput.focus(); return; }

      setBusy(true);
      setPasscode(code);
      try {
        await rawCall('ping', []);
        hideLock();
        setBusy(false);
        onUnlocked();
      } catch (err) {
        setBusy(false);
        clearPasscode();
        codeInput.value = '';
        if (err.code === 'auth') {
          setNote(note, 'That passcode is not right.', 'warn');
          codeInput.focus();
        } else if (err.code === 'locked') {
          setNote(note, err.message || 'Too many wrong tries. Wait five minutes and try again.', 'warn');
        } else if (err.code === 'config' || err.code === 'server') {
          // A bad address is a setup problem, so let it be corrected here.
          needsUrl = true;
          urlField.hidden = false;
          urlInput.value = getApiUrl();
          setNote(note, err.message || 'Could not reach the API.', 'warn');
        } else {
          setNote(note, err.message || 'Could not reach the sheet. Check the connection and try again.', 'warn');
        }
      }
    }

    form.onsubmit = attempt;
  }

  function setNote(note, text, kind) {
    if (!note) return;
    if (!text) { note.hidden = true; note.textContent = ''; return; }
    note.hidden = false;
    note.className = 'pf-lock-note ' + (kind || '');
    note.textContent = text;
  }

  function hideLock() {
    if (lockEl) lockEl.classList.remove('open');
    document.documentElement.classList.remove('pf-locked');
  }

  /* ---------------------------------------------------------------
     PUBLIC
  --------------------------------------------------------------- */

  /**
   * Call a whitelisted Apps Script function. Resolves with its return value,
   * exactly as google.script.run's success handler used to.
   *
   * An expired or wrong passcode raises the lock screen and the call is retried
   * once behind it, so a save is never silently lost to a re-lock.
   */
  async function call(action, args, _attempt, _requestId) {
    _attempt = _attempt || 0;
    // The SAME id is reused across the retry below, so that if the first
    // attempt did reach the sheet and was applied before the passcode check
    // failed, the retry is recognised as the same request rather than written
    // again.
    _requestId = _requestId || newRequestId();
    await ensureCredentials();
    try {
      return await rawCall(action, args, _requestId);
    } catch (err) {
      if (err.code === 'auth' && _attempt < 1) {
        clearPasscode();
        await promptUnlock('The passcode was not accepted. Enter it again.');
        return call(action, args, _attempt + 1, _requestId);
      }
      if (err.code === 'auth' || err.code === 'locked') {
        // Out of retries, or locked out for five minutes — make sure the user
        // is looking at the lock screen rather than a stale dashboard.
        clearPasscode();
        promptUnlock(err.message || 'Locked. Try again in a few minutes.');
        err.handled = true;
      }
      throw err;
    }
  }

  /** Forget the passcode on this device and show the lock screen again. */
  function lock() {
    clearPasscode();
    promptUnlock('');
  }

  self.PF = self.PF || {};
  self.PF.api = {
    call: call,
    lock: lock,
    hasCredentials: hasCredentials,
    getApiUrl: getApiUrl,
    setApiUrl: setApiUrl,
    /** Exposed for the tests, which drive the lock screen directly. */
    _showLock: showLock,
  };

  /**
   * Drop-in replacement for the old google.script.run wrapper. Same name, same
   * signature, same promise — every call site in index.html still reads
   *   await gsRun('addDonation', data)
   */
  self.gsRun = function gsRun(fnName) {
    var args = Array.prototype.slice.call(arguments, 1);
    return call(fnName, args);
  };
})();
