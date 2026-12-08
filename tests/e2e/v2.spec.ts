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

test('expense log: a volunteer only names a vendor; the Treasurer reimburses a volunteer unless the vendor was paid directly', async ({ page }) => {
  await mock(page, ['totals.read', 'expense.submit', 'expense.d2v_submit', 'proof.upload']); await page.goto('/home/'); await page.getByRole('button', { name: 'Log bill', exact: true }).click();
  const v = page.getByRole('dialog'); await expect(v.getByRole('button', { name: 'Vendor or shop' })).toBeVisible(); await expect(v.getByRole('switch', { name: /Paid directly to the vendor/ })).toBeVisible(); await expect(v.getByRole('button', { name: 'Reimburse to' })).toHaveCount(0); // a volunteer never pays another volunteer
  await mock(page, ['totals.read', 'expense.submit', 'expense.approve', 'expense.d2v_submit', 'proof.upload']); await page.goto('/home/'); await page.getByRole('button', { name: 'Expense', exact: true }).click();
  const t = page.getByRole('dialog'); await expect(t.getByRole('button', { name: 'Reimburse to' })).toBeVisible(); await expect(t.getByRole('button', { name: 'Vendor or shop' })).toHaveCount(0);
  await t.getByRole('switch', { name: /Paid directly to the vendor/ }).click(); await expect(t.getByRole('button', { name: 'Vendor or shop' })).toBeVisible(); await expect(t.getByRole('button', { name: 'Reimburse to' })).toHaveCount(0);
});

test('home: without the totals permission no fund balance is shown', async ({ page }) => {
  await mock(page, ['expense.submit']); await page.goto('/home/');
  await expect(page.getByText('Actual money held')).toHaveCount(0);
  await expect(page.getByText('Fund totals are shown to people with the financial overview role.')).toBeVisible();
});

test('expenses: bills, reimbursements and direct vendor payments are tabs of one screen, and Claims is no longer in the menu', async ({ page }) => {
  await mock(page, ALL); await page.goto('/expenses/');
  await expect(page.getByRole('tab', { name: 'Reimbursements' })).toBeVisible(); await expect(page.getByRole('tab', { name: 'Paid to vendor directly' })).toBeVisible();
  await page.getByRole('tab', { name: 'Reimbursements' }).click(); await expect(page.getByText(/Other Person/).first()).toBeVisible();
  await expect(page.locator('nav a', { hasText: /^Claims$/ })).toHaveCount(0);
});

test('pledge is role driven: a volunteer sees it only when a role gives donor.write or sponsorship.record', async ({ page }) => {
  await mock(page, ['totals.read', 'expense.submit', 'donation.record']); await page.goto('/home/');
  await expect(page.getByRole('button', { name: 'Pledge', exact: true })).toHaveCount(0);
  await mock(page, ['totals.read', 'expense.submit', 'donation.record', 'donor.write']); await page.goto('/home/');
  await expect(page.getByRole('button', { name: 'Pledge', exact: true })).toBeVisible();
});
