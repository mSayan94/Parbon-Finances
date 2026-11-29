/**
 * The write paths. What matters here is the exact shape of what reaches Apps
 * Script: the server writes straight into named spreadsheet columns, so a
 * renamed or missing field is a silently wrong ledger rather than an error.
 */
import { test, expect } from '@playwright/test';
import { openUnlocked, todayISO, makeData } from './fixtures.js';

test.describe('donation form', () => {
  test('logging a new donation sends the whole record', async ({ page }) => {
    const api = await openUnlocked(page);
    await page.locator('.tab[data-tab="donations"]').click();
    await page.click('#fabBtn');

    await page.fill('#f-donorName', 'Esha Mitra');
    await page.selectOption('#f-category', 'External Devotee');
    await page.fill('#f-committed', '7000');
    await page.fill('#f-received', '2500');
    await page.selectOption('#f-mode', 'UPI');
    await page.fill('#f-notes', 'paid at the pandal');
    await page.click('#saveDonation');

    await expect.poll(() => api.requestsFor('addDonation').length).toBe(1);
    const { body } = api.requestsFor('addDonation')[0];
    expect(body.args[0]).toMatchObject({
      donorName: 'Esha Mitra',
      category: 'External Devotee',
      committedAmount: 7000,
      receivedAmount: 2500,
      paymentDate: todayISO(),
      paymentMode: 'UPI',
      notes: 'paid at the pandal',
    });
    // Dates cross the wire as plain YYYY-MM-DD strings, never Date objects —
    // an earlier off-by-one bug came from timezone round-trips.
    expect(body.args[0].paymentDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.requestId).toBeTruthy();
  });

  test('no payment date is sent when no money was received', async ({ page }) => {
    const api = await openUnlocked(page);
    await page.locator('.tab[data-tab="donations"]').click();
    await page.click('#fabBtn');

    await page.fill('#f-donorName', 'Farhan Khan');
    await page.fill('#f-committed', '5000');
    await page.fill('#f-received', '0');
    await page.click('#saveDonation');

    await expect.poll(() => api.requestsFor('addDonation').length).toBe(1);
    // A pledge with nothing paid has no payment date to record.
    expect(api.requestsFor('addDonation')[0].body.args[0].paymentDate).toBeNull();
  });

  test('typing an existing donor warns that the payment will be added on', async ({ page }) => {
    await openUnlocked(page);
    await page.locator('.tab[data-tab="donations"]').click();
    await page.click('#fabBtn');

    await page.fill('#f-donorName', '  alice sen  '); // case and spacing must not matter
    await expect(page.locator('#donorMatchHint')).toContainText('Existing pledge found');
    await expect(page.locator('#donorMatchHint')).toContainText('₹10,000');
    await expect(page.locator('#receivedLabel')).toHaveText('Payment now (₹)');

    await page.fill('#f-donorName', 'Someone New');
    await expect(page.locator('#donorMatchHint')).toBeEmpty();
    await expect(page.locator('#receivedLabel')).toHaveText('Received (₹)');
  });

  test('a merge is reported back with the new totals', async ({ page }) => {
    const api = await openUnlocked(page);
    api.setWriteResult({ ok: true, row: 2, merged: true, addedNow: 1500, newReceivedTotal: 11500, committedTotal: 10000, donorName: 'Alice Sen' });

    await page.locator('.tab[data-tab="donations"]').click();
    await page.click('#fabBtn');
    await page.fill('#f-donorName', 'Alice Sen');
    await page.fill('#f-received', '1500');

    const dialog = new Promise((resolve) => page.once('dialog', (d) => { resolve(d.message()); d.accept(); }));
    await page.click('#saveDonation');
    expect(await dialog).toContain('₹1,500');
    expect(await dialog).toContain('Alice Sen');
  });

  test('editing a donation shows the bank/cash figure, not the total with direct payments', async ({ page }) => {
    const api = await openUnlocked(page);
    await page.locator('.tab[data-tab="donations"]').click();
    // Chitra: nothing through the bank, 15,000 paid straight to a vendor.
    await page.locator('#view-donations .list-row', { hasText: 'Chitra Devi' }).click();

    // Editing must offer 0 — the 15,000 is not hers to adjust from here; it is
    // derived from the expense she paid directly.
    await expect(page.locator('#f-received')).toHaveValue('0');
    await expect(page.locator('#f-committed')).toHaveValue('20000');

    await page.fill('#f-received', '4000');
    await page.click('#saveDonation');
    await expect.poll(() => api.requestsFor('updateDonation').length).toBe(1);
    const { body } = api.requestsFor('updateDonation')[0];
    expect(body.args[0]).toBe(4); // the spreadsheet row
    expect(body.args[1].receivedAmount).toBe(4000);
  });

  test('deleting asks first', async ({ page }) => {
    const api = await openUnlocked(page);
    await page.locator('.tab[data-tab="donations"]').click();
    await page.locator('#view-donations .list-row', { hasText: 'Alice Sen' }).click();

    page.once('dialog', (d) => d.dismiss());
    await page.click('#deleteDonation');
    await page.waitForTimeout(300);
    expect(api.requestsFor('deleteDonation')).toHaveLength(0);

    page.once('dialog', (d) => d.accept());
    await page.click('#deleteDonation');
    await expect.poll(() => api.requestsFor('deleteDonation').length).toBe(1);
    expect(api.requestsFor('deleteDonation')[0].body.args[0]).toBe(2);
  });
});

test.describe('expense form', () => {
  test('logging an expense sends the whole record', async ({ page }) => {
    const api = await openUnlocked(page);
    await page.locator('.tab[data-tab="expenses"]').click();
    await page.click('#fabBtn');

    await page.selectOption('#f-ecat', 'Pandal');
    await page.fill('#f-vendor', 'Light House');
    await page.fill('#f-amount', '3200');
    await page.selectOption('#f-stage', 'Partial Payment');
    await page.selectOption('#f-emode', 'Cash');
    await page.click('#saveExpense');

    await expect.poll(() => api.requestsFor('addExpense').length).toBe(1);
    expect(api.requestsFor('addExpense')[0].body.args[0]).toMatchObject({
      category: 'Pandal',
      vendor: 'Light House',
      amount: 3200,
      stage: 'Partial Payment',
      mode: 'Cash',
      fundedBy: 'Bank Account',
      date: todayISO(),
      donorName: null,
    });
  });

  test('"Direct Donor Payment" reveals the donor field and sends the donor', async ({ page }) => {
    const api = await openUnlocked(page);
    await page.locator('.tab[data-tab="expenses"]').click();
    await page.click('#fabBtn');

    await expect(page.locator('#donorField')).toHaveClass(/hidden/);
    await page.click('[data-funded="Direct Donor Payment"]');
    await expect(page.locator('#donorField')).not.toHaveClass(/hidden/);

    await page.selectOption('#f-ecat', 'Idol');
    await page.fill('#f-amount', '9000');
    await page.fill('#f-edonor', 'Chitra Devi');
    await page.click('#saveExpense');

    await expect.poll(() => api.requestsFor('addExpense').length).toBe(1);
    expect(api.requestsFor('addExpense')[0].body.args[0]).toMatchObject({
      fundedBy: 'Direct Donor Payment',
      donorName: 'Chitra Devi',
      amount: 9000,
    });
  });

  test('a category and an amount are required', async ({ page }) => {
    const api = await openUnlocked(page);
    await page.locator('.tab[data-tab="expenses"]').click();
    await page.click('#fabBtn');

    page.once('dialog', (d) => d.accept());
    await page.click('#saveExpense');
    await page.waitForTimeout(200);
    expect(api.requestsFor('addExpense')).toHaveLength(0);
  });
});

test.describe('after a save', () => {
  test('the dashboard is reloaded so the new figures show', async ({ page }) => {
    const data = makeData();
    const api = await openUnlocked(page, { data });
    api.clear();

    await page.locator('.tab[data-tab="expenses"]').click();
    await page.click('#fabBtn');
    await page.selectOption('#f-ecat', 'Pandal');
    await page.fill('#f-amount', '1000');

    // The sheet will report the new total on the next read.
    const updated = makeData();
    updated.expenses.push({ row: 5, date: todayISO(), year: new Date().getFullYear(), category: 'Pandal', vendor: 'Extra', stage: 'Advance', amount: 1000, mode: 'Cash', voucherRef: '', fundedBy: 'Bank Account', donorName: '', notes: '' });
    api.setData(updated);

    await page.click('#saveExpense');
    await expect.poll(() => api.requestsFor('getAllData').length).toBeGreaterThan(0);
    // 12,000 carried + 27,000 in - 28,000 out
    await expect(page.locator('.d-hero-amt')).toHaveText('₹11,000');
  });
});
