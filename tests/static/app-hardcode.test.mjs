// Golden rule for the app: no business value is hard-coded in src/. Currency, organisation name, years, categories,
// payment modes, accounts, roles and labels come from the database. UI wording lives in src/lib/i18n.ts only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './helpers.mjs';

function walk(d) { return readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; }); }
const files = walk(join(ROOT, 'src')).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.endsWith('lib/i18n.ts') && !f.endsWith('lib/config.ts'));
const FORBIDDEN = [
  [/₹|\bINR\b|\bUSD\b/, 'a currency symbol or code'],
  [/Durga|Parbon|Sanskritik|Samity|\bPuja\b/, 'an organisation or event name'],
  [/'(Cash|UPI|Cheque|Bank Transfer|Internal Volunteer|External Devotee)'/, 'a payment mode or donor category'],
  [/\b20[2-3]\d\b/, 'a year'],
  [/Asia\/Kolkata|en-IN/, 'a time zone or locale'],
  [/supabase\.from\(['"](donation_payments|expense_payments|ledger_entries|journal_entries|sponsorship_payments)['"]\)\s*\.(insert|update|delete|upsert)/, 'a direct write to a money table'],
];

for (const f of files) {
  test(`${f.slice(ROOT.length + 1)} has no hard-coded business value`, () => {
    const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
    const hits = FORBIDDEN.filter(([re]) => re.test(src)).map(([re, what]) => `${what}: ${src.match(re)[0]}`);
    assert.deepEqual(hits, []);
  });
}
