/**
 * Parbon Fund Tracker — install + update plumbing.
 *
 * The brief here was blunt: "always check for a new version whenever the app is
 * launched". Stale deployments and stale caches have caused real confusion on
 * this project, so this file is deliberately eager:
 *
 *   - registration.update() runs on load, and again every time the app comes
 *     back to the foreground (throttled, so flicking between apps doesn't
 *     hammer GitHub).
 *   - When a new worker finishes installing, a banner appears. It is NEVER
 *     applied silently: the treasurer could be halfway through typing a
 *     donation, and reloading under them would lose it.
 *   - Tapping the banner tells the waiting worker to take over, and the page
 *     reloads exactly once when it does.
 */
(function () {
  'use strict';

  var CFG = self.PF_CONFIG || {};
  var UPDATE_CHECK_THROTTLE_MS = 60000;

  var registration = null;
  var lastCheck = 0;
  var reloading = false;
  /** Whether a worker was already in charge when this page loaded. If not, this
   *  is a first install and the handover must NOT trigger a reload. */
  var hadController = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  var installPrompt = null;

  function el(id) { return document.getElementById(id); }

  /* ---------------------------------------------------------------
     UPDATE BANNER
  --------------------------------------------------------------- */
  function showUpdateBanner() {
    var banner = el('updateBanner');
    if (!banner) return;
    banner.classList.remove('hidden');
  }

  function hideUpdateBanner() {
    var banner = el('updateBanner');
    if (banner) banner.classList.add('hidden');
  }

  function applyUpdate() {
    var btn = el('updateBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Updating…'; }

    var waiting = registration && registration.waiting;
    if (!waiting) {
      // Nothing is actually waiting (the worker may have activated on its own
      // already) — a plain reload gets the new files either way.
      reloadOnce();
      return;
    }
    waiting.postMessage({ type: 'SKIP_WAITING' });

    // If controllerchange never arrives (it can be missed if the worker was
    // replaced between the check and the tap), reload anyway rather than
    // leaving the button stuck on "Updating…".
    setTimeout(reloadOnce, 4000);
  }

  function reloadOnce() {
    if (reloading) return;
    reloading = true;
    location.reload();
  }

  /* ---------------------------------------------------------------
     REGISTRATION
  --------------------------------------------------------------- */
  function watchInstalling(worker) {
    if (!worker) return;
    worker.addEventListener('statechange', function () {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) {
        // A worker was already running, so this one is an UPDATE, not a first
        // install. Offer it.
        showUpdateBanner();
      }
    });
  }

  async function register() {
    if (!('serviceWorker' in navigator)) return;
    // Needs a secure context: https, or localhost while testing.
    if (!self.isSecureContext) {
      console.info('[pwa] not a secure context — service worker skipped');
      return;
    }
    try {
      registration = await navigator.serviceWorker.register('./sw.js', {
        scope: './',
        // Without this the browser may answer its own update check for sw.js
        // out of the HTTP cache — and GitHub Pages sends max-age=600 — so a new
        // version could go unnoticed for ten minutes after every deploy.
        // Changing the sw.js URL to bust the cache instead is actively harmful:
        // the old worker keeps serving the old index.html, which registers the
        // old URL, for ever.
        updateViaCache: 'none',
      });
    } catch (err) {
      console.warn('[pwa] service worker registration failed', err);
      return;
    }

    // A previous visit may already have an update sitting in the wings.
    if (registration.waiting && navigator.serviceWorker.controller) showUpdateBanner();

    registration.addEventListener('updatefound', function () {
      watchInstalling(registration.installing);
    });

    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController) return; // first install — nothing to reload into
      reloadOnce();
    });

    checkForUpdate(true);
  }

  function checkForUpdate(force) {
    if (!registration) return;
    var now = Date.now();
    if (!force && now - lastCheck < UPDATE_CHECK_THROTTLE_MS) return;
    lastCheck = now;
    registration.update().catch(function (err) {
      // Offline, or GitHub hiccuped. Not worth telling the user about.
      console.debug('[pwa] update check failed', err);
    });
  }

  /* ---------------------------------------------------------------
     INSTALL PROMPT
     Chrome fires this when it decides the app is installable. Holding on to
     it lets the app offer its own button instead of relying on the browser
     menu, which few people find.
  --------------------------------------------------------------- */
  function reflectInstallState() {
    var btn = el('installBtn');
    if (!btn) return;
    var standalone =
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
    btn.hidden = !installPrompt || standalone;
  }

  async function promptInstall() {
    if (!installPrompt) return 'unavailable';
    var deferred = installPrompt;
    installPrompt = null;
    reflectInstallState();
    deferred.prompt();
    try {
      var choice = await deferred.userChoice;
      return choice && choice.outcome ? choice.outcome : 'dismissed';
    } catch (e) {
      return 'dismissed';
    }
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installPrompt = e;
    reflectInstallState();
  });

  window.addEventListener('appinstalled', function () {
    installPrompt = null;
    reflectInstallState();
  });

  /**
   * An explicit "check now" for the one case nothing else can cover: the very
   * first load after a deploy is answered by the OLD worker while the new one
   * installs in the background, so the version on screen can lag the repo and
   * nobody would know to look.
   */
  async function manualUpdateCheck() {
    var btn = el('updateCheckBtn');
    var say = function (text) { if (btn) btn.textContent = text; };
    if (!registration) { say('Updates unavailable'); return; }
    say('Checking…');
    try {
      await registration.update();
    } catch (e) {
      say('Could not check — offline?');
      setTimeout(function () { say('Check for updates'); }, 3000);
      return;
    }
    // registration.update() resolves as soon as the fetch is done; a new worker
    // still has to install before it can be offered, so give it a moment
    // before declaring the app up to date.
    setTimeout(function () {
      var banner = el('updateBanner');
      if (banner && !banner.classList.contains('hidden')) { say('Check for updates'); return; }
      say('You have the latest version');
      setTimeout(function () { say('Check for updates'); }, 3000);
    }, 1500);
  }

  /**
   * Ask the browser not to evict this origin's storage under pressure. The
   * passcode, the chosen theme and the API address all live in localStorage;
   * losing them means re-entering the passcode, which is merely annoying — but
   * it is free to ask. The sheet remains the only system of record either way.
   */
  async function requestPersistentStorage() {
    try {
      if (!navigator.storage || !navigator.storage.persist) return;
      if (await navigator.storage.persisted()) return;
      await navigator.storage.persist();
    } catch (e) {
      /* not supported, or refused — nothing depends on it */
    }
  }

  /* ---------------------------------------------------------------
     WIRING
  --------------------------------------------------------------- */
  function init() {
    var btn = el('updateBtn');
    if (btn) btn.addEventListener('click', applyUpdate);
    var dismiss = el('updateDismiss');
    if (dismiss) dismiss.addEventListener('click', hideUpdateBanner);
    var install = el('installBtn');
    if (install) install.addEventListener('click', promptInstall);
    var check = el('updateCheckBtn');
    if (check) check.addEventListener('click', manualUpdateCheck);

    var version = el('appVersion');
    if (version) version.textContent = 'v' + (CFG.APP_VERSION || '?');

    reflectInstallState();
    register();
    requestPersistentStorage();

    // "Whenever the app is launched" includes coming back from the background,
    // which is how a phone app is usually re-opened.
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) checkForUpdate(false);
    });
    window.addEventListener('online', function () { checkForUpdate(false); });
  }

  self.PF = self.PF || {};
  self.PF.pwa = {
    checkForUpdate: checkForUpdate,
    promptInstall: promptInstall,
    applyUpdate: applyUpdate,
    canInstall: function () { return !!installPrompt; },
    checkNow: manualUpdateCheck,
    version: function () { return CFG.APP_VERSION || ''; },
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
