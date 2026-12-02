// Golden rule: no business value is hard-coded outside seed data, test fixtures and i18n.
// The schema and functions must work for any year, category, mode, account, role or organisation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../../supabase/migrations/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.sql'));

// Things that belong in seed.sql or settings, never in a migration.
const FORBIDDEN = [
  [/₹|\bINR\b/, 'currency symbol/code'],
  [/Durga|Parbon|Sanskritik|Puja Fund/i, 'organisation or event name'],
  [/'(Cash|UPI|Cheque|Bank Transfer|Internal Volunteer|External Devotee|Sponsorship|Advance|Direct Donor Payment)'/, 'a payment mode, stage or donor category name'],
  [/'(Bank|Cash box)'/, 'an account name'],
  [/\b(20[2-3]\d)\b(?!-\d)/, 'a year'],
  [/where\s+(?:r\.)?name\s*=\s*'/i, 'a lookup resolved by its name'],
  [/Asia\/Kolkata/, 'a time zone'],
];

for (const f of files) {
  test(`migration ${f} contains no hard-coded business values`, () => {
    // Ignore SQL comments.
    const src = readFileSync(new URL(f, dir), 'utf8').replace(/--.*$/gm, '');
    const hits = [];
    for (const [re, what] of FORBIDDEN) {
      const m = src.match(re);
      if (m) hits.push(`${what}: ${m[0]}`);
    }
    // The migration timestamp in the file name is fine; the content is what is checked.
    assert.deepEqual(hits, []);
  });
}

test('every public table is covered by the grants migration', () => {
  const all = files.map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
  const tables = [...all.matchAll(/create table public\.(\w+)/g)].map((m) => m[1]);
  // Tables added after the main grants migration carry their own enable-RLS + grant in the same file.
  const grants = files.filter((f) => /rls_and_grants|user_invites|tenancy|orgs_events|funds_sponsorships|double_entry|banking|approval|carry_forward|sponsor_direct|push_notifications|reports/.test(f)).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
  const missing = tables.filter((t) => t !== 'document_sequences' && !new RegExp(`public\\.${t}\\b|'${t}'`).test(grants));
  assert.deepEqual(missing, []);
});
