// Every tappable thing is a rounded rectangle like the cards, not a circle or a pill. `rounded-full` is for dots, avatars, bars and rings only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './helpers.mjs';

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
test('no element that can be tapped is drawn round with rounded-full', () => {
  const bad = [];
  for (const f of walk(join(ROOT, 'src')).filter((x) => x.endsWith('.tsx'))) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/<(button|Link|a)\b[^>]*?>/g)) if (/rounded-full/.test(m[0])) bad.push(`${f.slice(ROOT.length + 1)}: ${m[0].slice(0, 90)}`);
  }
  assert.deepEqual(bad, []);
});
