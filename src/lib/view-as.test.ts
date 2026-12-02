import { afterEach, describe, expect, it } from 'vitest';
import { blockedInViewAs, setReadOnlyView } from './supabase';

const base = 'https://x.supabase.co';
describe('view as: nothing is written while previewing another user', () => {
  afterEach(() => setReadOnlyView(false));
  it('lets everything through when not previewing', () => {
    expect(blockedInViewAs('POST', `${base}/rest/v1/rpc/approve_expense`)).toBe(false);
    expect(blockedInViewAs('DELETE', `${base}/rest/v1/donors?id=eq.1`)).toBe(false);
  });
  it('allows reads and read-only functions', () => {
    setReadOnlyView(true);
    expect(blockedInViewAs('GET', `${base}/rest/v1/expenses?select=*`)).toBe(false);
    expect(blockedInViewAs('POST', `${base}/rest/v1/rpc/dashboard_totals`)).toBe(false);
    expect(blockedInViewAs('POST', `${base}/rest/v1/rpc/my_permissions`)).toBe(false);
    expect(blockedInViewAs('POST', `${base}/storage/v1/object/sign/proofs/a.png`)).toBe(false);
  });
  it('blocks every write, including functions it does not know', () => {
    setReadOnlyView(true);
    for (const [m, u] of [['POST', 'rest/v1/rpc/approve_expense'], ['POST', 'rest/v1/rpc/record_donation'], ['POST', 'rest/v1/rpc/some_future_function'],
      ['POST', 'rest/v1/donors'], ['PATCH', 'rest/v1/settings?key=eq.a'], ['DELETE', 'rest/v1/vendors?id=eq.1'], ['POST', 'storage/v1/object/proofs/a.png'], ['PUT', 'storage/v1/object/proofs/a.png']] as const)
      expect(blockedInViewAs(m, `${base}/${u}`), `${m} ${u}`).toBe(true);
  });
});
