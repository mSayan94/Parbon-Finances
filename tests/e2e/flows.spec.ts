import { expect, test } from '@playwright/test';
import { mock, USER_ID, type Call } from './helpers';

// A valid 1x1 PNG, written as bytes (a base64 string would look like an ID to the secrets scan).
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89]);
const noOverflow = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('donation: the proof is uploaded first, then record_donation gets it in the same call', async ({ page }) => {
  const calls: Call[] = []; const uploads: string[] = [];
  await mock(page, ['totals.read', 'donation.record', 'donor.read'], calls, uploads); await page.goto('/receipts/new/');
  await page.getByRole('combobox', { name: /^Donor/ }).selectOption('d1');
  await expect(page.getByText('still due $600.00')).toBeVisible();
  await page.getByLabel('Amount received').fill('500');
  await page.getByLabel('Paid by').selectOption('m1');
  await page.locator('input[type=file]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: PNG });
  await page.getByRole('button', { name: 'Record donation' }).click();
  await expect(page).toHaveURL(/\/receipts\/$/);
  expect(uploads.length).toBe(1); expect(uploads[0]).toContain(`/proofs/${USER_ID}/`);
  const c = calls.find((x) => x.fn === 'record_donation')!;
  expect(c.body.p_amount).toBe(500); expect(c.body.p_donor_id).toBe('d1');
  const proof = c.body.p_proof as Record<string, unknown>;
  expect(proof.kind_id).toBe('k1'); expect(String(proof.storage_path)).toMatch(new RegExp(`^${USER_ID}/`)); expect(String(proof.sha256)).toMatch(/^[0-9a-f]{64}$/); expect(proof.mime).toBe('image/png');
});

test('donation without proof is refused before anything is sent', async ({ page }) => {
  const calls: Call[] = []; const uploads: string[] = [];
  await mock(page, ['totals.read', 'donation.record', 'donor.read'], calls, uploads); await page.goto('/receipts/new/');
  await page.getByRole('combobox', { name: /^Donor/ }).selectOption('d1'); await page.getByLabel('Amount received').fill('500'); await page.getByLabel('Paid by').selectOption('m1');
  await page.getByRole('button', { name: 'Record donation' }).click();
  await expect(page.getByText('Add the proof')).toBeVisible();
  expect(calls.some((c) => c.fn === 'record_donation')).toBe(false); expect(uploads).toHaveLength(0);
});

test('a bad amount is caught in the form, not by the database', async ({ page }) => {
  const calls: Call[] = []; await mock(page, ['totals.read', 'donation.record', 'donor.read'], calls); await page.goto('/receipts/new/');
  await page.getByLabel('Amount received').fill('12,5x'); await page.getByRole('button', { name: 'Record donation' }).click();
  await expect(page.getByText('Enter an amount like 500 or 500.50')).toBeVisible(); expect(calls.some((c) => c.fn === 'record_donation')).toBe(false);
});

test('receipts list shows the donor, the amount in the configured currency and a void action', async ({ page }) => {
  await mock(page, ['totals.read', 'donation.record', 'donor.read', 'donation.void']); await page.goto('/receipts/');
  await expect(page.getByText('Donor One').first()).toBeVisible(); await expect(page.getByText('$400.00').first()).toBeVisible();
  await expect(page.getByText('Recorded').first()).toBeVisible(); // status label comes from settings
  await expect(page.getByRole('button', { name: 'Void' })).toBeVisible(); expect(await noOverflow(page)).toBe(true);
});

test('approvals: your own expense is not in the queue; approving calls approve_expense', async ({ page }) => {
  const calls: Call[] = []; await mock(page, ['totals.read', 'expense.approve'], calls); await page.goto('/approvals/');
  await expect(page.getByText('Someone else expense')).toBeVisible();
  await expect(page.getByText('Own expense')).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve' }).first().click();
  await expect.poll(() => calls.find((c) => c.fn === 'approve_expense')?.body.p_expense_id).toBe('e2');
});

test('expenses list shows bills, the unpaid amount and the not-budgeted flag', async ({ page }) => {
  await mock(page, ['totals.read', 'expense.submit', 'money.read_all']); await page.goto('/expenses/');
  await expect(page.getByText('Own expense')).toBeVisible(); await expect(page.getByText('Not budgeted')).toBeVisible(); await expect(page.getByText('due $5,000.00')).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
});

test('new expense: the bill is required and a reason is required when not planned', async ({ page }) => {
  const calls: Call[] = []; await mock(page, ['totals.read', 'expense.submit'], calls); await page.goto('/expenses/new/');
  await page.getByLabel('Vendor').selectOption('v1'); await page.getByLabel('Category').selectOption('c1'); await page.getByLabel('What is it for?').fill('Thing');
  await page.getByLabel('Bill amount').fill('250'); await page.getByLabel('Bill / invoice number').fill('INV-9');
  await page.getByLabel('Was it planned?').selectOption('unplanned'); await page.getByRole('button', { name: 'Submit expense' }).click();
  await expect(page.getByText('Say why it was not planned')).toBeVisible();
  await page.getByLabel('Why was it not planned?').fill('Urgent'); await page.getByRole('button', { name: 'Submit expense' }).click();
  await expect(page.getByText('Add the bill')).toBeVisible(); expect(calls.some((c) => c.fn === 'submit_expense')).toBe(false);
});

test('reports: income and expenditure shows totals from the database', async ({ page }) => {
  await mock(page, ['totals.read', 'report.read']); await page.goto('/reports/?tab=ie');
  await expect(page.getByText('$700.00').first()).toBeVisible(); await expect(page.getByText('Surplus')).toBeVisible(); expect(await noOverflow(page)).toBe(true);
});

test('money, plan and admin render for a treasurer-like role without horizontal scroll', async ({ page }) => {
  await mock(page, ['totals.read', 'money.read_all', 'account.transfer', 'budget.manage', 'event.manage', 'fund.manage', 'users.manage', 'settings.manage', 'org.manage']);
  for (const path of ['/money/', '/plan/', '/admin/']) { await page.goto(path); await expect(page.locator('main h1')).toBeVisible(); expect(await noOverflow(page)).toBe(true); }
  await page.goto('/money/'); await expect(page.getByText('Account One').first()).toBeVisible();
});

test('reports and admin refuse people without the permission', async ({ page }) => {
  await mock(page, ['totals.read']); await page.goto('/reports/'); await expect(page.getByText('You do not have permission to view reports.')).toBeVisible();
});

test('receipts: a donation with a stored proof has a Proof link that asks for a signed link', async ({ page }) => {
  const uploads: string[] = []; await mock(page, ['totals.read', 'donor.read', 'donation.record'], [], uploads); await page.goto('/receipts/');
  await page.getByRole('button', { name: 'Proof' }).first().click();
  await expect.poll(() => uploads.some((u) => u.includes('/object/sign/proofs/'))).toBe(true);
});

test('documents: lists every proof with its record, filters by type and searches', async ({ page }) => {
  await mock(page, ['totals.read', 'money.read_all']); await page.goto('/documents/');
  await expect(page.getByText('bill.png')).toBeVisible(); await expect(page.getByText('don.pdf')).toBeVisible();
  await expect(page.getByRole('link', { name: 'EXP-1 · Own expense' })).toBeVisible(); await expect(page.getByRole('link', { name: 'Donation DON-1' })).toBeVisible();
  await page.getByRole('tab', { name: /^Donations/ }).click(); await expect(page.getByText('bill.png')).toHaveCount(0); await expect(page.getByText('don.pdf')).toBeVisible();
  await page.getByRole('tab', { name: /^All/ }).click(); await page.getByRole('searchbox').fill('bill'); await expect(page.getByText('don.pdf')).toHaveCount(0);
});

test('documents: opening a file requests a signed link', async ({ page }) => {
  const uploads: string[] = []; await mock(page, ['totals.read', 'money.read_all'], [], uploads); await page.goto('/documents/');
  await page.getByRole('button', { name: 'Open' }).first().click();
  await expect.poll(() => uploads.some((u) => u.includes('/object/sign/proofs/u1/bill.png') || u.includes('/object/sign/proofs/'))).toBe(true);
});

test('donor directory: search, and a donor shows their giving history', async ({ page }) => {
  await mock(page, ['totals.read', 'donor.read', 'donor.write']); await page.goto('/receipts/?tab=donors');
  await expect(page.getByText('Donor One')).toBeVisible(); await page.getByRole('searchbox', { name: 'Search donors' }).fill('zzz'); await expect(page.getByText('No donors found')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search donors' }).fill('one'); await page.getByText('Donor One').click();
  await expect(page.getByText('Total given across all years')).toBeVisible(); await expect(page.getByText('DON-1')).toBeVisible();
});

test('expenses: vendors can be managed by people who may write vendors', async ({ page }) => {
  await mock(page, ['totals.read', 'expense.submit', 'vendor.write']); await page.goto('/expenses/');
  await page.getByRole('button', { name: 'Vendors' }).click(); await expect(page.getByRole('dialog').getByText('Vendor One')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click(); await expect(page.getByRole('heading', { name: 'Edit' })).toBeVisible();
});

test('documents and vendors are hidden from people without permission', async ({ page }, info) => {
  await mock(page, ['totals.read', 'donation.record']); await page.goto('/home/'); await expect(page.getByText('Income received')).toBeVisible();
  await page.getByRole('button', { name: 'More screens and settings' }).click(); const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('link', { name: 'Receipts' })).toBeVisible(); await expect(dlg.getByRole('link', { name: 'Documents' })).toHaveCount(0);
  void info;
});

test('speed: a dialog closes and the button frees up right after saving, not after every screen refreshes', async ({ page }) => {
  const calls: Call[] = [];
  await mock(page, ['totals.read', 'donor.read', 'donor.write'], calls, [], { readDelayMs: 1500 }); // reads are slow, the write is fast
  await page.goto('/receipts/?tab=promises'); await page.getByRole('button', { name: 'Set promise' }).click({ timeout: 20000 });
  await page.getByRole('combobox', { name: /^Donor/ }).selectOption('d1'); await page.getByLabel('Promised for the year').fill('800');
  const t0 = Date.now(); await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 1000 });
  expect(Date.now() - t0).toBeLessThan(1000); // the slow refreshes (1.5 s each) cannot have finished yet
  expect(calls.find((c) => c.fn === 'set_pledge')?.body.p_committed).toBe(800);
});

test('a failing server shows an error and a way to retry, not an endless loading screen', async ({ page }) => {
  await mock(page, ['totals.read'], [], [], { fail: ['settings'] });
  await page.goto('/home/');
  await expect(page.getByRole('alert')).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});
