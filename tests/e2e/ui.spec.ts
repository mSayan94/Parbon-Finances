import { expect, test } from '@playwright/test';
import { mock } from './helpers';

const FULL = ['totals.read', 'report.read', 'expense.approve', 'expense.submit', 'donation.record', 'money.read_all', 'donor.read', 'sponsorship.record'];

test('phones: the + button sits inside the bar, centred, in line with the tabs', async ({ page }, info) => {
  test.skip(info.project.name === 'desktop', 'the bottom bar is for phones');
  await mock(page, FULL); await page.goto('/home/'); await expect(page.getByText('Income received')).toBeVisible();
  const bar = (await page.locator('nav[aria-label="Main"]').boundingBox())!; const plus = (await page.getByRole('button', { name: 'Add' }).boundingBox())!;
  expect(plus.y).toBeGreaterThanOrEqual(bar.y); expect(plus.y + plus.height).toBeLessThanOrEqual(bar.y + bar.height); // never sticks out above or below the bar
  expect(Math.abs(plus.x + plus.width / 2 - (bar.x + bar.width / 2))).toBeLessThan(3); // exactly in the middle
  const home = (await page.locator('nav[aria-label="Main"]').getByRole('link', { name: 'Home' }).boundingBox())!;
  expect(Math.abs(plus.y + plus.height / 2 - (home.y + home.height / 2))).toBeLessThan(3); // same row as the tabs
});

test('phones: the bar has four tabs and Approvals lives under More with a count', async ({ page }, info) => {
  test.skip(info.project.name === 'desktop', 'the bottom bar is for phones');
  await mock(page, FULL); await page.goto('/home/'); const bar = page.locator('nav[aria-label="Main"]');
  await expect(bar.getByRole('link')).toHaveCount(3); await expect(bar.getByRole('button', { name: /More/ })).toBeVisible();
  await expect(bar.getByRole('button', { name: /More/ })).toContainText('2'); // the two waiting approvals
  await bar.getByRole('button', { name: /More/ }).click(); await expect(page.getByRole('dialog').getByRole('link', { name: /Approvals/ })).toBeVisible();
});

test('compact: what needs attention, the six key figures and the budget bar fit on the first screen of a phone', async ({ page }, info) => {
  test.skip(info.project.name === 'desktop', 'checks the phone layout');
  await mock(page, FULL); await page.goto('/home/'); await expect(page.getByRole('progressbar', { name: 'Budget used' })).toBeVisible();
  const vh = page.viewportSize()!.height;
  for (const name of ['Income received', 'Spent', 'Net', 'Cash & bank', 'Still to collect', 'Bills to pay']) {
    const box = (await page.getByLabel('Key figures').getByText(name, { exact: true }).boundingBox())!;
    expect(box.y, name).toBeLessThan(vh - 70); // above the bottom bar, no scrolling
  }
  expect((await page.getByRole('progressbar', { name: 'Budget used' }).boundingBox())!.y).toBeLessThan(vh - 60);
});

test('home: needs-attention list, alerts and folding sections', async ({ page }) => {
  await mock(page, FULL); await page.goto('/home/');
  await expect(page.getByText('2 expenses waiting for your approval')).toBeVisible();
  await expect(page.getByText('2 bills still to pay')).toBeVisible();
  const fold = page.getByRole('button', { name: /^Received and paid/ }); await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await fold.click(); await expect(fold).toHaveAttribute('aria-expanded', 'false');
});

test('theme: one tap switches light and dark, and the choice is remembered', async ({ page }) => {
  await mock(page, FULL); await page.emulateMedia({ colorScheme: 'light' }); await page.goto('/home/'); await expect(page.getByText('Income received')).toBeVisible();
  const html = page.locator('html'); const toggle = page.getByRole('button', { name: /^Theme:/ }).first();
  await expect(html).not.toHaveAttribute('data-theme', /.+/); // automatic: follows the phone
  await toggle.click(); await expect(html).toHaveAttribute('data-theme', 'light');
  await toggle.click(); await expect(html).toHaveAttribute('data-theme', 'dark');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor); expect(bg).toBe('rgb(11, 13, 20)'); // really dark
  await page.reload(); await expect(html).toHaveAttribute('data-theme', 'dark'); // remembered, with no flash of the wrong colours
  await toggle.click(); await expect(html).not.toHaveAttribute('data-theme', /.+/); // back to automatic
});

test('theme: Account has Light, Dark and Automatic choices', async ({ page }) => {
  await mock(page, FULL); await page.goto('/account/'); await page.getByRole('radio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark'); await expect(page.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
});

test('share: where the phone cannot share files, the dashboard is saved as a PNG picture', async ({ page }) => {
  await mock(page, FULL); await page.addInitScript(() => { Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }); });
  await page.goto('/home/'); await expect(page.getByText('Income received')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByRole('button', { name: 'Share' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/\.png$/); expect(dl.suggestedFilename()).toContain('Test-Org');
});

test('share: on a phone that can share files, the picture goes to the share sheet', async ({ page }) => {
  await mock(page, FULL);
  await page.addInitScript(() => {
    (window as unknown as { __shared: unknown[] }).__shared = [];
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', { value: async (d: ShareData) => { (window as unknown as { __shared: unknown[] }).__shared.push({ n: d.files?.length, type: d.files?.[0]?.type, size: d.files?.[0]?.size, title: d.title }); }, configurable: true });
  });
  await page.goto('/home/'); await expect(page.getByText('Income received')).toBeVisible(); await page.getByRole('button', { name: 'Share' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length), { timeout: 30000 }).toBe(1);
  const got = (await page.evaluate(() => (window as unknown as { __shared: { n: number; type: string; size: number; title: string }[] }).__shared[0]))!;
  expect(got.n).toBe(1); expect(got.type).toBe('image/png'); expect(got.size).toBeGreaterThan(5000); expect(got.title).toContain('Test Org');
});

test('share: the Share button and the quick-action chips are left out of the picture', async ({ page }) => {
  await mock(page, FULL); await page.goto('/home/'); await expect(page.getByText('Income received')).toBeVisible();
  await expect(page.locator('[data-no-capture]')).toHaveCount(2); // Share button + quick-action chips
});

test('view as: an admin previews another user read-only, and can exit', async ({ page }, info) => {
  await mock(page, [...FULL, 'users.manage']); await page.goto('/account/');
  await page.getByRole('button', { name: 'View as Other Person' }).click();
  const banner = page.getByRole('status'); await expect(banner).toContainText('Viewing as Other Person (Role Two) · read only');
  await page.goto('/home/'); await expect(page.getByRole('status')).toBeVisible(); // survives moving around and reloading
  const scope = info.project.name === 'desktop' ? page.locator('aside[aria-label="Main"]') : page.locator('nav[aria-label="Main"]');
  await expect(scope.getByRole('link', { name: 'Expenses' })).toHaveCount(0); // that user cannot see expenses
  await expect(scope.getByRole('link', { name: 'Receipts' })).toBeVisible();
  await page.getByRole('button', { name: 'Exit' }).click(); await expect(page.getByRole('status')).toHaveCount(0);
  await expect(scope.getByRole('link', { name: 'Expenses' })).toBeVisible();
});

test('view as: people who may not manage users never see the picker', async ({ page }) => {
  await mock(page, FULL); await page.goto('/account/'); await expect(page.getByText('This phone')).toBeVisible();
  await expect(page.getByText('View as another user')).toHaveCount(0);
});
