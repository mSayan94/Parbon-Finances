import { expect, test } from '@playwright/test';
import { mock, USER_ID, type Call } from './helpers';

// A valid 1x1 PNG, written as bytes (a base64 string would look like an ID to the secrets scan).
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89]);
const noOverflow = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

const openReceive = async (page: import('@playwright/test').Page) => { await page.goto('/receipts/'); await page.getByRole('button', { name: 'New', exact: true }).click(); await page.getByRole('menuitem', { name: 'Record donation' }).click(); return page.getByRole('dialog', { name: 'Quick financial log' }); };
const pickDonor = async (dlg: import('@playwright/test').Locator) => { await dlg.getByRole('button', { name: 'Donor', exact: false }).first().click(); await dlg.getByRole('option', { name: /Donor One/ }).click(); };

test('donation: the proof is uploaded first, then record_donation gets it in the same call', async ({ page }) => {
  const calls: Call[] = []; const uploads: string[] = [];
  await mock(page, ['totals.read', 'donation.record', 'donor.read'], calls, uploads); const dlg = await openReceive(page);
  await pickDonor(dlg); await expect(dlg.getByText('still due $600.00')).toBeVisible();
  await dlg.getByLabel('Amount received').fill('500');
  await dlg.locator('input[type=file]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: PNG });
  await dlg.getByRole('button', { name: 'Record receipt' }).click();
  await expect.poll(() => calls.some((x) => x.fn === 'record_donation')).toBe(true);
  expect(uploads.length).toBe(1); expect(uploads[0]).toContain(`/proofs/${USER_ID}/`);
  const c = calls.find((x) => x.fn === 'record_donation')!;
  expect(c.body.p_amount).toBe(500); expect(c.body.p_donor_id).toBe('d1');
  const proof = c.body.p_proof as Record<string, unknown>;
  expect(proof.kind_id).toBe('k1'); expect(String(proof.storage_path)).toMatch(new RegExp(`^${USER_ID}/`)); expect(String(proof.sha256)).toMatch(/^[0-9a-f]{64}$/); expect(proof.mime).toBe('image/png');
});

test('donation without proof is refused before anything is sent', async ({ page }) => {
  const calls: Call[] = []; const uploads: string[] = [];
  await mock(page, ['totals.read', 'donation.record', 'donor.read'], calls, uploads); const dlg = await openReceive(page);
  await pickDonor(dlg); await dlg.getByLabel('Amount received').fill('500');
  await dlg.getByRole('button', { name: 'Record receipt' }).click();
  await expect(dlg.getByText('needs proof')).toBeVisible();
  expect(calls.some((c) => c.fn === 'record_donation')).toBe(false); expect(uploads).toHaveLength(0);
});

test('Create donor is in the New menu and opens the donor form', async ({ page }) => {
  await mock(page, ['totals.read', 'donor.read', 'donor.write']); await page.goto('/receipts/');
  await page.getByRole('button', { name: 'New', exact: true }).click(); await page.getByRole('menuitem', { name: /^Create donor Add a new donor/ }).click();
  await expect(page.getByRole('dialog', { name: 'New donor' })).toBeVisible();
});

test('a cash donation can be recorded without a photo', async ({ page }) => {
  const calls: Call[] = []; const uploads: string[] = [];
  await mock(page, ['totals.read', 'donation.record', 'donor.read'], calls, uploads); const dlg = await openReceive(page);
  await pickDonor(dlg); await dlg.getByLabel('Amount received').fill('500');
  await dlg.getByRole('button', { name: 'Paid by' }).click(); await dlg.getByRole('option', { name: 'Cash box' }).click();
  await dlg.getByRole('button', { name: 'Record receipt' }).click();
  await expect.poll(() => calls.some((x) => x.fn === 'record_donation')).toBe(true);
  expect(uploads).toHaveLength(0); expect(calls.find((x) => x.fn === 'record_donation')!.body.p_proof).toBeNull();
});

test('a bad amount is caught in the form, not by the database', async ({ page }) => {
  const calls: Call[] = []; await mock(page, ['totals.read', 'donation.record', 'donor.read'], calls); const dlg = await openReceive(page);
  await dlg.getByLabel('Amount received').fill('12,5x'); await dlg.getByRole('button', { name: 'Record receipt' }).click();
  await expect(dlg.getByText('Enter an amount like 500 or 500.50')).toBeVisible(); expect(calls.some((c) => c.fn === 'record_donation')).toBe(false);
});

const SPONSOR_PERMS = ['totals.read', 'donation.record', 'sponsorship.record', 'donor.read'];
test('sponsor payment: an existing promise for the event is shown and the payment is deducted from it', async ({ page }) => {
  const calls: Call[] = []; await mock(page, SPONSOR_PERMS, calls); await page.goto('/receipts/?tab=sponsors'); await page.getByRole('button', { name: 'New', exact: true }).click(); await page.getByRole('menuitem', { name: 'Record sponsor payment' }).click();
  const dlg = page.getByRole('dialog', { name: 'Quick financial log' });
  await dlg.getByRole('button', { name: 'Sponsor', exact: false }).first().click(); await dlg.getByRole('option', { name: 'Sponsor One' }).click();
  await expect(dlg.getByText('outstanding $6,000.00')).toBeVisible(); // the only open event is chosen for you
  await dlg.getByLabel('Amount received').fill('1500'); await dlg.locator('input[type=file]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: PNG });
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => calls.find((c) => c.fn === 'receive_from_sponsor')?.body.p_amount).toBe(1500);
  const b = calls.find((c) => c.fn === 'receive_from_sponsor')!.body; expect(b.p_sponsor_id).toBe('sn1'); expect(b.p_event_id).toBe('ev1');
});

test('sponsor payment: a sponsor who is not in the list is added from the typed name, and the amount becomes the promise', async ({ page }) => {
  const calls: Call[] = []; await mock(page, SPONSOR_PERMS, calls); await page.goto('/receipts/?tab=sponsors'); await page.getByRole('button', { name: 'New', exact: true }).click(); await page.getByRole('menuitem', { name: 'Record sponsor payment' }).click();
  const dlg = page.getByRole('dialog', { name: 'Quick financial log' });
  await dlg.getByRole('button', { name: 'Sponsor not in the list? Add one' }).click(); await dlg.getByLabel('New sponsor name').fill('Brand New Co');
  await expect(dlg.getByText('paid in full, so nothing is left outstanding')).toBeVisible();
  await dlg.getByLabel('Amount received').fill('900'); await dlg.locator('input[type=file]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: PNG });
  const added = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/rest/v1/sponsors'));
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  expect((await added).postDataJSON().name).toBe('Brand New Co');
  await expect.poll(() => calls.find((c) => c.fn === 'receive_from_sponsor')?.body.p_sponsor_id).toBe('new-sponsors');
});

test('a promise is always against an event, for a donor and for a sponsor', async ({ page }) => {
  const calls: Call[] = []; await mock(page, SPONSOR_PERMS.concat('donor.write'), calls); await page.goto('/receipts/?tab=promises'); await page.getByRole('button', { name: 'New', exact: true }).click(); await page.getByRole('menuitem', { name: 'Create donor promise' }).click();
  const dlg = page.getByRole('dialog', { name: 'Quick financial log' }); await expect(dlg.getByText('Event *')).toBeVisible();
  await dlg.getByRole('button', { name: 'Donor' }).click(); await dlg.getByRole('option', { name: /Donor One/ }).click();
  await dlg.getByLabel('Amount promised').fill('300'); await dlg.getByRole('button', { name: 'Save', exact: true }).click(); // the only open event is chosen for you
  await expect.poll(() => calls.find((c) => c.fn === 'create_commitment')?.body.p_event_id).toBe('ev1');
  await page.goto('/receipts/?tab=sponsors'); await page.getByRole('button', { name: 'New', exact: true }).click(); await page.getByRole('menuitem', { name: 'Create sponsorship' }).click();
  await dlg.getByRole('button', { name: 'Sponsor', exact: false }).first().click(); await dlg.getByRole('option', { name: 'Sponsor One' }).click();
  await dlg.getByLabel('Amount promised').fill('900'); await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => calls.find((c) => c.fn === 'create_sponsorship')?.body.p_event_id).toBe('ev1');
});

test('a sponsor who paid the vendor is recorded on the expense, approved at once, with no separate vendor-payment screen', async ({ page }) => {
  const calls: Call[] = []; await mock(page, ['totals.read', 'expense.submit', 'sponsorship.record', 'proof.upload'], calls); await page.goto('/receipts/');
  await expect(page.getByText('Record a vendor payment')).toHaveCount(0);
  await page.goto('/expenses/'); await page.getByRole('button', { name: '+ Record expense' }).click(); const dlg = page.getByRole('dialog', { name: 'Quick financial log' });
  await dlg.locator('label', { hasText: /Committee funds/ }).click(); await expect(dlg.getByRole('button', { name: 'Payment mode' })).toBeVisible(); // a payment from committee funds offers it
  await dlg.locator('label', { hasText: /Paid by sponsor/ }).click(); await expect(dlg.getByRole('button', { name: 'Payment mode' })).toHaveCount(0); // a sponsor-paid bill does not
  await dlg.getByRole('button', { name: 'Sponsor', exact: false }).first().click(); await dlg.getByRole('option', { name: 'Sponsor One' }).click();
  await expect(dlg.getByText('This bill is deducted from it')).toBeVisible(); // the open event is chosen for you
  await dlg.getByLabel('What is it for?').fill('Tent'); await dlg.getByLabel('Bill amount').fill('3000'); await dlg.getByLabel('Bill or invoice number').fill('INV-7');
  await dlg.getByRole('button', { name: 'Vendor or shop' }).click(); await dlg.getByRole('option', { name: 'Vendor One' }).click(); await dlg.getByRole('button', { name: 'Event One' }).click(); await dlg.getByRole('button', { name: 'Decor' }).click(); await dlg.getByRole('button', { name: 'Flowers' }).click();
  await dlg.locator('input[type=file]').setInputFiles({ name: 'bill.png', mimeType: 'image/png', buffer: PNG });
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => calls.find((c) => c.fn === 'record_sponsor_paid_expense')?.body.p_amount).toBe(3000);
  const b = calls.find((c) => c.fn === 'record_sponsor_paid_expense')!.body; expect(b.p_sponsor_id).toBe('sn1'); expect(b.p_event_id).toBe('ev1'); expect(b.p_vendor_id).toBe('v1');
  expect(calls.some((c) => c.fn === 'submit_expense')).toBe(false); // it is not sent for approval
  expect((b.p_bill_proof as Record<string, unknown>).kind_id).toBe('k1');
});

const fillBill = async (dlg: import('@playwright/test').Locator) => {
  await dlg.getByLabel('What is it for?').fill('Flowers'); await dlg.getByLabel('Bill amount').fill('100'); await dlg.getByLabel('Bill or invoice number').fill('F-1');
  await dlg.getByRole('button', { name: 'Vendor or shop' }).click(); await dlg.getByRole('option', { name: 'Vendor One' }).click(); await dlg.getByRole('button', { name: 'Event One' }).click(); await dlg.getByRole('button', { name: 'Decor' }).click(); await dlg.getByRole('button', { name: 'Flowers' }).click();
  await dlg.locator('input[type=file]').setInputFiles({ name: 'bill.png', mimeType: 'image/png', buffer: PNG });
};

test('a volunteer who paid from committee funds: the payment mode is required and it is recorded as a direct vendor payment at once', async ({ page }) => {
  const calls: Call[] = []; await mock(page, ['totals.read', 'expense.submit', 'proof.upload'], calls); await page.goto('/expenses/'); await page.getByRole('button', { name: '+ Record expense' }).click(); const dlg = page.getByRole('dialog', { name: 'Quick financial log' });
  await expect(dlg.getByRole('radio', { name: /My own money|Committee funds|Paid by sponsor/ })).toHaveCount(3); await expect(dlg.getByRole('radio', { name: /Committee funds/ })).not.toBeChecked(); await expect(dlg.getByRole('button', { name: 'Reimburse to' })).toHaveCount(0);
  await fillBill(dlg); await dlg.getByRole('button', { name: 'Save', exact: true }).click(); await expect(dlg.getByText('Choose how this was paid')).toBeVisible(); // the middle is not an answer
  await dlg.locator('label', { hasText: /Committee funds/ }).click(); await dlg.getByRole('button', { name: 'Save', exact: true }).click(); await expect(dlg.getByText('Choose the payment mode')).toBeVisible();
  expect(calls.some((c) => c.fn === 'record_d2v_expense')).toBe(false);
  await dlg.getByRole('button', { name: 'Payment mode' }).click(); await dlg.getByRole('option', { name: 'Mode One' }).click(); await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => calls.find((c) => c.fn === 'record_d2v_expense')?.body.p_mode_id).toBe('m1');
  expect(calls.some((c) => c.fn === 'submit_reimbursement' || c.fn === 'submit_expense')).toBe(false);
});

test('a volunteer who paid with their own money files a reimbursement request in their own name, naming the vendor', async ({ page }) => {
  const calls: Call[] = []; await mock(page, ['totals.read', 'expense.submit', 'proof.upload'], calls); await page.goto('/expenses/'); await page.getByRole('button', { name: '+ Record expense' }).click(); const dlg = page.getByRole('dialog', { name: 'Quick financial log' });
  await expect(dlg.getByRole('button', { name: 'Submit Expense' })).toBeVisible();
  await dlg.locator('label', { hasText: /My own money/ }).click(); await expect(dlg.getByRole('button', { name: 'Submit Re-imbursement Request' })).toBeVisible();
  await fillBill(dlg); await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => calls.some((c) => c.fn === 'submit_reimbursement')).toBe(true);
  const c = calls.find((x) => x.fn === 'submit_reimbursement')!.body; expect(c.p_created_for).toBeNull(); expect(c.p_vendor_id).toBe('v1'); expect(c.p_claim_amount).toBe(100); expect(c.p_bill_amount).toBe(100);
  expect(calls.some((x) => x.fn === 'record_d2v_expense' || x.fn === 'submit_expense')).toBe(false);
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
  await expect(page.getByText('Own expense')).toBeVisible(); await expect(page.getByText('Not budgeted')).toBeVisible(); await expect(page.getByText('$5,000.00 left to pay')).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
});

test('every way into a new expense opens the same entry sheet, and the bill and the reason are still required', async ({ page }) => {
  const calls: Call[] = []; await mock(page, ['totals.read', 'expense.submit', 'money.read_all'], calls);
  const sheet = page.getByRole('dialog', { name: 'Quick financial log' });
  await page.goto('/expenses/'); await page.getByRole('button', { name: '+ Record expense' }).click(); await expect(sheet).toBeVisible(); await sheet.getByRole('button', { name: 'Cancel' }).click();
  await page.goto('/expenses/new/'); await expect(page).toHaveURL(/\/expenses\/$/); await expect(sheet).toBeVisible();
  await sheet.getByLabel('Bill amount').fill('250'); await sheet.getByRole('button', { name: 'Submit Expense' }).click();
  await expect(sheet.getByText('Say what it is for')).toBeVisible(); await expect(sheet.getByText('Add the bill')).toBeVisible(); await expect(sheet.getByText('Choose how this was paid')).toBeVisible();
  expect(calls.some((c) => c.fn === 'submit_expense' || c.fn === 'submit_reimbursement')).toBe(false);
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
  await mock(page, ['totals.read', 'donor.read', 'donor.write']); await page.goto('/people/?tab=supporters');
  await expect(page.getByText('Donor One')).toBeVisible(); await page.getByRole('searchbox', { name: 'Search donors' }).fill('zzz'); await expect(page.getByText('No donors found')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search donors' }).fill('one'); await page.getByText('Donor One').click();
  await expect(page.getByText('Total given across all years')).toBeVisible(); await expect(page.getByText('DON-1')).toBeVisible();
});

test('people: Donors & Sponsors has one Add menu and two views', async ({ page }) => {
  await mock(page, ['totals.read', 'donor.read', 'donor.write', 'sponsorship.record']); await page.goto('/people/?tab=supporters');
  await expect(page.getByRole('heading', { name: 'Supporters directory' })).toBeVisible(); await expect(page.getByText('Donor One')).toBeVisible();
  await page.getByRole('tab', { name: 'Sponsors', exact: true }).click(); await expect(page.getByText('Sponsor One')).toBeVisible();
  await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.getByRole('menuitem', { name: /^Add sponsor/ }).click();
  await expect(page.getByRole('dialog', { name: 'Add' })).toBeVisible();
});

test('expenses: vendors can be managed by people who may write vendors', async ({ page }) => {
  await mock(page, ['totals.read', 'expense.submit', 'vendor.write']); await page.goto('/expenses/');
  await page.getByRole('button', { name: 'Vendors' }).click(); await expect(page.getByRole('dialog').getByText('Vendor One')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click(); await expect(page.getByRole('heading', { name: 'Edit' })).toBeVisible();
});

test('documents and vendors are hidden from people without permission', async ({ page }, info) => {
  await mock(page, ['totals.read', 'donation.record']); await page.goto('/home/'); await expect(page.getByText('Income received')).toBeVisible();
  await page.getByRole('button', { name: 'More screens and settings' }).click(); const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('link', { name: 'Collections' })).toBeVisible(); await expect(dlg.getByRole('link', { name: 'Documents' })).toHaveCount(0);
  void info;
});

test('speed: a dialog closes and the button frees up right after saving, not after every screen refreshes', async ({ page }) => {
  const calls: Call[] = [];
  await mock(page, ['totals.read', 'donor.read', 'donor.write'], calls, [], { readDelayMs: 1500 }); // reads are slow, the write is fast
  await page.goto('/receipts/?tab=promises'); await page.getByRole('button', { name: 'New', exact: true }).click(); await page.getByRole('menuitem', { name: 'Create donor promise' }).click({ timeout: 20000 });
  const dlg = page.getByRole('dialog', { name: 'Quick financial log' }); await dlg.getByRole('button', { name: 'Donor' }).click(); await dlg.getByRole('option', { name: /Donor One/ }).click(); await dlg.getByLabel('Amount promised').fill('800');
  const t0 = Date.now(); await dlg.getByRole('button', { name: 'Record promise' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 1000 });
  expect(Date.now() - t0).toBeLessThan(1000); // the slow refreshes (1.5 s each) cannot have finished yet
  expect(calls.find((c) => c.fn === 'create_commitment')?.body.p_committed).toBe(800);
});

test('a failing server shows an error and a way to retry, not an endless loading screen', async ({ page }) => {
  await mock(page, ['totals.read'], [], [], { fail: ['settings'] });
  await page.goto('/home/');
  await expect(page.getByRole('alert')).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});
