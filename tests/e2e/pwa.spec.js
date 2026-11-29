/**
 * Installability, the service worker, and the update flow.
 *
 * The app is served under /Parbon-Finances/ here (see tests/server.mjs) because
 * that is how GitHub Pages serves a project site. Served from the root instead,
 * every one of these tests would pass even with a broken scope or an absolute
 * path, and the breakage would only appear in production.
 */
import { test, expect, chromium } from '@playwright/test';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mockApi, seedCredentials, resetWorkers } from './fixtures.js';

const PREFIX = '/Parbon-Finances/';
const BASE = `http://127.0.0.1:8123${PREFIX}`;
const CONTROL = 'http://127.0.0.1:8123/__test__/override';

test.describe.configure({ mode: 'serial' });

test.afterEach(async ({ page }) => {
  await page.request.fetch(CONTROL, { method: 'GET' }).catch(() => {});
  await resetWorkers(page).catch(() => {});
});

test('the manifest is served with the right content type and parses', async ({ page }) => {
  const res = await page.request.get('./manifest.webmanifest');
  expect(res.ok()).toBeTruthy();
  // Chrome ignores a manifest served as text/plain.
  expect(res.headers()['content-type']).toContain('application/manifest+json');
  const m = await res.json();
  expect(m.start_url).toBe('./');
  expect(m.scope).toBe('./');
});

/**
 * Whether Chrome will actually offer to install the app.
 *
 * This test needs a browser set up very specifically, and getting it wrong
 * produces a test that passes no matter what — which is worse than no test. Two
 * traps, both found by deliberately breaking the manifest and watching this
 * still pass:
 *
 *  1. The default browser here is Playwright's `chromium_headless_shell`, a
 *     stripped build that does not run the install pipeline at all. It answers
 *     `Page.getInstallabilityErrors` with `[]` for ANY manifest, including no
 *     manifest. Hence `channel: 'chromium'`, the full browser.
 *
 *  2. An ordinary Playwright context is incognito, and Chrome stops the
 *     installability check at `in-incognito` without ever looking at the
 *     manifest. Filtering that error out of the results — which is the usual
 *     advice — leaves `[]` and the same false pass. Hence a persistent profile.
 *
 * Verified against this manifest: with a maskable-only icon set it reports
 * `manifest-missing-suitable-icon`, and with no name it reports
 * `manifest-missing-name-or-short-name`. So an empty list here means something.
 */
test('Chrome considers the app installable', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'pf-profile-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, { headless: true, channel: 'chromium' });
  } catch (err) {
    rmSync(profile, { recursive: true, force: true });
    test.skip(true, `full Chromium not available (run: playwright install chromium) — ${err.message}`);
    return;
  }

  try {
    const page = context.pages()[0] || (await context.newPage());
    // No API or font mocking needed: installability depends only on the
    // document and its manifest, and an unreachable font host must not be able
    // to turn this red.
    await page.route('https://fonts.googleapis.com/**', (r) =>
      r.fulfill({ status: 200, body: '', headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/css' } })
    );
    await page.route('https://fonts.gstatic.com/**', (r) =>
      r.fulfill({ status: 200, body: '', headers: { 'Access-Control-Allow-Origin': '*' } })
    );
    await page.goto(BASE);
    await expect(page.locator('#phone')).toBeVisible();

    const cdp = await context.newCDPSession(page);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    expect(
      installabilityErrors,
      `Chrome refuses to install this: ${JSON.stringify(installabilityErrors)}`
    ).toEqual([]);

    // And the manifest Chrome actually parsed is the one that shipped.
    const { errors, url } = await cdp.send('Page.getAppManifest');
    expect(errors.filter((e) => e.critical)).toEqual([]);
    expect(url).toContain('manifest.webmanifest');
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
});

test('the service worker registers with the whole app in scope', async ({ page }) => {
  await mockApi(page);
  await seedCredentials(page);
  await page.goto('./');

  const scope = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return reg.scope;
  });
  // Not /Parbon-Finances/js/ — a worker under js/ would control nothing.
  expect(new URL(scope).pathname).toBe(PREFIX);
});

test('a first visit shows no update banner and does not reload itself', async ({ page }) => {
  // The classic own-goal: clients.claim() plus an unguarded controllerchange
  // reload makes every first-time visitor's page reload in a loop.
  await mockApi(page);
  await seedCredentials(page);

  let navigations = 0;
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) navigations++; });

  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);

  await expect(page.locator('#updateBanner')).toHaveClass(/hidden/);
  expect(navigations, 'the page reloaded itself on a first install').toBe(1);
});

test('the app shell is cached and opens with no network', async ({ page, context }) => {
  await mockApi(page);
  await seedCredentials(page);
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Give the worker a moment to finish precaching.
  await expect.poll(async () =>
    page.evaluate(async () => {
      const names = await caches.keys();
      if (!names.length) return 0;
      const cache = await caches.open(names.find((n) => n.startsWith('pf-shell-')));
      return (await cache.keys()).length;
    })
  , { timeout: 10000 }).toBeGreaterThan(5);

  await context.setOffline(true);
  await page.reload();
  // The shell comes back from the cache. The figures cannot (the API is a POST
  // and is never cached), so the lock/empty state is what should appear —
  // the point is that the app opens at all.
  await expect(page.locator('#phone')).toBeVisible();
  await expect(page.locator('.bottom-bar')).toBeVisible();
  await context.setOffline(false);
});

test('API writes are never served from the cache', async ({ page }) => {
  await mockApi(page);
  await seedCredentials(page);
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(800);

  const cachedApiEntries = await page.evaluate(async () => {
    const names = await caches.keys();
    const urls = [];
    for (const n of names) {
      const cache = await caches.open(n);
      for (const req of await cache.keys()) urls.push(req.url);
    }
    return urls.filter((u) => u.includes('script.google.com'));
  });
  expect(cachedApiEntries).toEqual([]);
});

test('a new deployment raises a banner, and tapping it loads the new version', async ({ page }) => {
  await mockApi(page);
  await seedCredentials(page);
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(500);
  await expect(page.locator('#updateBanner')).toHaveClass(/hidden/);

  // Pretend v2.0.1 has been pushed: the only thing that makes a browser install
  // a new worker is sw.js coming back byte-different.
  const bumped = readFileSync('sw.js', 'utf8').replace(
    /^const SW_VERSION = '[^']+';/m,
    "const SW_VERSION = '9.9.9';"
  );
  expect(bumped).toContain("'9.9.9'");
  await page.request.post(CONTROL, { data: { path: 'sw.js', content: bumped } });

  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg.update();
  });

  await expect(page.locator('#updateBanner')).not.toHaveClass(/hidden/, { timeout: 15000 });
  await expect(page.locator('#updateBanner')).toContainText('Update available');

  await page.click('#updateBtn');
  await page.waitForLoadState('load');

  await expect.poll(async () =>
    page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg || !reg.active) return null;
      return new Promise((resolve) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => resolve(e.data.version);
        reg.active.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
      });
    })
  , { timeout: 15000 }).toBe('9.9.9');
});

test('a 404 mid-deploy still opens the app from the cache', async ({ page }) => {
  // GitHub Pages can serve a 404 for a few seconds while a deploy lands. The
  // worker must prefer its cached copy over handing that 404 to the user.
  await mockApi(page);
  await seedCredentials(page);
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const name = (await caches.keys()).find((n) => n.startsWith('pf-shell-'));
          if (!name) return 0;
          return (await caches.open(name)).keys().then((k) => k.length);
        }),
      { timeout: 10000 }
    )
    .toBeGreaterThan(5);

  await page.request.post(CONTROL, { data: { path: 'index.html', content: 'Not Found', status: 404 } });

  await page.reload();
  // The real app, not the 404 body.
  await expect(page.locator('#phone')).toBeVisible();
  await expect(page.locator('.bottom-bar')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Not Found');
});

test('the banner can be dismissed without updating', async ({ page }) => {
  await mockApi(page);
  await seedCredentials(page);
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);

  const bumped = readFileSync('sw.js', 'utf8').replace(/^const SW_VERSION = '[^']+';/m, "const SW_VERSION = '9.9.8';");
  await page.request.post(CONTROL, { data: { path: 'sw.js', content: bumped } });
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());

  await expect(page.locator('#updateBanner')).not.toHaveClass(/hidden/, { timeout: 15000 });
  await page.click('#updateDismiss');
  await expect(page.locator('#updateBanner')).toHaveClass(/hidden/);
  // Still on the old version — a half-finished donation entry was not thrown away.
  await expect(page.locator('#appVersion')).not.toHaveText('v9.9.8');
});

test('the version on screen is the version that shipped', async ({ page }) => {
  await mockApi(page);
  await seedCredentials(page);
  await page.goto('./');
  await page.locator('.tab[data-tab="budget"]').click();

  const configured = readFileSync('config.js', 'utf8').match(/APP_VERSION:\s*'([^']+)'/)[1];
  await expect(page.locator('#appVersion')).toHaveText(`v${configured}`);
});

test('"Check for updates" reports back rather than doing nothing', async ({ page }) => {
  await mockApi(page);
  await seedCredentials(page);
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.locator('.tab[data-tab="budget"]').click();

  await page.click('#updateCheckBtn');
  await expect(page.locator('#updateCheckBtn')).toHaveText('You have the latest version', { timeout: 10000 });
});
