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
  await mock(page, ['totals.read', 'donation.record']); await page.goto('/validation/'); await expect(page.getByText('Nothing to validate')).toBeVisible();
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
