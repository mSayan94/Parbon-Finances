// Every Material Symbol the app draws must be in the self-hosted font subset, or it would show as plain text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './helpers.mjs';

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const listed = new Set([...readFileSync(join(ROOT, 'src/lib/icons.ts'), 'utf8').matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1]));
test('every icon name used in the app is in src/lib/icons.ts (then run: node scripts/fetch-icons.mjs)', () => {
  const used = new Set();
  for (const f of walk(join(ROOT, 'src')).filter((x) => /\.(tsx|ts)$/.test(x))) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/<Icon\s+name="([a-z_0-9]+)"/g)) used.add(m[1]);
    for (const m of src.matchAll(/icon:\s*'([a-z_0-9]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/(?:icon|Icon)=\{?'([a-z_0-9]+)'/g)) used.add(m[1]);
  }
  const lucide = new Set(); // lucide components are capitalised and never matched above
  const missing = [...used].filter((n) => !listed.has(n) && !lucide.has(n));
  assert.deepEqual(missing, []);
});
test('the icon font file is committed and small', () => {
  const size = statSync(join(ROOT, 'src/app/material-symbols.woff2')).size;
  assert.ok(size > 5_000 && size < 150_000, `size ${size}`);
});
