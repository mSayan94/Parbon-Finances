import { expect, test, type Page } from '@playwright/test';
import { mock, USER_ID, type Call } from './helpers';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89]);
const FULL = ['totals.read', 'report.read', 'expense.approve', 'expense.submit', 'donation.record', 'money.read_all', 'donor.read', 'sponsorship.record'];
const VOLUNTEER = ['totals.read', 'expense.submit', 'donation.record', 'donor.read', 'proof.upload'];
const READONLY = ['totals.read', 'report.read', 'money.read_all'];
const phoneOnly = (info: { project: { name: string } }) => test.skip(!info.project.name.startsWith('phone'), 'the bottom bar is for phones');
const openMenu = (page: Page) => page.getByRole('button', { name: 'More screens and settings' }).click();

test('phones: an 80 px bottom bar with four tabs and a count on Approvals', async ({ page }, info) => {
  phoneOnly(info); await mock(page, FULL); await page.goto('/home/'); const bar = page.locator('nav[aria-label="Main"]:visible');
  await expect(bar.getByRole('link')).toHaveCount(4); await expect(bar.getByRole('button', { name: 'More screens and settings' })).toBeVisible(); // More sits at the bottom, not in the header expect((await bar.boundingBox())!.height).toBeGreaterThanOrEqual(79);
  await expect(bar.getByRole('link', { name: /Approvals/ })).toContainText('2'); await expect(bar.getByRole('link', { name: /Home/ })).toHaveAttribute('aria-current', 'page');
  await bar.getByRole('link', { name: /Money In & Out/ }).click(); await expect(page.getByRole('heading', { name: 'Money in and out' })).toBeVisible();
  await expect(bar.getByRole('link', { name: /Money In & Out/ })).toHaveAttribute('aria-current', 'page');
});

test('desktop: a pill navigation under the hero card, no bottom bar', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('phone'), 'desktop only'); await mock(page, FULL); await page.goto('/home/');
  const nav = page.locator('nav[aria-label="Main"]:visible'); await expect(nav.getByRole('link')).toHaveCount(4);
  await nav.getByRole('link', { name: /Events & Funds/ }).click(); await expect(page.getByText('Two different things.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Search' })).toBeVisible();
});

test('hero: the actual balance in the display face, the split, and four tiles for an approver', async ({ page }) => {
  await mock(page, FULL); await page.goto('/home/'); await expect(page.getByLabel('Actual money $500.00')).toBeVisible();
  for (const n of ['Receive', 'Expense', 'Pledge', 'Analytics & Ledger']) await expect(page.getByText(n, { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Approvals, 2 waiting/ })).toBeVisible(); // the role-gated bell
});

test('a volunteer gets a plain-English cash advance home and no approvals', async ({ page }) => {
  await mock(page, VOLUNTEER); await page.goto('/home/'); await expect(page.getByLabel('Actual money $500.00')).toBeVisible();
  await expect(page.getByRole('link', { name: /Approvals/ })).toHaveCount(0); await expect(page.getByText('Pledge', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /^(Cash in|Receive)$/ }).click(); const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('radio', { name: 'Log expense' })).toBeVisible(); await expect(dlg.getByRole('radio', { name: 'Cash receipt' })).toBeVisible(); await expect(dlg.getByRole('radio', { name: 'Pledge' })).toHaveCount(0);
});

test('a read-only member sees the transparency view and cannot log anything', async ({ page }) => {
  await mock(page, READONLY); await page.goto('/home/'); await expect(page.getByText('Verified transparency summary')).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Cash in|Receive|Expense|Log bill)$/ })).toHaveCount(0); await expect(page.getByText('Read only').first()).toBeVisible();
});

test('quick log: a volunteer expense paid from committee funds is a direct vendor payment, sent with its bill and payment mode', async ({ page }) => {
  const calls: Call[] = []; const uploads: string[] = [];
  await mock(page, VOLUNTEER, calls, uploads); await page.goto('/home/'); await page.getByRole('button', { name: 'Cash in', exact: true }).click(); const dlg = page.getByRole('dialog');
  await dlg.getByRole('radio', { name: 'Log expense' }).click(); await expect(dlg.getByRole('radio', { name: /Committee funds/ })).not.toBeChecked(); // nothing is chosen for them
  await dlg.locator('label', { hasText: /Committee funds/ }).click();
  await dlg.getByRole('button', { name: /^Add \$500/ }).click(); await dlg.getByRole('button', { name: /^Add \$500/ }).click(); await expect(dlg.getByLabel('Bill amount')).toHaveValue('1000'); // the + step comes from settings
  await dlg.getByLabel(/What is it for/).fill('Lights'); await dlg.getByRole('button', { name: 'Vendor or shop' }).click(); await dlg.getByRole('option', { name: 'Vendor One' }).click(); await dlg.getByLabel(/Bill or invoice number/).fill('INV-9');
  await dlg.getByRole('button', { name: 'Event One' }).click(); await dlg.getByRole('button', { name: 'Decor' }).click(); await dlg.getByRole('button', { name: 'Flowers' }).click();
  await dlg.getByRole('switch', { name: 'Unplanned expense' }).click(); await expect(dlg.getByLabel(/Why was it not planned/)).toBeVisible();
  await dlg.getByRole('button', { name: 'Save', exact: true }).click(); await expect(dlg.getByText('Say why it was not planned')).toBeVisible(); expect(calls.some((c) => c.fn === 'submit_expense')).toBe(false); // nothing sent while incomplete
  await dlg.getByLabel(/Why was it not planned/).fill('Storm'); await dlg.locator('input[type=file]').setInputFiles({ name: 'bill.png', mimeType: 'image/png', buffer: PNG });
  await dlg.getByRole('button', { name: 'Save', exact: true }).click(); await expect(dlg.getByText('Choose the payment mode')).toBeVisible(); expect(calls.some((c) => c.fn === 'record_d2v_expense')).toBe(false);
  await dlg.getByRole('button', { name: 'Payment mode' }).click(); await dlg.getByRole('option', { name: 'Mode One' }).click(); await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').getByText(/paid from committee funds and recorded/)).toBeVisible();
  expect(uploads.length).toBe(1); const sub = calls.find((c) => c.fn === 'record_d2v_expense')!.body; expect(sub.p_bill_amount).toBe(1000); expect(sub.p_pay_amount).toBe(1000); expect(sub.p_mode_id).toBe('m1'); expect(sub.p_unplanned_reason).toBe('Storm');
  expect(calls.some((c) => c.fn === 'submit_reimbursement' || c.fn === 'submit_expense')).toBe(false);
});

test('quick log: a promise needs no proof, is against the open event, and is saved through create_commitment', async ({ page }) => {
  const calls: Call[] = []; await mock(page, FULL, calls); await page.goto('/home/'); await page.getByRole('button', { name: 'Receive', exact: true }).click(); const dlg = page.getByRole('dialog');
  await dlg.getByRole('radio', { name: 'Pledge' }).click(); await dlg.getByLabel('Amount promised').fill('700'); await dlg.getByRole('button', { name: 'Donor' }).click(); await dlg.getByRole('option', { name: 'Donor One' }).click();
  await dlg.getByRole('button', { name: 'Record promise' }).click(); await expect.poll(() => calls.find((c) => c.fn === 'create_commitment')?.body.p_committed).toBe(700); expect(calls.find((c) => c.fn === 'create_commitment')?.body.p_event_id).toBe('ev1');
});

test('quick log sheet closes with Escape and the beginner guide shows the organisation\'s own figures', async ({ page }) => {
  await mock(page, FULL); await page.goto('/home/'); await page.getByRole('button', { name: 'Receive', exact: true }).click(); await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Beginner guide' }).click(); await expect(page.getByRole('dialog').getByText('$500.00 is what is really in your bank and cash accounts')).toBeVisible();
});

test('money in and out: category bars on a scale, a donut that switches, and a searchable ledger', async ({ page }) => {
  await mock(page, FULL); await page.goto('/ledger/'); await expect(page.getByRole('heading', { name: 'Money in and out' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Category One: / })).toBeVisible();
  await expect(page.getByRole('img', { name: /Total spent/ })).toBeVisible(); await page.getByRole('radio', { name: 'Income sources' }).click(); await expect(page.getByRole('img', { name: /Total income/ })).toBeVisible();
  await expect(page.getByText('Expected contributions')).toBeVisible(); await expect(page.getByText('Approved unpaid bills')).toBeVisible();
  await expect(page.getByText('Ledger (3)')).toBeVisible(); await page.getByLabel('Search donor, vendor or item').fill('Donor'); await expect(page.getByText('Ledger (1)')).toBeVisible();
  await page.getByRole('button', { name: 'Expenses', exact: true }).click(); await expect(page.getByText('No matching entries.')).toBeVisible();
});

test('people: disabled and removed people are hidden until asked for, from a dropdown with two checkboxes', async ({ page }) => {
  await mock(page, ['users.manage', 'totals.read']);
  const rows = [{ id: USER_ID, full_name: 'Tester', email: 't@example.test', status: 'active' }, { id: 'u2', full_name: 'Paused Person', email: 'p@example.test', status: 'disabled' },
    { id: 'u3', full_name: 'Gone Person', email: 'g@example.test', status: 'disabled' }];   // u2 still holds a role (disabled); u3 holds none (removed)
  await page.route('**/rest/v1/profiles*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }));
  await page.goto('/people/');
  await expect(page.getByText('Tester', { exact: true })).toBeVisible();
  await expect(page.getByText('Paused Person')).toHaveCount(0); await expect(page.getByText('Gone Person')).toHaveCount(0);
  await page.getByRole('button', { name: /^Show/ }).click();
  await page.getByRole('checkbox', { name: 'Show disabled' }).check();
  await expect(page.getByText('Paused Person')).toBeVisible(); await expect(page.getByText('Gone Person')).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Show removed' }).check();
  await expect(page.getByText('Gone Person')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Show disabled' }).uncheck();
  await expect(page.getByText('Paused Person')).toHaveCount(0); await expect(page.getByText('Gone Person')).toBeVisible();
});

test('a screen without the hero card fades the header art into the page colour with a gradient, with no hard edge', async ({ page }) => {
  await mock(page, FULL); await page.goto('/admin/');
  const art = (await page.locator('[data-header-art]').boundingBox())!; const join = page.locator('[data-header-join]'); await expect(join).toBeVisible(); const j = (await join.boundingBox())!;
  expect(Math.round(j.y)).toBeLessThanOrEqual(Math.round(art.y + art.height) + 1); expect(Math.round(j.x)).toBe(0); expect(Math.round(j.width)).toBe(Math.round(art.width));
  const g = await join.evaluate((e) => getComputedStyle(e).backgroundImage); expect(g).toContain('linear-gradient');
  const oat = await page.locator('[data-header-art] svg').first().evaluate((e) => getComputedStyle(e.querySelector('path')!).fill);
  const page_bg = await page.locator('main').evaluate((e) => getComputedStyle(e.parentElement!.parentElement!).backgroundColor);
  expect(g.indexOf(oat)).toBeGreaterThan(-1); expect(g.lastIndexOf(page_bg)).toBeGreaterThan(g.indexOf(oat));   // starts as the art's colour, ends as the page's
  if ((page.viewportSize()?.width ?? 0) < 768) { const h = (await page.locator('main h1, main h2').first().boundingBox())!; expect(h.y).toBeLessThan(j.y + j.height); } // on a phone the heading starts on the gradient, not below it
});

test('short buttons are tall enough for their corners to read as rounded rectangles', async ({ page }) => {
  await mock(page, FULL); await page.goto('/ledger/');
  const more = page.getByRole('button', { name: /Show all \d+ categories/ });
  if (await more.count()) expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await page.goto('/home/');
  for (const name of ['Share']) { const b = page.getByRole('button', { name }).first(); if (await b.count()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40); }
});

test('events and funds: budgets are explained apart from the real accounts', async ({ page }) => {
  await mock(page, FULL); await page.goto('/events/'); await expect(page.getByText('Two different things.')).toBeVisible();
  await expect(page.getByText('Bank and cash accounts', { exact: true })).toBeVisible(); await expect(page.getByText('Account One')).toBeVisible(); await expect(page.getByText('Total real money')).toBeVisible();
});

test('approvals: only approvers get the page, with the queue and the policy, and no people list', async ({ page }) => {
  await mock(page, FULL); await page.goto('/approvals/'); await expect(page.getByText('Someone else expense')).toBeVisible(); await expect(page.getByText('Own expense')).toHaveCount(0); // never your own
  await expect(page.getByText('How approval works here')).toBeVisible(); await expect(page.getByText('People and roles')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reject' })).toBeVisible(); await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible();
});

test('approvals page refuses people who cannot approve', async ({ page }) => {
  await mock(page, VOLUNTEER); await page.goto('/approvals/'); await expect(page.getByText('This page is for the people who approve spending.')).toBeVisible();
});

test('theme: Light, Dark and Automatic from the menu, remembered, and really dark', async ({ page }) => {
  await mock(page, FULL); await page.emulateMedia({ colorScheme: 'light' }); await page.goto('/home/'); await expect(page.getByText('Income received')).toBeVisible();
  const html = page.locator('html'); await openMenu(page); const dlg = page.getByRole('dialog');
  await expect(html).not.toHaveAttribute('data-theme', /.+/);
  await dlg.getByRole('radio', { name: 'Dark' }).click(); await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(21, 19, 16)');
  await page.reload(); await expect(html).toHaveAttribute('data-theme', 'dark'); // remembered, with no flash of the wrong colours
  await openMenu(page); await page.getByRole('dialog').getByRole('radio', { name: 'Automatic' }).click(); await expect(html).not.toHaveAttribute('data-theme', /.+/);
});

test('the menu reaches the screens that keep their earlier design', async ({ page }) => {
  await mock(page, FULL); await page.goto('/home/'); await openMenu(page); await page.getByRole('dialog').getByRole('link', { name: 'Collections' }).click(); await expect(page).toHaveURL(/\/receipts\//);
  await expect(page.getByRole('heading', { name: 'Collections' })).toBeVisible(); await expect(page.locator('nav[aria-label="Main"]:visible').getByRole('link', { name: /Home/ })).toBeVisible();
});

test('desktop preview: one dropdown holds the layout, and the mobile app frame is 390 px wide with its own status bar and bottom bar', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('phone'), 'the switch is for wide screens'); await mock(page, [...FULL, 'users.manage']); await page.goto('/home/');
  await page.getByRole('button', { name: 'View as' }).click(); await page.getByRole('option', { name: /Me · Mobile app/ }).click(); await expect(page.getByText('PWA', { exact: true })).toBeVisible();
  expect(Math.round((await page.locator('.phone-frame').boundingBox())!.width)).toBe(390);
  await expect(page.locator('nav[aria-label="Main"]:visible')).toHaveCount(1);
  await page.getByRole('button', { name: 'View as' }).click(); await page.getByRole('option', { name: /Me · Desktop view/ }).click(); await expect(page.locator('.phone-frame')).toHaveCount(0);
});

test('share: the dashboard is saved as a PNG, with the Share button itself left out of the picture', async ({ page }) => {
  await mock(page, FULL); await page.addInitScript(() => { Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }); });
  await page.goto('/home/'); await expect(page.getByText('Income received')).toBeVisible(); await expect(page.locator('[data-no-capture]')).toHaveCount(1);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByRole('button', { name: 'Share' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/\.png$/); expect(dl.suggestedFilename()).toContain('Test-Org');
});

test('view as: an admin previews another user read-only, and can exit', async ({ page }) => {
  await mock(page, [...FULL, 'users.manage']); await page.goto('/account/');
  await page.getByRole('button', { name: 'View as Other Person' }).click();
  await expect(page.getByRole('status')).toContainText(/Viewing as Other Person \((Treasurer|Volunteer|Member \/ Auditor)\) · read only/);
  await page.goto('/home/'); await expect(page.getByRole('status')).toBeVisible(); // survives moving around and reloading
  await expect(page.getByRole('link', { name: /Approvals/ })).toHaveCount(0); // that user cannot approve
  await page.getByRole('button', { name: 'Exit' }).click(); await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.locator('nav[aria-label="Main"]:visible').getByRole('link', { name: /Approvals/ })).toBeVisible();
});

test('view as: one dropdown switches roles, for the person named in settings only', async ({ page }) => {
  await mock(page, [...FULL, 'users.manage']); await page.goto('/home/');
  await page.getByRole('button', { name: 'View as' }).click(); await page.getByRole('option', { name: /(Treasurer|Volunteer|Member \/ Auditor) · Desktop view/ }).first().click(); await expect(page.getByRole('status')).toContainText('read only');
  await page.getByRole('button', { name: 'View as' }).click(); await page.getByRole('option', { name: /Me · Desktop view/ }).click(); await expect(page.getByRole('status')).toHaveCount(0);
});

test('view as: switched off by the flag, nobody sees the controls', async ({ page }) => {
  await mock(page, [...FULL, 'users.manage']);
  await page.route('**/rest/v1/settings*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ key: 'org.name', value: 'Test Org' }, { key: 'currency.code', value: 'USD' }, { key: 'number.grouping', value: 'en-US' }, { key: 'timezone', value: 'UTC' }, { key: 'ui.role_preview', value: 0 }, { key: 'ui.role_preview_user', value: USER_ID }]) }));
  await page.goto('/home/'); await expect(page.getByText('Income received')).toBeVisible();
  await expect(page.getByRole('button', { name: 'View as' })).toHaveCount(0);
});

test('view as: people who may not manage users never see the picker', async ({ page }) => {
  await mock(page, FULL); await page.goto('/account/'); await expect(page.getByText('This phone')).toBeVisible();
  await expect(page.getByText('View as another user')).toHaveCount(0); await expect(page.getByRole('button', { name: 'View as' })).toHaveCount(0);
});

// ---- Round 3: edge to edge, phone-safe, rounded controls ----
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth);

test('no screen is wider than the screen, on every size, even after Show all', async ({ page }) => {
  await mock(page, FULL);
  for (const p of ['/home/', '/ledger/', '/events/', '/approvals/']) { await page.goto(p); await expect(page.locator('main')).toBeVisible(); await page.waitForTimeout(250); expect(await noOverflow(page), p).toBe(true); }
  await page.goto('/ledger/'); const more = page.getByRole('button', { name: /Show all \d+ categories/ });
  if (await more.count()) { await more.click(); await page.waitForTimeout(300); expect(await noOverflow(page), 'after show all').toBe(true); }
  await page.getByRole('button', { name: 'Receive', exact: true }).click(); await expect(page.getByRole('dialog')).toBeVisible(); expect(await noOverflow(page), 'quick log').toBe(true);
});

test('the category chart fits its card, shows about five columns on a phone and never widens the page', async ({ page }, info) => {
  await mock(page, FULL); await page.goto('/ledger/'); const strip = page.getByTestId('category-strip'); await expect(strip).toBeVisible();
  const card = await strip.locator('xpath=ancestor::section[1]').boundingBox(); const box = (await strip.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(card!.width); expect(box.x).toBeGreaterThanOrEqual(card!.x);
  const cols = await strip.locator('[data-col]').count(); expect(cols).toBeGreaterThan(0);
  const first = (await strip.locator('[data-col]').first().boundingBox())!; expect(first.width).toBeLessThanOrEqual(box.width); if (info.project.name.startsWith('phone') && cols > 5) { expect(first.width).toBeGreaterThan(box.width / 12); expect(first.width).toBeLessThan(box.width / 4); } // with few categories the columns fill the width; with many, about five show
  const sel = strip.locator('[aria-pressed="true"]'); await expect(sel).toHaveCount(1); await sel.focus(); await page.keyboard.press('ArrowRight');
});

test('the header art reaches both edges of the screen and joins the hero card with no step', async ({ page }) => {
  await mock(page, FULL); await page.goto('/home/'); const art = page.locator('[data-header-art]'); await expect(art).toBeVisible();
  const vw = page.viewportSize()!.width; const b = (await art.boundingBox())!; expect(Math.round(b.x)).toBe(0); expect(Math.round(b.x + b.width)).toBe(vw);
  const svgs = art.locator('svg:visible'); const n = await svgs.count(); expect(n).toBe(vw >= 1412 ? 3 : vw > 706 ? 2 : 1); // phones: your shape alone; wider: shape, filler, mirror
  const l = (await svgs.nth(0).boundingBox())!; const r = (await svgs.nth(n - 1).boundingBox())!; expect(Math.round(l.x)).toBe(0); expect(Math.round(r.x + r.width)).toBe(vw);
  if (vw >= 1412) { const mid = (await svgs.nth(1).boundingBox())!; expect(mid.width).toBeGreaterThan(100); expect(Math.round(l.height)).toBe(238); } if (vw <= 706) expect(Math.round(l.width)).toBe(vw); // wide screens keep the shapes at full size and fill the middle
});

test('the logo box is 128 px and every tappable control is a rounded rectangle, not a circle', async ({ page }) => {
  await mock(page, FULL); await page.goto('/home/'); const logo = (await page.getByRole('img', { name: 'Test Org' }).first().boundingBox())!; expect(Math.round(logo.width)).toBe(128); expect(Math.round(logo.height)).toBe(128);
  const bad = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, a[href], [role="button"], [role="radio"], [role="tab"]')].filter((el) => { const r = el.getBoundingClientRect(); if (!r.width || !r.height || el.closest('[aria-hidden="true"]')) return false; const bl = parseFloat(getComputedStyle(el).borderTopLeftRadius); return r.height > 0 && bl >= Math.min(r.width, r.height) / 2 - 0.5 && Math.min(r.width, r.height) < 80 && !el.matches('[role="switch"]'); }).map((el) => (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)));
  expect(bad).toEqual([]);
});

test('a popover dropdown stays inside the screen and never widens the page, even when its button is at the far edge', async ({ page }) => {
  await mock(page, FULL); await page.goto('/home/');
  const trigger = page.getByRole('button', { name: 'Year' });
  await expect(trigger).toBeVisible();
  const before = await page.evaluate(() => document.documentElement.scrollWidth);
  // push the button against the right edge, the case in the screenshot where the list ran off the screen
  await trigger.evaluate((el) => { (el.parentElement as HTMLElement).style.cssText += ';position:fixed;right:2px;top:120px;z-index:60'; });
  await trigger.click();
  const list = page.getByRole('listbox', { name: 'Year' }); await expect(list).toBeVisible();
  const box = (await list.boundingBox())!; const vw = await page.evaluate(() => document.documentElement.clientWidth);
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(vw);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(Math.max(before, vw));
  await page.keyboard.press('Escape'); await expect(list).toHaveCount(0);
});
