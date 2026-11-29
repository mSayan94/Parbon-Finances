/**
 * The passcode gate. It is temporary, but while it is the only thing in front
 * of the accounts it has to actually hold: nothing of the data may be readable
 * until the passcode is in, and a wrong one must not look like a bug.
 */
import { test, expect } from '@playwright/test';
import { mockApi, seedCredentials, expectUnlocked, API_URL, PASSCODE, makeData } from './fixtures.js';

test('with no passcode nothing is fetched and the lock screen covers everything', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('./');

  await expect(page.locator('.pf-lock.open')).toBeVisible();
  await expect(page.locator('.pf-lock-title')).toHaveText('Parbon Fund Tracker');
  await expect(page.locator('html')).toHaveClass(/pf-locked/); // the page behind cannot be scrolled

  // The guarantee that matters: the sheet was never read. The dashboard behind
  // the lock is the zero-filled first paint, not anybody's data.
  await page.waitForTimeout(500);
  expect(api.requestsFor('getAllData')).toHaveLength(0);
  const names = makeData().donations.map((d) => d.donorName);
  for (const name of names) {
    await expect(page.locator('body')).not.toContainText(name);
  }

  // And it really does cover the viewport.
  const box = await page.locator('.pf-lock').boundingBox();
  const size = page.viewportSize();
  expect(box.width).toBeGreaterThanOrEqual(size.width);
  expect(box.height).toBeGreaterThanOrEqual(size.height);
});

test('it asks for the API address when config.js has none, and remembers it', async ({ page }) => {
  await mockApi(page);
  await page.goto('./');

  // config.js ships with API_BASE_URL empty, so the field is shown.
  await expect(page.locator('#pfLockUrlField')).toBeVisible();

  await page.fill('#pfLockUrl', API_URL);
  await page.fill('#pfLockCode', PASSCODE);
  await page.click('#pfLockBtn');

  await expectUnlocked(page);
  expect(await page.evaluate(() => localStorage.getItem('pf-api-url'))).toBe(API_URL);
  await expect(page.locator('.d-hero-amt')).toHaveText('₹12,000');
});

test('it rejects an address that is not an Apps Script /exec URL', async ({ page }) => {
  await mockApi(page);
  await page.goto('./');

  await page.fill('#pfLockUrl', 'https://example.com/api');
  await page.fill('#pfLockCode', PASSCODE);
  await page.click('#pfLockBtn');
  await expect(page.locator('#pfLockNote')).toContainText('does not look like an Apps Script');

  // A /dev URL only ever works for the script's owner, so it is refused too.
  await page.fill('#pfLockUrl', 'https://script.google.com/macros/s/ABC/dev');
  await page.click('#pfLockBtn');
  await expect(page.locator('#pfLockNote')).toContainText('/exec');
});

test('a wrong passcode is reported plainly and nothing is stored', async ({ page }) => {
  await mockApi(page);
  await seedCredentials(page, { passcode: '' });
  await page.goto('./');

  await page.fill('#pfLockCode', 'not-the-passcode');
  await page.click('#pfLockBtn');

  await expect(page.locator('#pfLockNote')).toContainText('not right');
  await expect(page.locator('.pf-lock.open')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('pf-passcode'))).toBeFalsy();

  // And the right one still works straight afterwards.
  await page.fill('#pfLockCode', PASSCODE);
  await page.click('#pfLockBtn');
  await expectUnlocked(page);
  await expect(page.locator('.d-hero-amt')).toHaveText('₹12,000');
});

test('a lockout says how long to wait rather than looking broken', async ({ page }) => {
  const api = await mockApi(page);
  await seedCredentials(page, { passcode: '' });
  await page.goto('./');
  api.setMode('locked');

  await page.fill('#pfLockCode', PASSCODE);
  await page.click('#pfLockBtn');
  await expect(page.locator('#pfLockNote')).toContainText('5 minutes');
});

test('an HTML error page from Apps Script is explained, not shown raw', async ({ page }) => {
  // This is the most common real breakage: wrong deployment settings make the
  // endpoint return Google's own HTML, and JSON.parse chokes on it.
  const api = await mockApi(page);
  await seedCredentials(page, { passcode: '' });
  await page.goto('./');
  api.setMode('html');

  await page.fill('#pfLockCode', PASSCODE);
  await page.click('#pfLockBtn');

  await expect(page.locator('#pfLockNote')).toContainText('not JSON');
  await expect(page.locator('#pfLockNote')).toContainText('/exec');
  // It offers the address field back so the mistake can be corrected here.
  await expect(page.locator('#pfLockUrlField')).toBeVisible();
});

test('"Lock this device" forgets the passcode and locks again', async ({ page }) => {
  await mockApi(page);
  await seedCredentials(page);
  await page.goto('./');
  await expect(page.locator('.d-hero-amt')).toHaveText('₹12,000');

  page.once('dialog', (d) => d.accept());
  await page.locator('.tab[data-tab="budget"]').click();
  await page.click('#lockBtn');

  await expect(page.locator('.pf-lock.open')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('pf-passcode'))).toBeFalsy();
});

test('the passcode is sent in the body, never in a header or the URL', async ({ page }) => {
  // A custom header would force a CORS preflight that Apps Script cannot
  // answer, and a query parameter would end up in logs and history.
  const api = await mockApi(page);
  await seedCredentials(page);
  await page.goto('./');
  await expect(page.locator('.d-hero-amt')).toHaveText('₹12,000');

  const req = api.requestsFor('getAllData')[0];
  expect(req.body.passcode).toBe(PASSCODE);
  expect(req.headers['content-type']).toContain('text/plain');
  const headerBlob = JSON.stringify(req.headers).toLowerCase();
  expect(headerBlob).not.toContain(PASSCODE);
  expect(headerBlob).not.toContain('authorization');
  expect(headerBlob).not.toContain('x-api-key');
});
