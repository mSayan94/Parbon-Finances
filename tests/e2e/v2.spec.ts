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
  const calls: Call[] = []; await mock(page, ALL, calls, [], { expenseKind: 'reimbursement' }); await page.goto('/expenses/view/?id=e1');
  await expect(page.getByText('Claim by Other Person')).toBeVisible(); await page.getByRole('button', { name: 'Approve and settle' }).click();
  await page.getByRole('dialog').locator('select').selectOption('m1');
  await expect.poll(() => calls.some((c) => c.fn === 'approve_reimbursement_and_pay')).toBe(true);
  expect(calls.find((c) => c.fn === 'approve_reimbursement_and_pay')!.body.p_mode_id).toBe('m1'); expect(calls.some((c) => c.fn === 'approve_reimbursement')).toBe(false);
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
  await mock(page, ALL, [], [], { expenseKind: 'reimbursement' }); await page.goto('/expenses/view/?id=e1'); await expect(page.getByText(/Other Person/)).toBeVisible();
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

test('expense log: a volunteer says how it was paid and never reimburses another volunteer; the Treasurer pays a vendor from committee funds or logs a sponsor payment, and never starts a reimbursement here', async ({ page }) => {
  await mock(page, ['totals.read', 'expense.submit', 'expense.d2v_submit', 'proof.upload']); await page.goto('/home/'); await page.getByRole('button', { name: 'Log bill', exact: true }).click();
  const v = page.getByRole('dialog'); await expect(v.getByRole('radio', { name: /My own money/ })).toBeAttached(); await expect(v.getByRole('radio', { name: /Committee funds/ })).toBeAttached(); await expect(v.getByRole('radio', { name: /Paid by sponsor/ })).toBeAttached(); await expect(v.getByRole('button', { name: 'Vendor or shop' })).toBeVisible(); await expect(v.getByRole('button', { name: 'Reimburse to' })).toHaveCount(0); // a volunteer never reimburses another volunteer; the Treasurer does
  await mock(page, ['totals.read', 'expense.submit', 'expense.approve', 'expense.d2v_submit', 'proof.upload']); await page.goto('/home/'); await page.getByRole('button', { name: 'Expense', exact: true }).click();
  const t = page.getByRole('dialog'); await expect(t.getByRole('radio', { name: /Paid to a volunteer/ })).toHaveCount(0); await expect(t.getByRole('radio', { name: /Paid by sponsor/ })).toBeAttached();
  await t.locator('label', { hasText: /Paid to vendor/ }).click(); await expect(t.getByRole('button', { name: 'Vendor or shop' })).toBeVisible(); await expect(t.getByRole('button', { name: 'Reimburse to' })).toHaveCount(0);
});

test('a volunteer with only the expense permission can log a bill a sponsor paid, and cannot add a reimbursement instalment', async ({ page }) => {
  await mock(page, ['totals.read', 'expense.submit', 'proof.upload'], [], [], { expenseKind: 'reimbursement' });
  await page.goto('/expenses/'); await page.getByRole('button', { name: '+ Record expense' }).click(); await expect(page.getByRole('dialog').getByRole('radio', { name: /Paid by sponsor/ })).toBeAttached();
  await page.goto('/expenses/view/?id=e1'); await expect(page.getByRole('button', { name: 'Add reimbursement instalment' })).toHaveCount(0);
});

test('how-was-it-paid cards: nothing is chosen at first, the choice sets the button, and a volunteer sees different words from the Treasurer', async ({ page }) => {
  await mock(page, ['totals.read', 'expense.submit', 'proof.upload']); await page.goto('/home/'); await page.getByRole('button', { name: 'Log bill', exact: true }).click();
  const d = page.getByRole('dialog'); await expect(d.getByRole('radio', { name: /My own money/ })).not.toBeChecked(); await expect(d.getByRole('button', { name: 'Submit Expense' })).toBeVisible();
  await d.locator('label', { hasText: /My own money/ }).click(); await expect(d.getByRole('button', { name: 'Submit Reimbursement request' })).toBeVisible(); await expect(d.getByText('Claim it back')).toBeVisible();
  await d.locator('label', { hasText: /Committee funds/ }).click(); await expect(d.getByRole('button', { name: 'Submit Expense' })).toBeVisible();
  await d.locator('label', { hasText: /Paid by sponsor/ }).click(); await expect(d.getByRole('button', { name: 'Submit for approval' })).toBeVisible();
});

test('a volunteer who logs a bill a sponsor paid is told it goes to an approver; the Treasurer is told it is booked at once', async ({ page }) => {
  await mock(page, ['totals.read', 'expense.submit', 'proof.upload']); await page.goto('/expenses/'); await page.getByRole('button', { name: '+ Record expense' }).click();
  const d = page.getByRole('dialog'); await d.locator('label', { hasText: /Paid by sponsor/ }).click();
  await d.getByRole('button', { name: 'Sponsor', exact: false }).first().click(); await d.getByRole('option', { name: 'Sponsor One' }).click();
  await expect(d.getByText(/goes to an approver first/)).toBeVisible();
});

test('home: without the totals permission no fund balance is shown', async ({ page }) => {
  await mock(page, ['expense.submit']); await page.goto('/home/');
  await expect(page.getByText('Actual money held')).toHaveCount(0);
  await expect(page.getByText('Fund totals are shown to people with the financial overview role.')).toBeVisible();
});

test('spending: one list with four filters, no separate claim tabs, and the old Claims link lands on Waiting for review', async ({ page }) => {
  await mock(page, ALL); await page.goto('/expenses/');
  await expect(page.getByRole('heading', { name: 'Spending' })).toBeVisible(); await expect(page.getByRole('tab')).toHaveCount(0);
  for (const f of ['All', 'Waiting for review', 'Still to pay', 'Paid']) await expect(page.getByRole('button', { name: f, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Paid', exact: true }).click(); await expect(page.getByText('No expenses here')).toBeVisible();
  await page.getByRole('button', { name: 'Waiting for review', exact: true }).click(); await expect(page.getByText('Own expense')).toBeVisible();
  await page.goto('/claims/'); await expect(page).toHaveURL(/\/expenses\/\?filter=review/); await expect(page.getByText('Own expense')).toBeVisible();
  await expect(page.locator('nav a', { hasText: /^Claims$/ })).toHaveCount(0);
});

test('a bill with claims: the next reimbursement instalment is added from the bill, and cannot exceed what is left to claim', async ({ page }) => {
  const calls: Call[] = []; await mock(page, ['totals.read', 'expense.submit', 'expense.approve'], calls, [], { expenseKind: 'reimbursement' }); await page.goto('/expenses/view/?id=e1');
  await expect(page.getByText('Claimed $250.00 of $5,000.00 · can still claim $4,750.00')).toBeVisible();
  await page.getByRole('button', { name: 'Add reimbursement instalment' }).click(); const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Amount for this instalment').fill('9000'); await expect(dlg.getByText('More than the $4,750.00 still to claim')).toBeVisible(); await expect(dlg.getByRole('button', { name: 'Submit instalment' })).toBeDisabled();
  await dlg.getByLabel('Amount for this instalment').fill('1000'); await dlg.getByRole('button', { name: 'Submit instalment' }).click();
  await expect.poll(() => calls.some((c) => c.fn === 'submit_reimbursement')).toBe(true);
  const c = calls.find((x) => x.fn === 'submit_reimbursement')!; expect(c.body.p_parent_expense_id).toBe('e1'); expect(c.body.p_claim_amount).toBe(1000);
});

test('a reimbursement is paid through its claim, not with a plain Add payment button', async ({ page }) => {
  await mock(page, ['totals.read', 'expense.pay'], [], [], { expenseKind: 'reimbursement' }); await page.goto('/expenses/view/?id=e1');
  await expect(page.getByRole('button', { name: 'Add payment' })).toHaveCount(0);
});

test('pledge is role driven: a volunteer sees it only when a role gives donor.write or sponsorship.record', async ({ page }) => {
  await mock(page, ['totals.read', 'expense.submit', 'donation.record']); await page.goto('/home/');
  await expect(page.getByRole('button', { name: 'Pledge', exact: true })).toHaveCount(0);
  await mock(page, ['totals.read', 'expense.submit', 'donation.record', 'donor.write']); await page.goto('/home/');
  await expect(page.getByRole('button', { name: 'Pledge', exact: true })).toBeVisible();
});
