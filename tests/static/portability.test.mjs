/**
 * The app has to survive being moved from  user.github.io/Parbon-Finances/  to
 * a custom domain root with no code change. That only holds if nothing anywhere
 * is an absolute path or a hard-coded host.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, manifest, swShellPaths } from './helpers.mjs';

const OWN_FILES = ['index.html', 'config.js', 'js/google.js', 'js/backend.js', 'js/pwa.js', 'sw.js', 'manifest.webmanifest'];

test('no file hard-codes a github.io URL', () => {
  // Explaining the move in a comment is fine; fetching from a fixed host is not.
  for (const f of OWN_FILES) {
    const hit = read(f).match(/https?:\/\/[^\s"')]*github\.io/);
    assert.equal(hit, null, `${f} hard-codes ${hit && hit[0]} — it would break on a custom domain`);
  }
});

test('no file hard-codes a repository-rooted absolute path', () => {
  for (const f of OWN_FILES) {
    assert.ok(!/["'(]\/Parbon-Finances/i.test(read(f)), `${f} uses an absolute /Parbon-Finances path`);
  }
});

test('the manifest start_url and scope are relative', () => {
  const m = manifest();
  for (const key of ['start_url', 'scope', 'id']) {
    assert.match(String(m[key]), /^\.\//, `manifest ${key} must be "./"`);
  }
});

test('every precached path is relative', () => {
  for (const p of swShellPaths()) {
    assert.match(p, /^\.\//, `${p} must start with ./`);
  }
});

test('the service worker is registered with a relative scope', () => {
  const pwa = read('js/pwa.js');
  assert.match(pwa, /register\('\.\/sw\.js',/, "must register './sw.js', never '/sw.js'");
  assert.match(pwa, /scope: '\.\/'/, 'scope must be relative');
});

test("the service worker's own update check bypasses the HTTP cache", () => {
  // GitHub Pages sends max-age=600 and offers no way to change it, so without
  // updateViaCache:'none' a new version can go unseen for ten minutes.
  assert.match(read('js/pwa.js'), /updateViaCache: 'none'/);
});

test('runtime navigation fetches bypass the HTTP cache too', () => {
  // Same reason: a plain fetch() inside the worker can be answered from the
  // browser's HTTP cache with HTML from the previous deploy.
  assert.match(read('sw.js'), /new Request\(request\.url, \{ cache: 'no-cache' \}\)/);
});

test('precache fetches bypass the HTTP cache', () => {
  assert.match(read('sw.js'), /new Request\(path, \{ cache: 'reload' \}\)/);
});

test('index.html is never served stale-while-revalidate', () => {
  // SWR on the HTML would serve the previous deploy's page on the first load
  // after every release — permanently one version behind.
  const sw = read('sw.js');
  assert.match(sw, /if \(request\.mode === 'navigate'\) \{\s*event\.respondWith\(navigationStrategy\(request\)\);/);
});

test('config.js is fetched network-first so a changed API URL can reach phones', () => {
  assert.match(read('sw.js'), /const NETWORK_FIRST = \['config\.js'\];/);
});

test('the app has no Apps Script backend any more', () => {
  const shipped = ['index.html', 'js/google.js', 'js/backend.js', 'js/pwa.js', 'config.js'].map(read).join('\n');
  assert.ok(!/script\.google\.com\/macros/.test(shipped), 'something still points at an Apps Script web app');
  assert.ok(!/google\.script\.run/.test(shipped.replace(/\/\*[\s\S]*?\*\/|\/\/.*$|<!--[\s\S]*?-->/gm, '')));
});

test('every Sheets call goes to the Sheets API over the signed-in token', () => {
  const g = read('js/google.js');
  assert.match(g, /sheets\.googleapis\.com\/v4\/spreadsheets/);
  assert.match(g, /Authorization: 'Bearer '/);
  assert.match(g, /spreadsheets'\s*;?/); // the one scope requested
  assert.ok(!/drive/i.test(g.match(/var SCOPE = [^;]+;/)[0]), 'must not ask for Drive access');
});

test('the sheet logic only writes input cells, never the formula columns', () => {
  const b = read('js/backend.js');
  // Donations formulas: I (Balance Due), L (Status), N (direct payments), O (total).
  for (const bad of [/Donations!I\d?['" +]/, /Donations!L['" +]/, /Donations!N['" +]/, /Donations!O['" +]/]) {
    assert.ok(!bad.test(b.replace(/Donations!A2:O/g, '')), `writes to a formula column: ${bad}`);
  }
});

test('the Google Fonts stylesheet is requested with CORS', () => {
  // Without crossorigin the response is opaque: unreadable by the worker, so
  // never cached, so no fonts offline.
  assert.match(read('index.html'), /fonts\.googleapis\.com[^"]*"[^>]*crossorigin="anonymous"/);
});

test('every local asset reference in index.html is relative', () => {
  // Markup only: inside <script> the same pattern matches string concatenation
  // like  '<img src="' + LOGO_URI + '">'  which is not a path at all.
  const markup = read('index.html').replace(/<script[\s\S]*?<\/script>/g, '');
  const refs = [...markup.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 5, `only found ${refs.length} references — did the markup move?`);
  for (const r of refs) {
    if (/^(https?:|data:|mailto:|#)/.test(r)) continue; // external or inline, fine
    assert.match(r, /^\.\//, `"${r}" should be written as ./${r.replace(/^\//, '')}`);
  }
});
