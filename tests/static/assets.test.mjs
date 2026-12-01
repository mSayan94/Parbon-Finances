/**
 * Structural checks on the files the browser is asked to fetch. Every failure
 * here is something that looks fine locally and 404s (or silently refuses to
 * install) once it is on GitHub Pages.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, exists, pngSize, manifest, swShellPaths } from './helpers.mjs';

const rel = (p) => p.replace(/^\.\//, '');

test('the manifest has everything Chrome needs to call the app installable', () => {
  const m = manifest();
  assert.ok(m.name && m.name.length > 0, 'name');
  assert.ok(m.short_name && m.short_name.length <= 12, 'short_name should be short enough for a home screen');
  assert.equal(m.start_url, './', 'start_url must be relative so a domain move does not break it');
  assert.equal(m.scope, './', 'scope must be relative too');
  assert.equal(m.display, 'standalone');
  assert.match(m.background_color, /^#[0-9A-Fa-f]{6}$/);
  assert.match(m.theme_color, /^#[0-9A-Fa-f]{6}$/);
  assert.ok(Array.isArray(m.icons) && m.icons.length >= 2);
});

test('the manifest offers both a 192 and a 512 "any" icon, and maskable versions', () => {
  const m = manifest();
  const bySize = (size, purpose) =>
    m.icons.find((i) => i.sizes === `${size}x${size}` && (i.purpose || 'any').split(/\s+/).includes(purpose));

  for (const size of [192, 512]) {
    assert.ok(bySize(size, 'any'), `missing a ${size}x${size} purpose="any" icon`);
    assert.ok(bySize(size, 'maskable'), `missing a ${size}x${size} purpose="maskable" icon`);
  }
});

test('every icon the manifest names exists, is a PNG, and is the size it claims', () => {
  for (const icon of manifest().icons) {
    const path = rel(icon.src);
    assert.ok(exists(path), `${icon.src} is listed in the manifest but not on disk`);
    assert.match(icon.src, /^\.\//, `${icon.src} must be a relative path`);
    assert.equal(icon.type, 'image/png');
    const [w, h] = icon.sizes.split('x').map(Number);
    const real = pngSize(path);
    assert.deepEqual(real, { width: w, height: h }, `${icon.src} is really ${real.width}x${real.height}`);
  }
});

test('the iOS home-screen icon exists at 180x180', () => {
  assert.ok(exists('icons/apple-touch-icon.png'));
  assert.deepEqual(pngSize('icons/apple-touch-icon.png'), { width: 180, height: 180 });
});

test('every file the service worker precaches actually exists', () => {
  for (const path of swShellPaths()) {
    if (path === './') continue; // the directory index, served as index.html
    assert.ok(exists(rel(path)), `sw.js precaches ${path}, which is not on disk — install would skip it`);
  }
});

test('the service worker precaches the files index.html actually loads', () => {
  const shell = swShellPaths();
  for (const required of ['./', './index.html', './config.js', './js/vendor/supabase.js', './js/i18n.js', './js/data.js', './js/pwa.js', './js/app.js', './manifest.webmanifest']) {
    assert.ok(shell.includes(required), `sw.js should precache ${required}`);
  }
});

test('index.html loads config, client, i18n, data, pwa and app, in that order', () => {
  const html = read('index.html');
  const order = ['./config.js', './js/vendor/supabase.js', './js/i18n.js', './js/data.js', './js/pwa.js', './js/app.js'].map((src) => html.indexOf(`<script src="${src}"></script>`));
  assert.ok(order.every((i) => i !== -1), 'all scripts must be referenced');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'scripts must load in dependency order');
});

test('index.html points at the real manifest and icon files', () => {
  const html = read('index.html');
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest">/);
  assert.match(html, /rel="apple-touch-icon" href="\.\/icons\/apple-touch-icon\.png"/);
  assert.ok(!html.includes('id="manifest-link"'), 'the in-page manifest blob trick should be gone');
  assert.ok(!html.includes('setupManifest'), 'the in-page manifest builder should be gone');
});

test('nothing is still calling google.script.run', () => {
  const html = read('index.html');
  const code = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  assert.ok(!/google\.script\.run/.test(code), 'a live google.script.run call survived the migration');
});

test('the service worker never touches a write', () => {
  const sw = read('sw.js');
  assert.match(sw, /if \(request\.method !== 'GET'\) return;/, 'POSTs must pass straight through to the network');
});

test('.nojekyll is present so GitHub Pages serves every path verbatim', () => {
  assert.ok(exists('.nojekyll'));
});

test('the UI talks only to data.js: no Supabase client calls anywhere else', () => {
  assert.ok(/createClient\(/.test(read('js/data.js')), 'data.js must create the client');
  for (const f of ['js/app.js', 'js/pwa.js', 'js/i18n.js', 'index.html']) {
    const code = read(f);
    assert.ok(!/createClient\(|\.rpc\(|\.from\(/.test(code), `${f} must go through PF.data, not call Supabase directly`);
  }
});

test('the client never writes a money table directly', () => {
  const d = read('js/data.js');
  for (const t of ['donation_payments', 'expenses', 'expense_payments', 'ledger_entries', 'pledges', 'attachments', 'audit_log']) {
    assert.ok(!new RegExp(`from\\('${t}'\\)\\.(insert|update|delete|upsert)`).test(d), `data.js writes ${t} directly`);
    assert.ok(!new RegExp(`table\\('${t}',[^)]*\\.(insert|update|delete|upsert)\\(`).test(d), `data.js writes ${t} directly`);
  }
});
