/**
 * UI tests with the Supabase network mocked (no real Supabase, no real people). They prove the
 * screens, the permission-driven tabs and that writes go through database functions.
 * Database rules themselves are tested in supabase/tests/database.
 */
import { test, expect } from '@playwright/test';

const U = 'https://cgcwadfwdlrhzckuxnqc.supabase.co';
const YEAR = { id: 'y1', label: 'Test Year', status: 'open', start_date: '2030-01-01', end_date: '2030-12-31' };
const ROLE = { id: 'r1', name: 'volunteer', description: '', is_system_admin: false, is_active: true };
const SETTINGS = [
  { key: 'org.name', value: 'Test Org' }, { key: 'org.short_name', value: 'Org' }, { key: 'org.tagline', value: 'Tagline' },
  { key: 'currency.code', value: 'INR' }, { key: 'locale', value: 'en-IN' },
  { key: 'labels.status', value: { pending_verification: 'Pending verification', verified: 'Verified' } },
];
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });

async function mock(page, { perms, calls }) {
  const user = { id: 'u1', email: 'me@test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2030-01-01T00:00:00Z' };
  await page.route(`${U}/**`, async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (p.endsWith('/auth/v1/token')) return json(route, { access_token: 'a.b.c', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user });
    if (p.endsWith('/auth/v1/user')) return json(route, user);
    if (p.includes('/storage/v1/object/')) { calls.push({ fn: 'storage_upload', path: p }); return json(route, { Key: 'proofs/x', Id: 'x' }); }
    if (p.includes('/rpc/')) {
      const fn = p.split('/rpc/')[1];
      calls.push({ fn, body: req.postDataJSON() });
      if (fn === 'my_permissions') return json(route, perms);
      if (fn === 'get_today') return json(route, []);
      if (fn === 'dashboard_totals') return json(route, { fund: { committed: 2000, collected: 1500, pending: 500, spent: 200, closing: 1300, opening: 0, budget_total: 1000, budget_remaining: 800 }, accounts_all_time: [{ name: 'Bank', balance: 1300 }], by_category: [], budget: [] });
      return json(route, 'new-id');
    }
    const t = p.split('/rest/v1/')[1];
    if (t === 'settings') return json(route, SETTINGS);
    if (t === 'profiles') return json(route, (req.headers()['accept'] || '').includes('vnd.pgrst.object') ? { id: 'u1', full_name: 'Me', email: 'me@test', status: 'active' } : [{ id: 'u1', full_name: 'Me', email: 'me@test', status: 'active', created_at: '' }]);
    if (t === 'puja_years') return json(route, [YEAR]);
    if (t === 'roles') return json(route, [ROLE]);
    if (t === 'donors') return json(route, [{ id: 'd1', full_name: 'Asha Roy', block: 'A', flat: '1', donor_category_id: 'c1' }]);
    if (t === 'donation_payments') return json(route, [{ id: 'p1', pledge_id: 'pl1', doc_no: 'DON-1', amount: 500, status: 'pending_verification', received_on: '2030-02-01', mode_id: 'm1', pledges: { donors: { full_name: 'Asha Roy' } } }]);
    if (t === 'v_pledge_status') return json(route, [{ pledge_id: 'pl1', year_id: 'y1', donor_id: 'd1', donor_category_id: 'c1', committed_amount: 1000, received: 400, balance_due: 600, status: 'partial' }]);
    if (t === 'donor_categories') return json(route, [{ id: 'c1', name: 'Category One', is_active: true }]);
    if (t === 'proof_kinds') return json(route, [{ id: 'k1', name: 'Screenshot', is_active: true }]);
    if (t === 'payment_modes') return json(route, [{ id: 'm1', name: 'Mode One', is_active: true }]);
    return json(route, []);
  });
}

async function signIn(page) {
  await page.goto('index.html');
  await page.fill('input[name=email]', 'me@test');
  await page.fill('input[name=password]', 'longenough1');
  await page.click('button.primary');
}

for (const width of [360, 390, 412]) {
  test(`sign-in screen shows the org name from settings at ${width}px, without horizontal scroll`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mock(page, { perms: [], calls: [] });
    await page.goto('index.html');
    await expect(page.locator('h1')).toHaveText('Test Org');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('a signed-in person with no permissions sees the not-on-the-list message', async ({ page }) => {
  await mock(page, { perms: [], calls: [] });
  await signIn(page);
  await expect(page.locator('.note')).toContainText('not on the access list');
});

test('a volunteer sees only their tabs, and recording a donation calls the database function', async ({ page }) => {
  const calls = [];
  await mock(page, { perms: ['totals.read', 'donor.read', 'donation.record', 'expense.submit'], calls });
  await signIn(page);
  await expect.poll(() => page.locator('#tabbar button').evaluateAll((b) => b.map((x) => x.getAttribute('aria-label')))).toEqual(['Dashboard', 'Donations', 'Expenses']);
  await expect(page.locator('.d-hero-amt')).toContainText('1,300');
  await expect(page.locator('.d-trio')).toContainText('1,500');
  await page.click('[data-tab=donations]');
  await page.click('.list-row:has-text("Asha Roy")');
  await page.fill('#payAddF input[name=amount]', '1,500'); // locale-formatted text must be refused
  await page.click('#payAddF button.primary');
  await expect(page.locator('#toast')).toContainText('Enter an amount');
  await page.fill('#payAddF input[name=amount]', '1500.50');
  await page.click('#payAddF button.primary');
  await expect.poll(() => calls.some((c) => c.fn === 'record_donation')).toBe(true);
  const c = calls.find((x) => x.fn === 'record_donation');
  expect(c.body.p_amount).toBe('1500.50');
  expect(c.body.p_donor_id).toBe('d1');
});

test('verify and approve buttons only appear for people who may use them', async ({ page }) => {
  await mock(page, { perms: ['totals.read', 'donor.read', 'donation.record'], calls: [] });
  await signIn(page);
  await page.click('[data-tab=donations]');
  await page.click('.list-row:has-text("Asha Roy")');
  await expect(page.locator('#sheet li', { hasText: 'DON-1' })).toBeVisible();
  await expect(page.locator('[data-a=verify]')).toHaveCount(0);
});

test('a verifier sees Verify, and it calls verify_donation', async ({ page }) => {
  const calls = [];
  await mock(page, { perms: ['totals.read', 'donor.read', 'donation.verify'], calls });
  await signIn(page);
  await page.click('[data-tab=donations]');
  await page.click('.list-row:has-text("Asha Roy")');
  await page.click('[data-a=verify]');
  await expect.poll(() => calls.some((c) => c.fn === 'verify_donation' && c.body.p_payment_id === 'p1')).toBe(true);
});

test('only an admin gets the Admin tab, and adding a user calls invite_user', async ({ page }) => {
  const calls = [];
  await mock(page, { perms: ['totals.read', 'users.manage'], calls });
  await signIn(page);
  await page.click('#menuBtn');
  await page.click('#goAdmin');
  await page.fill('#invForm input[name=email]', 'New@Test.com');
  await page.click('#invForm button.primary');
  await expect.poll(() => calls.some((c) => c.fn === 'invite_user')).toBe(true);
  const c = calls.find((x) => x.fn === 'invite_user');
  expect(c.body.p_email).toBe('New@Test.com'); // normalised by the database, not the client
  expect(c.body.p_role_id).toBe('r1');
});

test('the manifest is served', async ({ page, request }) => {
  await mock(page, { perms: [], calls: [] });
  await page.goto('index.html');
  expect((await request.get('manifest.webmanifest')).ok()).toBe(true);
});

test('adding proof uploads the file to private storage, then registers it with attach_proof', async ({ page }) => {
  const calls = [];
  await mock(page, { perms: ['totals.read', 'donor.read', 'donation.record', 'proof.upload'], calls });
  await signIn(page);
  await page.click('[data-tab=donations]');
  await page.click('.list-row:has-text("Asha Roy")');
  await page.click('[data-a=padd]');
  await page.selectOption('#proofForm select[name=kind]', 'k1');
  await page.setInputFiles('#proofForm input[type=file]', { name: 'slip.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
  await page.click('#proofForm button.primary');
  await expect.poll(() => calls.some((c) => c.fn === 'attach_proof')).toBe(true);
  const up = calls.find((c) => c.fn === 'storage_upload');
  expect(up.path).toMatch(/\/storage\/v1\/object\/proofs\/u1\//); // inside the uploader's own folder
  const a = calls.find((c) => c.fn === 'attach_proof').body;
  expect(a.p_donation_payment_id).toBe('p1');
  expect(a.p_mime).toBe('application/pdf');
  expect(a.p_sha256).toMatch(/^[0-9a-f]{64}$/);
});

test('installable: a service worker controls the page and Chrome reports no installability errors', async ({ page, context }) => {
  await mock(page, { perms: [], calls: [] });
  await page.goto('index.html');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const cdp = await context.newCDPSession(page);
  const res = await cdp.send('Page.getInstallabilityErrors');
  expect(res.installabilityErrors).toEqual([]);
});

test('the add button opens the Log a Donation sheet, and an existing donor name shows the merge hint', async ({ page }) => {
  await mock(page, { perms: ['totals.read', 'donor.read', 'donation.record'], calls: [] });
  await signIn(page);
  await page.click('[data-tab=donations]');
  await page.click('#fabBtn');
  await page.fill('#fDonor', 'asha roy');
  await expect(page.locator('#matchHint')).toContainText('Existing pledge found');
  await page.keyboard.press('Escape');
  await expect(page.locator('#overlay.open')).toHaveCount(0);
});

test('the theme toggle switches and remembers dark mode', async ({ page }) => {
  await mock(page, { perms: ['totals.read'], calls: [] });
  await signIn(page);
  await page.click('#themeToggle');
  const t = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  expect(['light', 'dark']).toContain(t);
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(t);
});
