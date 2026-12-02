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
  await expect(page.getByText('$500.00').first()).toBeVisible(); // currency comes from settings
  await expect(page.getByText('2 expenses waiting for your approval')).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
  const rail = page.locator('aside[aria-label="Main"]'); const bar = page.locator('nav[aria-label="Main"]');
  if (info.project.name === 'desktop') { await expect(rail).toBeVisible(); await expect(bar).toBeHidden(); } else { await expect(bar).toBeVisible(); await expect(rail).toBeHidden(); }
});

test('navigation shows only what the permissions allow', async ({ page }, info) => {
  await mock(page, ['totals.read', 'donation.record', 'donor.read']); await page.goto('/home/');
  await expect(page.getByText('Income received')).toBeVisible();
  const scope = info.project.name === 'desktop' ? page.locator('aside[aria-label="Main"]') : page.locator('nav[aria-label="Main"]');
  await expect(scope.getByRole('link', { name: 'Receipts' })).toBeVisible();
  await expect(scope.getByRole('link', { name: 'Approvals' })).toHaveCount(0);
  await expect(scope.getByRole('link', { name: 'Admin' })).toHaveCount(0);
});

test('PWA: manifest is linked and the service worker is served', async ({ page, request }) => {
  await page.goto('/sign-in/');
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  const sw = await request.get('/sw.js'); expect(sw.ok()).toBe(true);
  expect(await sw.text()).not.toContain('__BUILD_ID__');
});
