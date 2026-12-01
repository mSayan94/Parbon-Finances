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

/** Only the files git would actually publish — not node_modules, not the
 *  gitignored Apps Script working copy. */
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
  const allowFile = /^(package-lock\.json|legacy\/index\.legacy\.html|index\.html|js\/vendor\/.*)$/;
  for (const f of files) {
    if (allowFile.test(f)) continue; // base64 logo / npm integrity hashes
    const text = readFileSync(`${ROOT}/${f}`, 'utf8').replace(/sb_publishable_[A-Za-z0-9_-]+/g, '');
    const hits = (text.match(RUN) || []).filter(looksLikeGoogleId);
    assert.deepEqual(hits, [], `${f} contains what looks like a Google file ID: ${hits[0]}`);
  }
});

test('the spreadsheet ID from the legacy backend is nowhere in the repo', () => {
  // Read the ID out of the gitignored working copy, then prove it is absent
  // from everything git would publish.
  let id;
  try {
    const gs = readFileSync(`${ROOT}/apps-script/Code.gs`, 'utf8');
    id = (gs.match(/openById\('([^']+)'\)/) || [])[1];
  } catch {
    return; // no local Apps Script copy to compare against
  }
  assert.ok(id, 'could not read the spreadsheet ID out of apps-script/Code.gs');
  for (const f of files) {
    assert.ok(!readFileSync(`${ROOT}/${f}`, 'utf8').includes(id), `${f} leaks the spreadsheet ID`);
  }
});

test('apps-script/ is ignored by git', () => {
  const out = execFileSync('git', ['check-ignore', '-q', 'apps-script/Code.gs'], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.equal(out, '', 'check-ignore should succeed silently for an ignored path');
});

test('config.js holds no passcode and no secret', () => {
  const cfg = readFileSync(`${ROOT}/config.js`, 'utf8');
  assert.ok(!/passcode\s*[:=]\s*['"][^'"]+['"]/i.test(cfg), 'config.js must never carry a passcode');
  assert.ok(!/(secret|token|api[_-]?key)\s*[:=]\s*['"][^'"]+['"]/i.test(cfg));
});

test('no file the browser is served hard-codes a passcode', () => {
  // tests/ is excluded deliberately: the Playwright rig needs a known passcode
  // to drive the lock screen with, and nothing under tests/ is ever deployed.
  // Everything that IS deployed must be clean.
  for (const f of files.filter((f) => !f.startsWith('tests/'))) {
    const text = readFileSync(`${ROOT}/${f}`, 'utf8');
    const hit = text.match(/\bpasscode\s*[:=]\s*['"][^'"]{3,}['"]/i);
    assert.equal(hit, null, `${f} looks like it hard-codes a passcode: ${hit && hit[0]}`);
  }
});

test('the test rig is not shipped', () => {
  // The check above is only safe because of this: nothing in tests/ is
  // referenced by the app or precached by the service worker.
  const shipped = [read('index.html'), read('sw.js'), read('js/data.js'), read('js/pwa.js')].join('\n');
  assert.ok(!/['"]\.?\/?tests\//.test(shipped), 'something the browser loads points into tests/');
});

test('no service-role or secret key is anywhere the browser is served from', () => {
  for (const f of files.filter((f) => !f.startsWith('tests/') && !f.startsWith('docs/') && !f.startsWith('supabase/') && !f.startsWith('js/vendor/') && f !== 'package-lock.json')) {
    const text = readFileSync(`${ROOT}/${f}`, 'utf8');
    assert.ok(!/service_role|sb_secret_/i.test(text.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '')), `${f} mentions a service-role or secret key`);
  }
  assert.match(read('config.js'), /SUPABASE_KEY:\s*'sb_publishable_/, 'config.js must hold the publishable key only');
});
