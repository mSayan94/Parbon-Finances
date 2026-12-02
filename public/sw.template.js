/* Service worker. scripts/build-sw.mjs copies this to out/sw.js and fills in the build id, so every build is a
 * byte-different sw.js and installed phones notice it. A new version WAITS (no skipWaiting on install): the page
 * shows "A new version is ready" and the user decides when. Money data is never cached here: only the app shell. */
const BUILD = '__BUILD_ID__';
const SHELL_CACHE = 'nidhi-shell-' + BUILD;
const STATIC_CACHE = 'nidhi-static-' + BUILD;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.add(new Request('./', { cache: 'reload' })).catch(() => {})));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const n of await caches.keys()) if ((n.startsWith('nidhi-shell-') && n !== SHELL_CACHE) || (n.startsWith('nidhi-static') && n !== STATIC_CACHE)) await caches.delete(n);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const d = event.data || {};
  if (d.type === 'SKIP_WAITING') self.skipWaiting();
  if (d.type === 'GET_VERSION' && event.ports && event.ports[0]) event.ports[0].postMessage({ version: BUILD });
});

self.addEventListener('push', (event) => {
  const p = event.data ? event.data.json() : {};
  event.waitUntil(self.registration.showNotification(p.title || 'Nidhi', { body: p.body || '', icon: './icons/icon-192.png', badge: './icons/favicon-32.png', data: { url: p.url || './' } }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(new URL(event.notification.data.url, self.registration.scope).href));
});

self.addEventListener('fetch', (event) => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // Supabase and everything cross-origin: network only
  if (url.pathname.includes('/_next/static/') || url.pathname.includes('/icons/')) { event.respondWith(cacheFirst(req)); return; }
  if (req.mode === 'navigate') { event.respondWith(navigate(req)); }
});

async function cacheFirst(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) (await caches.open(STATIC_CACHE)).put(req, res.clone());
  return res;
}

/* Open instantly from the saved copy and refresh it in the background; the first visit goes to the network.
 * A new version still arrives through the "A new version is ready" prompt, because every build changes this file. */
async function navigate(req) {
  const cache = await caches.open(SHELL_CACHE);
  const exact = await cache.match(req);
  const fresh = fetch(new Request(req.url, { cache: 'no-cache' })).then((r) => { if (r.ok) cache.put(req, r.clone()); return r; }).catch(() => null);
  if (exact) return exact;
  // A page never seen before comes from the network; only when offline does the saved start page stand in for it.
  return (await fresh) || (await cache.match('./')) || new Response('Offline', { status: 503, headers: { 'content-type': 'text/plain' } });
}
