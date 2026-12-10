import { expect, test } from '@playwright/test';
import { mock } from './helpers';

const FULL = ['totals.read', 'report.read', 'expense.approve', 'expense.submit', 'donation.record', 'money.read_all', 'donor.read'];
const noOverflow = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('sign-in page fits the screen and has the email and password fields', async ({ page }) => {
  await page.goto('/sign-in/');
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
});
test('a signed-out visit to a screen goes to sign-in', async ({ page }) => { await page.goto('/home/'); await expect(page).toHaveURL(/sign-in/); });

test('signed in: Home shows the dashboard from the database, with no horizontal scroll', async ({ page }, info) => {
  await mock(page, FULL); await page.goto('/home/');
  await expect(page.getByText('Income received')).toBeVisible();
  await expect(page.getByLabel('Actual money $500.00')).toBeVisible(); // currency comes from settings
  await expect(page.getByText('Still to collect and still to pay')).toBeVisible();
  await expect(page.getByRole('link', { name: /Needs attention/ })).toHaveCount(1); // the one way into what is waiting
  expect(await noOverflow(page)).toBe(true);
  await expect(page.locator('nav[aria-label="Main"]:visible')).toHaveCount(1); // pill bar on desktop, bottom bar on phones, never both
  void info;
});

test('navigation shows only what the permissions allow', async ({ page }, info) => {
  await mock(page, ['totals.read', 'donation.record', 'donor.read']); await page.goto('/home/');
  await expect(page.getByText('Income received')).toBeVisible();
  const scope = page.locator('nav[aria-label="Main"]:visible');
  await expect(scope.getByRole('link', { name: 'Money In & Out' })).toBeVisible();
  await expect(scope.getByRole('link', { name: 'Approvals' })).toHaveCount(0); // approvers only
  await expect(page.getByRole('link', { name: /^Approvals/ })).toHaveCount(0); // and no bell either
  void info;
});

test('PWA: manifest is linked and the service worker is served', async ({ page, request }) => {
  await page.goto('/sign-in/');
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  const sw = await request.get('/sw.js'); expect(sw.ok()).toBe(true);
  expect(await sw.text()).not.toContain('__BUILD_ID__');
});
