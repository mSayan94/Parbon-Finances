/**
 * The version has to be identical in three files or the update mechanism
 * quietly stops working: a browser only installs a new service worker when
 * sw.js comes back byte-different, so forgetting to bump SW_VERSION means
 * every phone keeps serving the old cached app with no banner and no clue.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, appVersion, swVersion } from './helpers.mjs';

test('config.js and sw.js carry the same version', () => {
  assert.equal(
    swVersion(),
    appVersion(),
    'sw.js SW_VERSION must match config.js APP_VERSION — run ./scripts/release.sh <version>'
  );
});

test('package.json carries the same version', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.version, appVersion(), 'package.json version drifted from config.js');
});

test('the version looks like a release number', () => {
  assert.match(appVersion(), /^\d+\.\d+\.\d+$/);
});

test('the shell cache name is derived from the version', () => {
  const sw = read('sw.js');
  assert.match(sw, /const SHELL_CACHE = 'pf-shell-v' \+ SW_VERSION;/);
});

test('old shell caches are deleted on activate', () => {
  const sw = read('sw.js');
  assert.match(sw, /startsWith\('pf-shell-'\)/);
  assert.match(sw, /caches\.delete/);
});
