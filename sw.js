/**
 * Parbon Fund Tracker — service worker.
 *
 * Goals, in priority order:
 *   1. NEVER serve a stale app after a deploy. Stale caches and stale Apps
 *      Script deployments have bitten this project repeatedly, so the HTML is
 *      network-first and the page checks for a new worker on every launch.
 *   2. Work offline well enough to open and show the last loaded figures.
 *   3. Stay out of the way of the API. Writes must never be cached or replayed.
 *
 * SW_VERSION must match PF_CONFIG.APP_VERSION in config.js. Bump both with
 * ./scripts/release.sh <version>; tests/version.test.mjs fails if they drift.
 *
 * Why the version has to live here as a literal: a browser only installs a new
 * worker if sw.js itself comes back BYTE-DIFFERENT. Reading the version from
 * config.js would leave this file unchanged between releases, no new worker
 * would ever install, and the update banner would never appear.
 */
const SW_VERSION = '2.1.0';

const SHELL_CACHE = 'pf-shell-v' + SW_VERSION;
const FONT_CACHE = 'pf-fonts-v1';

/* All relative, so the whole app survives being moved from
   user.github.io/Parbon-Finances/ to a custom domain root untouched. */
const SHELL = [
  './',
  './index.html',
  './config.js',
  './js/vendor/supabase.js',
  './js/i18n.js',
  './js/data.js',
  './js/app.js',
  './js/pwa.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
];

const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

/* config.js carries the API address. Releasing the Apps Script side with
   "New deployment" rather than "Manage deployments > pencil > New version"
   mints a BRAND NEW /exec URL, and every installed phone would then be holding
   a cached config.js pointing at the dead one — with no way to fix it from the
   phone. So config.js is precached for offline use but always ASKED FOR over
   the network first: a corrected address reaches every device on next launch.
   (Deploying properly keeps the URL stable; this is the safety net for when
   somebody clicks the wrong button at 1am during Puja.) */
const NETWORK_FIRST = ['config.js'];

const NAV_TIMEOUT_MS = 3000;

/* ---------------------------------------------------------------
   INSTALL — fill the shell cache, then WAIT.
   No skipWaiting() here on purpose: a new version must not replace the
   running one mid-edit. The page shows "Update available" and the user
   decides when; see js/pwa.js.
--------------------------------------------------------------- */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      // Individually, so one missing file cannot fail the whole install the
      // way cache.addAll() would.
      Promise.all(
        SHELL.map((path) =>
          cache.add(new Request(path, { cache: 'reload' })).catch((err) => {
            console.warn('[sw] could not precache', path, err);
          })
        )
      )
    )
  );
});

/* ---------------------------------------------------------------
   ACTIVATE — drop every older shell cache, then take over the page.
--------------------------------------------------------------- */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((n) => n.startsWith('pf-shell-') && n !== SHELL_CACHE)
          .map((n) => caches.delete(n))
      );
      await self.clients.claim();
    })()
  );
});

/* ---------------------------------------------------------------
   MESSAGES — the page asks the waiting worker to step in.
--------------------------------------------------------------- */
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: SW_VERSION });
  }
});

/* ---------------------------------------------------------------
   FETCH
--------------------------------------------------------------- */
function isShellRequest(url) {
  const base = new URL('./', self.location.href).pathname;
  if (!url.pathname.startsWith(base)) return false;
  const rest = url.pathname.slice(base.length);
  return (
    rest === '' ||
    rest === 'index.html' ||
    rest === 'config.js' ||
    rest === 'manifest.webmanifest' ||
    rest.startsWith('js/') ||
    rest.startsWith('icons/')
  );
}

/** Answer from the cache at once, refresh it in the background for next time. */
async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      // Never cache an error page; a cached 404 outlives the mistake that
      // caused it.
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  if (cached) return cached;
  const fresh = await network;
  if (fresh) return fresh;
  throw new Error('offline and not cached: ' + request.url);
}

/**
 * Navigation: the network gets NAV_TIMEOUT_MS to win. If it does, the shell
 * cache is refreshed from it. If it doesn't, the cached shell is shown
 * immediately — but the network request is left running so its response still
 * lands in the cache for the next launch.
 */
/** Network-first, falling back to the cached copy. Used for the files where
 *  being out of date is worse than being slow. */
async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    // no-cache, not no-store: a conditional request still gets a cheap 304 off
    // the ETag, it just refuses to be answered from the HTTP cache outright.
    const response = await fetch(new Request(request.url, { cache: 'no-cache' }));
    if (response && response.ok) {
      cache.put(request, response.clone());
      return response;
    }
  } catch (e) {
    /* offline — fall through */
  }
  const cached = await cache.match(request);
  if (cached) return cached;
  throw new Error('offline and not cached: ' + request.url);
}

async function navigationStrategy(request) {
  const cache = await caches.open(SHELL_CACHE);

  // GitHub Pages serves HTML with max-age=600 and offers no way to change that
  // (no _headers file, no cache config). Without cache:'no-cache' here, a
  // deploy can appear to have worked while phones quietly serve HTML up to ten
  // minutes old — which is exactly how a "stale deployment" happens.
  const network = fetch(new Request(request.url, { cache: 'no-cache' }))
    .then((response) => {
      if (response && response.ok) cache.put('./', response.clone());
      return response;
    })
    .catch(() => null);

  const timer = new Promise((resolve) => setTimeout(() => resolve('timeout'), NAV_TIMEOUT_MS));
  const winner = await Promise.race([network, timer]);

  // Only hand over a response that is actually the app. GitHub Pages can serve
  // a 404 for a few seconds in the middle of a deploy, and showing that instead
  // of the perfectly good cached copy would be the worst possible moment for it.
  if (winner && winner !== 'timeout' && winner.ok) return winner;

  const cached = (await cache.match(request)) || (await cache.match('./')) || (await cache.match('./index.html'));
  if (cached) return cached;

  const late = await network;
  if (late) return late;

  return new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>Parbon Fund Tracker</title>' +
      '<body style="font:16px/1.5 -apple-system,system-ui,sans-serif;padding:32px;max-width:32em;margin:auto">' +
      '<h1 style="font-size:20px">No connection</h1>' +
      '<p>Parbon Fund Tracker could not be loaded and there is no saved copy on this device yet. ' +
      'Reconnect and open it once, and it will work offline after that.</p>' +
      '<p><button onclick="location.reload()" style="font:inherit;padding:10px 20px">Try again</button></p>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

self.addEventListener('fetch', (event) => {
  const request = event.request;

  // Writes and API calls (all POST) go straight to the network, always.
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(navigationStrategy(request));
    return;
  }

  if (url.origin === self.location.origin) {
    const base = new URL('./', self.location.href).pathname;
    const rest = url.pathname.startsWith(base) ? url.pathname.slice(base.length) : '';
    if (NETWORK_FIRST.indexOf(rest) !== -1) {
      event.respondWith(networkFirst(request, SHELL_CACHE));
    } else if (isShellRequest(url)) {
      event.respondWith(staleWhileRevalidate(request, SHELL_CACHE));
    }
    return;
  }

  // Google Fonts: cached so the app still looks right offline, and so the
  // dashboard snapshot can still embed the fonts it needs.
  //
  // Both font hosts send access-control-allow-origin:*, and index.html asks for
  // the stylesheet with crossorigin="anonymous", so these come back as real
  // CORS responses. That matters: a no-cors request would yield an OPAQUE
  // response, whose .ok is false (so staleWhileRevalidate would never store it,
  // and the font cache would silently do nothing) and which counts several
  // megabytes against the storage quota regardless of its real size.
  if (FONT_HOSTS.indexOf(url.host) !== -1) {
    event.respondWith(staleWhileRevalidate(request, FONT_CACHE));
  }
});
