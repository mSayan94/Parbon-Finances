/**
 * The write paths. They now run in the browser (js/backend.js) straight against
 * the Sheets API, so what matters is the exact CELLS that get written: the
 * sheet's formulas read them positionally, and a value in the wrong column is a
 * silently wrong ledger rather than an error.
 *
 * The fake spreadsheet starts with 4 donors (rows 2-5), 3 expenses (rows 2-4)
 * and a Payments Log holding header + 2 payments (rows 1-3).
 */
import { test, expect } from '@playwright/test';
import { openUnlocked, todayISO } from './fixtures.js';

const YEAR = new Date().getFullYear();
const tab = (page, name) => page.locator(`.tab[data-tab="${name}"]`).click();

test.describe('donation form', () => {
  test('a new donor goes in the first blank row, input columns only', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'donations');
    await page.click('#fabBtn');

    await page.fill('#f-donorName', 'Esha Mitra');
    await page.selectOption('#f-category', 'External Devotee');
    await page.fill('#f-committed', '7000');
    await page.fill('#f-received', '2500');
    await page.selectOption('#f-mode', 'UPI');
    await page.fill('#f-notes', 'paid at the pandal');
    await page.click('#saveDonation');

    await expect.poll(() => api.writesTo('Donations').length).toBe(3);
    const w = api.writesTo('Donations');
    expect(w[0]).toEqual({ range: 'Donations!A6:H6', values: [[5, YEAR, 'External Devotee', 'Esha Mitra', '', '', 7000, 2500]] });
    // Dates cross as plain YYYY-MM-DD strings; the sheet parses them as that day.
    expect(w[1]).toEqual({ range: 'Donations!J6:K6', values: [[todayISO(), 'UPI']] });
    expect(w[2]).toEqual({ range: 'Donations!M6', values: [['paid at the pandal']] });

    // Never the formula columns: Balance Due (I), Status (L), direct (N), total (O).
    for (const x of w) expect(x.range).not.toMatch(/![IlLNO]\d/);
  });

  test('every payment is also logged as its own row', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'donations');
    await page.click('#fabBtn');
    await page.fill('#f-donorName', 'Esha Mitra');
    await page.fill('#f-received', '2500');
    await page.selectOption('#f-mode', 'UPI');
    await page.click('#saveDonation');

    await expect.poll(() => api.writesTo('Payments Log').length).toBe(1);
    const [w] = api.writesTo('Payments Log');
    expect(w.range).toBe("'Payments Log'!A4"); // header + 2 payments already there
    const row = w.values[0];
    expect(row[0]).toBe(`PAY-${YEAR}-0003`);
    expect(row.slice(1, 8)).toEqual([todayISO(), YEAR, 'Esha Mitra', 'Internal Volunteer', 2500, 'UPI', 'Payment']);
    expect(row[8]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/); // Recorded At, on the sheet's own clock
  });

  test('a pledge with nothing received writes no date and no log entry', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'donations');
    await page.click('#fabBtn');
    await page.fill('#f-donorName', 'Farhan Khan');
    await page.fill('#f-committed', '5000');
    await page.fill('#f-received', '0');
    await page.click('#saveDonation');

    await expect.poll(() => api.writesTo('Donations').length).toBe(3);
    expect(api.writesTo('Donations')[1].values[0][0]).toBe(''); // no payment date
    expect(api.writesTo('Payments Log')).toHaveLength(0);
  });

  test('an existing donor is merged, not duplicated', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'donations');
    await page.click('#fabBtn');
    await page.fill('#f-donorName', '  alice sen  '); // case and spacing must not matter
    await expect(page.locator('#donorMatchHint')).toContainText('Existing pledge found');
    await expect(page.locator('#receivedLabel')).toHaveText('Payment now (₹)');
    await page.fill('#f-received', '1500');
    await page.fill('#f-notes', 'second instalment');

    const dialog = new Promise((resolve) => page.once('dialog', (d) => { resolve(d.message()); d.accept(); }));
    await page.click('#saveDonation');
    const msg = await dialog;
    expect(msg).toContain('₹1,500');
    expect(msg).toContain('Alice Sen');
    expect(msg).toContain('₹11,500'); // 10,000 already + 1,500

    const w = api.writesTo('Donations');
    // Row 2 is Alice. Received ADDS; committed is unchanged (10,000 stays); notes append.
    expect(w[0]).toEqual({ range: 'Donations!C2:H2', values: [['Internal Volunteer', 'Alice Sen', 'A', '101', 10000, 11500]] });
    expect(w[2]).toEqual({ range: 'Donations!M2', values: [['second instalment']] });
    expect(api.cells('Donations').filter((r) => r[3] === 'Alice Sen')).toHaveLength(1);
    expect(api.writesTo('Payments Log')[0].values[0].slice(3, 6)).toEqual(['Alice Sen', 'Internal Volunteer', 1500]);
  });

  test('a pledge increase is taken, a decrease is not', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'donations');
    await page.click('#fabBtn');
    await page.fill('#f-donorName', 'Bimal Roy');
    await page.fill('#f-committed', '3000'); // lower than the 5,000 pledged
    await page.fill('#f-received', '0');
    page.once('dialog', (d) => d.accept());
    await page.click('#saveDonation');
    await expect.poll(() => api.writesTo('Donations').length).toBe(3);
    expect(api.writesTo('Donations')[0].values[0][4]).toBe(5000);
  });

  test('editing logs only the CHANGE in received, as a payment', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'donations');
    await page.locator('#view-donations .list-row', { hasText: 'Chitra Devi' }).click();
    // Offers the bank/cash figure (0), not the 15,000 she paid a vendor directly.
    await expect(page.locator('#f-received')).toHaveValue('0');
    await page.fill('#f-received', '4000');
    await page.click('#saveDonation');

    await expect.poll(() => api.writesTo('Payments Log').length).toBe(1);
    expect(api.writesTo('Donations')[0].range).toBe('Donations!C4:H4');
    expect(api.writesTo('Donations')[0].values[0][5]).toBe(4000);
    const row = api.writesTo('Payments Log')[0].values[0];
    expect(row.slice(5, 8)).toEqual([4000, '', 'Payment']);
  });

  test('editing down logs a correction, not a payment', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'donations');
    await page.locator('#view-donations .list-row', { hasText: 'Bimal Roy' }).click(); // 2,000 received
    await page.fill('#f-received', '1200');
    await page.click('#saveDonation');
    await expect.poll(() => api.writesTo('Payments Log').length).toBe(1);
    const row = api.writesTo('Payments Log')[0].values[0];
    expect(row[5]).toBe(-800);
    expect(row[7]).toBe('Adjustment');
  });

  test('deleting asks first, clears only input cells, and reverses the payment in its own mode', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'donations');
    await page.locator('#view-donations .list-row', { hasText: 'Alice Sen' }).click();

    page.once('dialog', (d) => d.dismiss());
    await page.click('#deleteDonation');
    await page.waitForTimeout(300);
    expect(api.clears).toHaveLength(0);

    page.once('dialog', (d) => d.accept());
    await page.click('#deleteDonation');
    await expect.poll(() => api.clears.length).toBe(3);
    expect(api.clears).toEqual(['Donations!A2:H2', 'Donations!J2:K2', 'Donations!M2']);

    // Alice paid 10,000 in CASH, so the reversal is -10,000 in cash — otherwise
    // the cash-in-hand figure would be left wrong.
    const row = api.writesTo('Payments Log')[0].values[0];
    expect(row.slice(5, 8)).toEqual([-10000, 'Cash', 'Adjustment']);
  });

  test('creating the Payments Log seeds it from what donors already paid', async ({ page }) => {
    const api = await openUnlocked(page);
    delete api.sheets['Payments Log']; // a workbook from before the log existed
    await tab(page, 'donations');
    await page.click('#fabBtn');
    await page.fill('#f-donorName', 'Esha Mitra');
    await page.fill('#f-received', '500');
    await page.click('#saveDonation');

    await expect.poll(() => api.writesTo('Payments Log').length).toBeGreaterThan(1);
    expect(api.structure.some((r) => r.addSheet && r.addSheet.properties.title === 'Payments Log')).toBe(true);
    const log = api.cells('Payments Log');
    expect(log[0][0]).toBe('Payment ID');
    // Seeded BEFORE the new payment: Alice 10,000 and Bimal 2,000 (Chitra paid a
    // vendor directly, so nothing went through the bank or cash), then Esha.
    const kinds = log.slice(1).map((r) => [r[3], r[5], r[7]]);
    expect(kinds).toEqual([['Alice Sen', 10000, 'Backfill'], ['Bimal Roy', 2000, 'Backfill'], ['Esha Mitra', 500, 'Payment']]);
  });
});

test.describe('expense form', () => {
  test('an expense goes in the first blank row of Expenses', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'expenses');
    await page.click('#fabBtn');
    await page.selectOption('#f-ecat', 'Pandal');
    await page.fill('#f-vendor', 'Light House');
    await page.fill('#f-amount', '3200');
    await page.selectOption('#f-stage', 'Partial Payment');
    await page.selectOption('#f-emode', 'Cash');
    await page.click('#saveExpense');

    await expect.poll(() => api.writesTo('Expenses').length).toBe(1);
    expect(api.writesTo('Expenses')[0]).toEqual({
      range: 'Expenses!A5:K5',
      values: [[todayISO(), YEAR, 'Pandal', 'Light House', 'Partial Payment', 3200, 'Cash', '', 'Bank Account', '', '']],
    });
  });

  test('"Direct Donor Payment" reveals the donor field and records the donor', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'expenses');
    await page.click('#fabBtn');
    await expect(page.locator('#donorField')).toHaveClass(/hidden/);
    await page.click('[data-funded="Direct Donor Payment"]');
    await expect(page.locator('#donorField')).not.toHaveClass(/hidden/);
    await page.selectOption('#f-ecat', 'Idol');
    await page.fill('#f-amount', '9000');
    await page.fill('#f-edonor', 'Chitra Devi');
    await page.click('#saveExpense');

    await expect.poll(() => api.writesTo('Expenses').length).toBe(1);
    const row = api.writesTo('Expenses')[0].values[0];
    expect(row[8]).toBe('Direct Donor Payment');
    expect(row[9]).toBe('Chitra Devi');
    expect(row[5]).toBe(9000);
  });

  test('editing and deleting address the right row', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'expenses');
    await page.locator('#view-expenses .list-row', { hasText: 'Dhaki Group' }).click(); // row 3
    await page.fill('#f-amount', '4500');
    await page.click('#saveExpense');
    await expect.poll(() => api.writesTo('Expenses').length).toBe(1);
    expect(api.writesTo('Expenses')[0].range).toBe('Expenses!A3:K3');
    expect(api.writesTo('Expenses')[0].values[0][5]).toBe(4500);

    await page.locator('#view-expenses .list-row', { hasText: 'Dhaki Group' }).click();
    page.once('dialog', (d) => d.accept());
    await page.click('#deleteExpense');
    await expect.poll(() => api.clears.length).toBe(1);
    expect(api.clears[0]).toBe('Expenses!A3:K3');
  });

  test('a category and an amount are required', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'expenses');
    await page.click('#fabBtn');
    page.once('dialog', (d) => d.accept());
    await page.click('#saveExpense');
    await page.waitForTimeout(200);
    expect(api.writesTo('Expenses')).toHaveLength(0);
  });
});

test.describe('after a save', () => {
  test('the dashboard re-reads the sheet, so the new figures show', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'expenses');
    await page.click('#fabBtn');
    await page.selectOption('#f-ecat', 'Pandal');
    await page.fill('#f-amount', '1000');
    await page.click('#saveExpense');
    // 12,000 carried + 27,000 in - (27,000 + 1,000) out — computed from the real write.
    await tab(page, 'dashboard');
    await expect(page.locator('.d-hero-amt')).toHaveText('₹11,000');
    expect(api.cells('Expenses')).toHaveLength(5);
  });

  test('a failed save says so and leaves the form open, writing nothing', async ({ page }) => {
    const api = await openUnlocked(page);
    await tab(page, 'expenses');
    await page.click('#fabBtn');
    await page.selectOption('#f-ecat', 'Pandal');
    await page.fill('#f-amount', '1000');
    api.setMode('forbidden');
    const dialog = new Promise((resolve) => page.once('dialog', (d) => { resolve(d.message()); d.accept(); }));
    await page.click('#saveExpense');
    expect(await dialog).toContain('Could not save');
    await expect(page.locator('#saveExpense')).toBeEnabled();
    expect(api.writesTo('Expenses')).toHaveLength(0);
  });
});
