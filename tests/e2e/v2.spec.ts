import { expect, test } from '@playwright/test';
import { mock, type Call } from './helpers';

const ALL = ['totals.read', 'money.read_all', 'report.read', 'expense.approve', 'expense.submit', 'donation.verify', 'donation.record', 'users.manage', 'event.close'];

test('action centre lists my work with its flag', async ({ page }) => {
  await mock(page, ALL); await page.goto('/actions/');
  await expect(page.getByText('Someone else expense')).toBeVisible(); await expect(page.getByText('Over budget')).toBeVisible();
});

test('search finds a donor after two characters', async ({ page }) => {
  await mock(page, ALL); await page.goto('/search/');
  await page.getByRole('searchbox', { name: 'Search' }).fill('do'); await expect(page.getByText('Donor One').first()).toBeVisible();
});

test('my activity shows the volunteer row', async ({ page }) => {
  await mock(page, ALL); await page.goto('/activity/'); await expect(page.getByText('Donations recorded')).toBeVisible();
});

test('validation: the treasurer validates a donation through the database function', async ({ page }) => {
  const calls: Call[] = []; await mock(page, ALL, calls); await page.goto('/validation/');
  await expect(page.getByText('DON-1')).toBeVisible(); await page.getByRole('button', { name: 'Validate', exact: true }).first().click();
  await expect.poll(() => calls.some((c) => c.fn === 'verify_donation')).toBe(true);
});

test('validation: a volunteer without the verify permission sees no donations to validate', async ({ page }) => {
  await mock(page, ['totals.read', 'donation.record']); await page.goto('/validation/'); await expect(page.getByText('Only the Treasurer validates donations.')).toBeVisible();
});

test('claims: an approver sees a reimbursement waiting and can approve it', async ({ page }) => {
  const calls: Call[] = []; await mock(page, ALL, calls); await page.goto('/claims/');
  await expect(page.getByText('Own expense')).toBeVisible(); await page.getByRole('button', { name: 'Approve' }).click();
  await expect.poll(() => calls.some((c) => c.fn === 'approve_reimbursement')).toBe(true);
});

test('people: members, committee history and access requests', async ({ page }) => {
  await mock(page, ALL); await page.goto('/people/'); await expect(page.getByText('Other Person').first()).toBeVisible();
  await page.goto('/people/?tab=requests'); await expect(page.getByText('New Person')).toBeVisible();
});

test('accounting screens are hidden: money has only accounts, reports have no trial balance', async ({ page }) => {
  await mock(page, ALL); await page.goto('/money/'); await expect(page.getByRole('tab', { name: 'Journal' })).toHaveCount(0);
  await page.goto('/reports/'); await expect(page.getByRole('tab', { name: 'Trial balance' })).toHaveCount(0);
});

test('members lookup still resolves names after the v2 data module was added', async ({ page }) => {
  await mock(page, ALL); await page.goto('/claims/'); await expect(page.getByText(/Other Person/)).toBeVisible();
});

test('notification preferences: a person switches off a non-critical reminder', async ({ page }) => {
  const calls: Call[] = []; await mock(page, ALL, calls); await page.goto('/account/');
  await page.getByRole('checkbox', { name: 'Approval reminders' }).click();
  await expect.poll(() => calls.some((c) => c.fn === 'set_notification_preference')).toBe(true);
});

test('people: inactive members are hidden until asked for', async ({ page }) => {
  await mock(page, ALL); await page.goto('/people/'); await expect(page.getByText('Other Person').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Show/ })).toBeVisible();
});

test('claims: a direct vendor payment needs its own permission, expense entry alone is not enough', async ({ page }) => {
  await mock(page, ['totals.read', 'expense.submit']); await page.goto('/claims/?tab=d2v');
  await expect(page.getByRole('button', { name: 'Record a direct payment' })).toHaveCount(0);
  await mock(page, ['totals.read', 'expense.d2v_submit']); await page.goto('/claims/?tab=d2v');
  await expect(page.getByRole('button', { name: 'Record a direct payment' })).toBeVisible();
});

test('home: a direct vendor payment tile appears only with the D2V permission, and opens the form', async ({ page }) => {
  await mock(page, ['totals.read', 'expense.submit']); await page.goto('/home/');
  await expect(page.getByRole('link', { name: 'Vendor paid' })).toHaveCount(0);
  await mock(page, ['totals.read', 'expense.d2v_submit']); await page.goto('/home/');
  await page.getByRole('link', { name: 'Vendor paid' }).first().click();
  await expect(page.getByRole('dialog')).toContainText('Record a direct payment');
});

test('home: without the totals permission no fund balance is shown', async ({ page }) => {
  await mock(page, ['expense.submit']); await page.goto('/home/');
  await expect(page.getByText('Actual money held')).toHaveCount(0);
  await expect(page.getByText('Fund totals are shown to people with the financial overview role.')).toBeVisible();
});
