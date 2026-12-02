import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, exists, pngSize } from './helpers.mjs';

const manifest = JSON.parse(read('public/manifest.webmanifest'));

test('manifest is installable: standalone, relative start_url and scope, name', () => {
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.name && manifest.short_name);
  for (const k of ['start_url', 'scope', 'id']) assert.ok(manifest[k].startsWith('./'), `${k} must be relative`);
});
test('manifest has real 192 and 512 icons, including maskable', () => {
  for (const [size, purpose] of [[192, 'any'], [512, 'any'], [192, 'maskable'], [512, 'maskable']]) {
    const i = manifest.icons.find((x) => x.sizes === `${size}x${size}` && x.purpose === purpose);
    assert.ok(i, `missing ${purpose} ${size}`);
    const file = `public/${i.src.replace('./', '')}`;
    assert.ok(exists(file), file);
    assert.deepEqual(pngSize(file), { width: size, height: size });
  }
});
test('service worker never caches Supabase or other origins, and waits for the user to update', () => {
  const sw = read('public/sw.template.js');
  assert.match(sw, /url\.origin !== self\.location\.origin\) return/);
  assert.ok(!/^\s*self\.skipWaiting\(\)/m.test(sw.replace(/if \(d\.type === 'SKIP_WAITING'\) self\.skipWaiting\(\);/, '')), 'no unconditional skipWaiting');
  assert.match(sw, /__BUILD_ID__/);
});
