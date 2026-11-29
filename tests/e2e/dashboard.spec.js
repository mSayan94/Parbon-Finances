/**
 * The dashboard is the whole point of the app, and every number on it is a
 * business rule. These assertions are the regression net for the rules listed
 * in fixtures.js — if the migration to fetch quietly changed how a figure is
 * derived, one of these fails with a wrong rupee amount.
 */
import { test, expect } from '@playwright/test';
import { openUnlocked, EXPECTED, makeData } from './fixtures.js';

/** The value next to a labelled figure, e.g. cell('.d-trio', 'Collected'). */
function cell(page, group, label) {
  return page.locator(`${group} > div`).filter({ hasText: label }).locator('.d-v');
}

test.describe('dashboard figures', () => {
  test.beforeEach(async ({ page }) => {
    await openUnlocked(page);
  });

  test('available fund balance is carried forward + collected − spent', async ({ page }) => {
    await expect(page.locator('.d-hero-amt')).toHaveText(EXPECTED.balance);
    await expect(page.locator('.d-hero-sub')).toContainText('carried forward');
  });

  test('in bank and cash in hand add up to the balance', async ({ page }) => {
    const split = page.locator('.d-split > div');
    await expect(split.filter({ hasText: 'In Bank' }).locator('.v')).toHaveText(EXPECTED.bank);
    await expect(split.filter({ hasText: 'Cash in hand' }).locator('.v')).toHaveText(EXPECTED.cash);

    // The two halves must reconcile to the hero figure exactly — the one
    // invariant the treasurer actually checks against the bank statement.
    const toNum = async (loc) => Number((await loc.innerText()).replace(/[^0-9-]/g, ''));
    const bank = await toNum(split.filter({ hasText: 'In Bank' }).locator('.v'));
    const cash = await toNum(split.filter({ hasText: 'Cash in hand' }).locator('.v'));
    const balance = await toNum(page.locator('.d-hero-amt'));
    expect(bank + cash).toBe(balance);
  });

  test('pledged, collected and yet-to-collect are the net figures', async ({ page }) => {
    await expect(cell(page, '.d-trio', 'Total Pledged')).toHaveText(EXPECTED.pledged);
    await expect(cell(page, '.d-trio', 'Collected')).toHaveText(EXPECTED.collected);
    await expect(cell(page, '.d-trio', 'Yet to Collect')).toHaveText(EXPECTED.pending);
    await expect(page.locator('.d-pill.pos').first()).toHaveText(EXPECTED.pctCollected);
  });

  test('budget shows approved, spent and remaining, with spent matching the hero', async ({ page }) => {
    await expect(page.locator('.d-bud-total')).toHaveText(EXPECTED.budget);
    await expect(page.locator('.d-ring-hole b')).toHaveText(EXPECTED.pctUtil);
    await expect(cell(page, '.d-duo', 'Spent')).toHaveText(EXPECTED.spent);
    await expect(cell(page, '.d-duo', 'Remaining')).toHaveText(EXPECTED.remaining);
  });

  test('a donation paid straight to a vendor counts as collected', async ({ page }) => {
    // Chitra paid the idol maker 15,000 directly. It is in "collected" and in
    // "spent", and in neither cash nor bank — exactly as the Bank Ledger has it.
    const legend = page.locator('.d-legend > div');
    await expect(legend.filter({ hasText: 'Sponsorship' }).locator('.d-lamt')).toHaveText('₹15,000');
    await expect(legend.filter({ hasText: 'Internal Volunteer' }).locator('.d-lamt')).toHaveText('₹10,000');
    await expect(legend.filter({ hasText: 'External Devotee' }).locator('.d-lamt')).toHaveText('₹2,000');
  });

  test("today's card shows both sides and nets them off", async ({ page }) => {
    await expect(page.locator('.t-top .d-pill')).toHaveText(EXPECTED.todayNet);
    await expect(page.locator('.t-sec[data-sec="don"] .t-sum')).toHaveText(EXPECTED.todayIn);
    await expect(page.locator('.t-sec[data-sec="exp"] .t-sum')).toHaveText(EXPECTED.todayOut);
  });

  test("a donor-paid-vendor item appears in both of today's lists", async ({ page }) => {
    const don = page.locator('.t-sec[data-sec="don"]');
    const exp = page.locator('.t-sec[data-sec="exp"]');
    await expect(don.getByText('Chitra Devi')).toBeVisible();
    await expect(exp.getByText('Kumartuli Studio')).toBeVisible();
  });

  test("today's sections collapse, remember it, and still show their subtotal", async ({ page }) => {
    const don = page.locator('.t-sec[data-sec="don"]');
    await expect(don).toHaveAttribute('data-open', '1');
    await don.locator('.t-head').click();
    await expect(don).toHaveAttribute('data-open', '0');
    await expect(don.locator('.t-sum')).toHaveText(EXPECTED.todayIn); // subtotal survives collapsing

    await page.reload();
    await expect(page.locator('.d-hero-amt')).toBeVisible();
    await expect(page.locator('.t-sec[data-sec="don"]')).toHaveAttribute('data-open', '0');
  });
});

test.describe('dashboard edge cases', () => {
  test('an empty sheet renders without numbers going wrong', async ({ page }) => {
    await openUnlocked(page, {
      data: { donations: [], expenses: [], categories: [], openingBalance: 0, receiptsCash: 0, payments: [] },
    });
    await expect(page.locator('.d-hero-amt')).toHaveText('₹0');
    await expect(page.locator('.d-hero-sub')).toContainText('Collected minus spent');
    await expect(page.locator('.d-empty')).toContainText('No donations recorded yet');
    await expect(page.locator('.t-sec[data-sec="don"] .t-empty')).toContainText('No donations recorded today');
  });

  test('going over budget shows a negative remaining', async ({ page }) => {
    const data = makeData();
    data.categories = [{ name: 'Pandal', budgetAmount: 10000, actualSpent: 8000 }];
    await openUnlocked(page, { data });
    // budget 10,000 against 27,000 spent
    await expect(cell(page, '.d-duo', 'Remaining')).toHaveText('-₹17,000');
    await expect(page.locator('.d-ring-hole b')).toHaveText('270%');
  });

  test('a pledge with nothing received is still visible under every time window', async ({ page }) => {
    await openUnlocked(page);
    await page.locator('.tab[data-tab="donations"]').click();
    await page.locator('.chip[data-donfilter="pending"]').click();
    // Scoped to the donations view: every tab stays in the DOM, so a bare
    // .list-row would also count the rows sitting in the hidden Expenses view.
    const rows = page.locator('#view-donations .list-row');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('Dipak Ghosh');
  });

  test('initials skip "&" so a joint name reads correctly', async ({ page }) => {
    const data = makeData();
    data.donations[0].donorName = 'Tithi & Souvik';
    data.payments[0].donorName = 'Tithi & Souvik';
    await openUnlocked(page, { data });
    await expect(page.locator('.t-sec[data-sec="don"] .t-av').first()).toHaveText('TS');
  });
});
