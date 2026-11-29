/**
 * Google sign-in. There is no backend or passcode any more: the page signs in
 * to Google and talks to the Sheets API with that token, so access control is
 * Google's. What has to hold: nothing is read before sign-in, a refused
 * account is explained, and sign-out really forgets.
 */
import { test, expect } from '@playwright/test';
import { mockApi, seedCredentials, expectUnlocked, SHEET_ID, CLIENT_ID, makeData } from './fixtures.js';

test('before sign-in nothing is read and the screen covers everything', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('./');

  await expect(page.locator('.pf-lock.open')).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/pf-locked/);
  await page.waitForTimeout(500);
  expect(api.requests).toHaveLength(0); // not even the spreadsheet's title
  for (const d of makeData().donations) await expect(page.locator('body')).not.toContainText(d.donorName);
  const box = await page.locator('.pf-lock').boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(page.viewportSize().width);
  expect(box.height).toBeGreaterThanOrEqual(page.viewportSize().height);
});

test('first launch asks for the client ID and the sheet, then remembers both', async ({ page }) => {
  await mockApi(page);
  await page.goto('./');
  await expect(page.locator('#pfLockClientField')).toBeVisible();
  await expect(page.locator('#pfLockSheetField')).toBeVisible();

  await page.fill('#pfLockClient', CLIENT_ID);
  await page.fill('#pfLockSheet', `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=0`); // a pasted link is fine
  await page.click('#pfLockBtn');

  await expectUnlocked(page);
  await expect(page.locator('.d-hero-amt')).toHaveText('₹12,000');
  expect(await page.evaluate(() => localStorage.getItem('pf-client-id'))).toBe(CLIENT_ID);
  expect(await page.evaluate(() => localStorage.getItem('pf-sheet-id'))).toBe(SHEET_ID);
  // Asked Google for the spreadsheets scope and nothing broader.
  const gsi = await page.evaluate(() => window.__gsi.calls);
  expect(gsi[0]).toMatchObject({ client_id: CLIENT_ID, scope: 'https://www.googleapis.com/auth/spreadsheets', prompt: 'select_account' });
});

test('a bad client ID or sheet link is rejected before Google is bothered', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('./');
  await page.fill('#pfLockClient', 'not-a-client-id');
  await page.fill('#pfLockSheet', SHEET_ID);
  await page.click('#pfLockBtn');
  await expect(page.locator('#pfLockNote')).toContainText('client ID');

  await page.fill('#pfLockClient', CLIENT_ID);
  await page.fill('#pfLockSheet', 'hello');
  await page.click('#pfLockBtn');
  await expect(page.locator('#pfLockNote')).toContainText('spreadsheet link');
  expect(api.requests).toHaveLength(0);
});

test('a Google account without access is told so, and can try another sheet', async ({ page }) => {
  const api = await mockApi(page);
  api.setMode('forbidden');
  await page.goto('./');
  await page.fill('#pfLockClient', CLIENT_ID);
  await page.fill('#pfLockSheet', SHEET_ID);
  await page.click('#pfLockBtn');

  await expect(page.locator('#pfLockNote')).toContainText('not allowed to open that spreadsheet');
  await expect(page.locator('.pf-lock.open')).toBeVisible();
  await expect(page.locator('#pfLockSheetField')).toBeVisible(); // can be corrected here
  expect(await page.evaluate(() => localStorage.getItem('pf-sheet-id'))).toBeFalsy();
});

test('closing the Google pop-up leaves the sign-in screen, with a message', async ({ page }) => {
  await mockApi(page);
  await page.addInitScript(() => { window.__gsiDeny = true; });
  await page.goto('./');
  await page.fill('#pfLockClient', CLIENT_ID);
  await page.fill('#pfLockSheet', SHEET_ID);
  await page.click('#pfLockBtn');
  await expect(page.locator('#pfLockNote')).toContainText('closed');
  await expect(page.locator('#pfLockBtn')).toBeEnabled();
});

test('a returning user is signed in silently, with no screen', async ({ page }) => {
  await mockApi(page);
  await seedCredentials(page);
  await page.goto('./');
  await expect(page.locator('.d-hero-amt')).toHaveText('₹12,000');
  await expect(page.locator('.pf-lock.open')).toHaveCount(0);
  const gsi = await page.evaluate(() => window.__gsi.calls);
  expect(gsi[0].prompt).toBe(''); // silent, not an account chooser
});

test('every Sheets call carries the access token, never a key in the URL', async ({ page }) => {
  const api = await mockApi(page);
  await seedCredentials(page);
  await page.goto('./');
  await expect(page.locator('.d-hero-amt')).toHaveText('₹12,000');
  expect(api.requests.length).toBeGreaterThan(0);
  for (const r of api.requests) {
    expect(r.headers.authorization).toBe('Bearer test-access-token');
    expect(r.query).not.toMatch(/key=|access_token=/);
  }
});

test('"Sign out" revokes the token and brings the sign-in screen back', async ({ page }) => {
  await mockApi(page);
  await seedCredentials(page);
  await page.goto('./');
  await expect(page.locator('.d-hero-amt')).toHaveText('₹12,000');

  page.once('dialog', (d) => d.accept());
  await page.locator('.tab[data-tab="budget"]').click();
  await page.click('#lockBtn');

  await expect(page.locator('.pf-lock.open')).toBeVisible();
  expect(await page.evaluate(() => window.__gsi.revoked)).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem('pf-signed-in'))).toBeFalsy();
});
