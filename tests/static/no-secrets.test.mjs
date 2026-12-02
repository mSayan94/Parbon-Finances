/**
 * GitHub Pages on a free account needs a PUBLIC repository, so everything
 * committed here is world-readable. These checks are the backstop against the
 * two things that must never land in it: the spreadsheet's file ID (which is
 * the whole dataset) and the passcode (which is the only gate in front of it).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { ROOT, read } from './helpers.mjs';

/** Only the files git would actually publish: not node_modules and not anything gitignored. */
function trackedTextFiles() {
  const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' });
  return out
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((f) => !/\.(png|jpg|jpeg|ico|gif|webp|woff2?|zip|xlsx|pdf)$/i.test(f));
}

const files = trackedTextFiles();

test('git is tracking something (so the checks below are not vacuous)', () => {
  assert.ok(files.length > 5, `only found ${files.length} publishable text files`);
});

/** A Google file ID is a long run of URL-safe base64 with real entropy in it:
 *  mixed case, letters and digits. A row of dashes in a comment banner, or a
 *  hex checksum, is not one. */
function looksLikeGoogleId(run) {
  const letters = (run.match(/[A-Za-z]/g) || []).length;
  const digits = (run.match(/[0-9]/g) || []).length;
  const mixedCase = /[a-z]/.test(run) && /[A-Z]/.test(run);
  return letters >= 12 && digits >= 3 && mixedCase;
}

test('no Google Sheets file ID appears in anything publishable', () => {
  const RUN = /[A-Za-z0-9_-]{40,}/g;
  const allowFile = /^(package-lock\.json)$/;
  for (const f of files) {
    if (allowFile.test(f)) continue; // base64 logo / npm integrity hashes
    const text = readFileSync(`${ROOT}/${f}`, 'utf8').replace(/sb_publishable_[A-Za-z0-9_-]+/g, '');
    const hits = (text.match(RUN) || []).filter(looksLikeGoogleId);
    assert.deepEqual(hits, [], `${f} contains what looks like a Google file ID: ${hits[0]}`);
  }
});

test('src/lib/config.ts holds only the public URL and publishable key', () => {
  const cfg = read('src/lib/config.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/service[_-]?role/i.test(cfg), 'the service-role key must never be in the app');
  assert.ok(!/(secret|passcode|password|token)\s*[:=]\s*['"][^'"]+['"]/i.test(cfg));
  assert.ok(!/sb_secret_/.test(cfg));
});

test('no service-role or secret key appears anywhere publishable', () => {
  for (const f of files) {
    const text = readFileSync(`${ROOT}/${f}`, 'utf8');
    assert.ok(!/sb_secret_[A-Za-z0-9_-]{10,}/.test(text), `${f} contains a Supabase secret key`);
  }
});
