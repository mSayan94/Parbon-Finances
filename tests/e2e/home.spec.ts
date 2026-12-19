import { expect, test, type Page } from '@playwright/test';
import type { Role } from '../../src/lib/data/home';

const events = [
  { event_id: 'now', event_name: 'Durga Puja', year_number: 2026, status: 'active' },
  { event_id: 'past', event_name: 'Lakshmi Puja', year_number: 2025, status: 'closed' },
];
const activity = [
  ['donation', 'Ananya Sen', 2500000, 'upi'],
  ['expense', 'Roy Decorators', 1850000, 'bank_transfer'],
  ['sponsorship', 'Lotus Enterprises', 5000000, 'bank_transfer'],
  ['donation', 'Debjit Ghosh', 500000, 'cash'],
  ['expense', 'Anil Traders', 352000, 'cash'],
  ['donation', 'Soma Das', 250000, 'cash'],
].map(([activity_kind, counterparty_name, signed_amount_paise, payment_method], i) => ({
  activity_kind,
  counterparty_name,
  signed_amount_paise,
  payment_method,
  entry_kind: 'original',
  occurred_on: i < 5 ? '2026-10-16' : '2026-10-15',
  source_id: String(i),
  funding_class: 'committee_bank',
  child_category_name: activity_kind === 'expense' ? 'Decoration' : null,
}));
async function signIn(page: Page, role: Role, empty = false) {
  const calls: string[] = [];
  const writes: { name: string; args: Record<string, unknown> }[] = [];
  const user = {
    id: 'auth-test',
    user_metadata: {},
    aud: 'authenticated',
    role: 'authenticated',
    email: 'person@example.test',
  };
  const views: Record<string, unknown> = {
    v_me: [{ role, display_name: 'Samira Mitra', user_id: 'app-test' }],
    v_events_by_year: empty ? [] : events,
    v_committee_balances: {
      bank_paise: 42000000,
      cash_paise: 15600000,
      total_committee_funds_paise: 57600000,
      available_to_spend_paise: 57600000,
    },
    v_cash_by_holder: [
      {
        holder_user_id: 't',
        holder_name: 'Treasurer fixture',
        holder_role: 'treasurer_admin',
        custody_paise: 10500000,
      },
      {
        holder_user_id: 'v',
        holder_name: 'Volunteer fixture',
        holder_role: 'volunteer',
        custody_paise: 5100000,
      },
    ],
    v_change_history: [{ entity_id: '0' }],
    v_posted_event_activity: activity,
    v_treasurer_action_queue: [
      'claim_awaiting_settlement',
      'unverified_sponsorship',
      'unverified_expense',
      'budget_exception_unbudgeted',
    ].map((item_kind, index) => ({
      entity_id: String(index),
      item_kind,
      amount_paise: 10000,
      detail: 'Review required',
    })),
    v_reimbursement_requests: ['returned', 'settled', 'submitted'].map((status, index) => ({
      claim_id: String(index),
      status,
      bill_date: '2026-10-05',
      claimed_amount_paise: 15000,
      vendor_name: 'Test shop',
    })),
    v_contacts: [{ contact_id: 'party', display_name: 'Test donor' }],
    v_budget_vs_actual: [
      {
        parent_category_id: 'p',
        child_category_id: 'c',
        parent_name: 'Event',
        child_name: 'Decor',
        actual_paise: 0,
        allocation_paise: null,
      },
    ],
  };
  await page.route('**/auth/v1/**', (route) =>
    route.fulfill({
      json: {
        access_token: 'test-token',
        token_type: 'bearer',
        expires_in: 3600,
        refresh_token: 'test-refresh',
        user,
      },
    }),
  );
  await page.route('**/storage/v1/**', (route) =>
    route.fulfill({ json: { Key: 'proofs/fixture', Id: 'test' } }),
  );
  await page.route('**/rest/v1/**', (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      name = url.pathname.split('/').pop() ?? '';
    calls.push(name);
    if (req.method() === 'POST') {
      expect(req.headers()['content-profile']).toBe('parbon');
      writes.push({ name, args: req.postDataJSON() });
      return route.fulfill({ json: { status: 'posted' } });
    }
    expect(req.headers()['accept-profile']).toBe('parbon');
    const json = url.searchParams.get('event_id') === 'eq.past' ? [] : (views[name] ?? []);
    return route.fulfill({
      json,
      headers: { 'content-range': Array.isArray(json) ? `*/${json.length}` : '0-0/1' },
    });
  });
  await page.goto('/');
  await page.getByLabel('Email address').fill(user.email);
  await page.locator('input[type=password]').fill('test-only');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Total Committee Funds')).toBeVisible();
  return { calls, writes };
}
const click = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click();
const checkWidth = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
test('treasurer balances, filters, navigation and donation', async ({ page, isMobile }, info) => {
  const { writes } = await signIn(page, 'treasurer_admin');
  await expect(page.getByText('Verifications')).toBeVisible();
  await expect(page.locator('.headline strong span').first()).toHaveText('₹5,76,000');
  await checkWidth(page);
  await page.mouse.move(0, 0);
  await expect(page.locator('.metric strong span').first()).toHaveText('₹32,500');
  await page.screenshot({
    path: info.outputPath('dashboard.png'),
    fullPage: !isMobile,
    animations: 'disabled',
  });
  if (!isMobile) {
    await click(page, 'Collapse sidebar');
    await click(page, 'Expand sidebar');
  }
  await click(page, 'View breakdown');
  await expect(page.getByText('Volunteer fixture')).toBeVisible();
  await click(page, 'Home');
  await page.getByLabel('Activity date').fill('2026-10-14');
  await expect(page.getByText('Recent activity')).toHaveCount(0);
  await page.getByLabel('Activity date').fill('2026-10-15');
  await expect(page.getByText('Soma Das')).toBeVisible();
  await page.getByLabel('Financial Year').selectOption('2025');
  await expect(page.getByText('Needs attention')).toHaveCount(0);
  await expect(page.getByText('Recent activity')).toHaveCount(0);
  await click(page, 'New Entry');
  await expect(page.getByText('New entries require an active event.')).toBeVisible();
  await click(page, 'Close');
  await page.getByLabel('Financial Year').selectOption('2026');
  await click(page, 'New Entry');
  await expect(page.getByRole('button', { name: 'Other actions' })).toHaveAttribute('aria-expanded', 'false');
  await click(page, 'Record a donation');
  await page.locator('[name=party]').selectOption('party');
  await page.locator('[name=amount]').fill('1250.75');
  await page.locator('[name=date]').fill('2026-01-01');
  await click(page, 'Record payment');
  await expect(page.getByRole('status')).toContainText('Entry recorded');
  await expect(page.locator('.confirm-icon')).toHaveCSS('animation-duration', '0.5s');
  await page.screenshot({ path: info.outputPath('confirmation.png'), animations: 'disabled' });
  await click(page, 'Done');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(writes[0]).toMatchObject({
    name: 'record_donation',
    args: {
      p_donor_contact_id: 'party',
      p_amount_paise: 125075,
      p_event_id: 'now',
      p_destination: 'committee',
    },
  });
});
test('volunteer actions and claim privacy', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  const { calls, writes } = await signIn(page, 'volunteer');
  await expect(page.getByText('Available to Spend')).toBeVisible();
  await expect(page.locator('.funds')).toHaveCSS('animation-name', 'none');
  expect(await page.locator('.funds').evaluate((el) => getComputedStyle(el, '::after').animationName)).toBe(
    'none',
  );
  await expect(page.locator('.headline strong span').first()).toHaveText('₹5,76,000');
  await expect(page.getByText('Returned')).toBeVisible();
  await expect(page.getByText('Settled')).toBeVisible();
  await expect(page.getByText('Posted entries')).toBeVisible();
  await checkWidth(page);
  await page.screenshot({ path: info.outputPath('volunteer.png'), fullPage: !info.project.use.isMobile });
  await page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'My activity' }) })
    .getByText('View all')
    .click();
  await expect(page.getByText('My posted entries')).toBeVisible();
  await expect(page.getByText('Ananya Sen')).toBeVisible();
  await expect(page.getByText('Roy Decorators')).toHaveCount(0);
  await click(page, 'New Entry');
  await click(page, 'Other actions');
  await expect(page.getByText('Cash handover')).toHaveCount(0);
  await expect(page.getByText('Deposit cash to bank')).toHaveCount(0);
  await expect(page.getByText('Sponsor paid vendor directly')).toBeVisible();
  await expect(page.locator('dialog')).toHaveCSS('animation-name', 'none');
  await click(page, 'Record an expense');
  await click(page, 'Paid using committee money');
  await expect(page.getByText('Record vendor payment')).toBeVisible();
  await expect(page.locator('[name=method] option')).toHaveCount(1);
  await click(page, 'Back');
  await click(page, 'Paid from my own money');
  await page.locator('[name=vendor]').selectOption('party');
  await page.locator('[name=category]').selectOption('c');
  await page.locator('[name=date]').fill('2026-10-01');
  await page.locator('[name=amount]').fill('1000');
  await page
    .locator('[name=bill]')
    .setInputFiles({ name: 'bill.pdf', mimeType: 'application/pdf', buffer: Buffer.from('fixture') });
  await click(page, 'Submit claim');
  await expect(page.getByText('Claim submitted')).toBeVisible();
  expect(writes[0]).toMatchObject({
    name: 'submit_claim',
    args: { p_claimed_amount_paise: 100000, p_bill: { file_kind: 'bill' } },
  });
  expect(calls).not.toContain('v_cash_by_holder');
  expect(calls).not.toContain('v_treasurer_action_queue');
});
test('auditor has only read access', async ({ page, isMobile }) => {
  const { calls, writes } = await signIn(page, 'member_auditor');
  await expect(page.getByText('Needs attention')).toHaveCount(0);
  await expect(page.getByText('New Entry')).toHaveCount(0);
  await click(page, 'Toggle theme');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  if (isMobile) {
    await click(page, 'Browse');
    await page.getByRole('dialog').getByText('Donation').click();
  } else await click(page, 'Donation');
  await expect(page.getByText('Ananya Sen')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record' })).toHaveCount(0);
  expect(calls).not.toContain('v_reimbursement_requests');
  expect(calls).not.toContain('v_cash_by_holder');
  expect(calls).not.toContain('v_treasurer_action_queue');
  expect(writes).toEqual([]);
});
test('first event onboarding', async ({ page }, info) => {
  await signIn(page, 'treasurer_admin', true);
  await expect(page.getByText('No events yet')).toBeVisible();
  await checkWidth(page);
  await page.screenshot({ path: info.outputPath('empty.png'), fullPage: true, animations: 'disabled' });
  await click(page, 'Create event');
  await expect(page.getByLabel('Event name')).toBeVisible();
});
test('anonymous visitor reaches sign-in and can open recovery', async ({ page }, info) => {
  await page.goto('/home/');
  await expect(page).toHaveURL(/\/sign-in\/$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  const emblem = page.locator('.auth-art .brand-logo .mark');
  await expect(emblem).toBeVisible();
  await expect(emblem).toHaveCSS('mask-image', /parbon-logo/);
  await expect(page.locator('.auth-art .brand > span')).toHaveCSS('font-family', /Lora/i);
  await checkWidth(page);
  await page.screenshot({ path: info.outputPath('signin.png') });
  await click(page, 'Forgot password?');
  await expect(page.locator('input[type=password]')).toHaveCount(0);
  await expect(page.getByText('Send reset link')).toBeVisible();
});
test('supplementary actions and treasury settlement', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { writes } = await signIn(page, 'treasurer_admin');
  await click(page, 'New Entry');
  await page.screenshot({ path: info.outputPath('menu.png') });
  await click(page, 'Other actions');
  await click(page, 'Cash handover');
  await page.locator('[name=from]').selectOption('v');
  await expect(page.locator('[name=amount]')).toHaveValue('51000');
  await expect(page.locator('[name=amount]')).not.toBeEditable();
  await page.locator('[name=kind]').selectOption('bank_deposit');
  await expect(page.locator('[name=payment_proof]')).toHaveAttribute('required', '');
  await click(page, 'Back');
  await click(page, 'Other actions');
  await click(page, 'Deposit cash to bank');
  await expect(page.locator('[name=kind]')).toHaveValue('bank_deposit');
  await expect(page.locator('[name=payment_proof]')).toBeVisible();
  await click(page, 'Back');
  await click(page, 'Other actions');
  await click(page, 'Sponsor paid vendor directly');
  await expect(page.locator('[name=source]')).toHaveValue('sponsor');
  await click(page, 'Back');
  await click(page, 'Other actions');
  await click(page, 'Donation paid directly to vendor');
  await expect(page.locator('[name=source]')).toHaveValue('donor');
  await expect(page.locator('[name=vendor]')).toBeVisible();
  await expect(page.locator('[name=payment_proof]')).toBeVisible();
  await click(page, 'Back');
  await click(page, 'Other actions');
  await click(page, 'Record donation promise');
  await expect(page.getByText('Save promise')).toBeVisible();
  await click(page, 'Back');
  await click(page, 'Other actions');
  await click(page, 'Record sponsorship');
  await page.locator('[name=kind]').selectOption('promise');
  await expect(page.getByText('Save promise')).toBeVisible();
  await click(page, 'Back');
  await click(page, 'Record an expense');
  await click(page, 'Paid from my own money');
  await page.locator('[name=vendor]').selectOption('party');
  await page.locator('[name=category]').selectOption('c');
  await page.locator('[name=date]').fill('2026-10-01');
  await page.locator('[name=amount]').fill('1850');
  await page.locator('[name=settled]').fill('2026-10-04');
  await page.locator('[name=method]').selectOption('upi');
  for (const name of ['bill', 'payment_proof'])
    await page
      .locator(`[name=${name}]`)
      .setInputFiles({ name: `${name}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('fixture') });
  await click(page, 'Record settlement');
  await expect(page.getByText('Reimbursement settled')).toBeVisible();
  expect(writes[0]).toMatchObject({
    name: 'record_own_reimbursement',
    args: { p_funding_source: 'committee_bank', p_amount_paise: 185000, p_payment_method: 'upi' },
  });
});

test('quick actions animate in place and keep the selected event', async ({ page, isMobile }, info) => {
  await page.addInitScript(() => {
    const events: string[] = [];
    const counter = new MutationObserver(() => {
      const text = document.querySelector('.headline strong [aria-hidden]')?.textContent;
      if (text && text !== '₹5,76,000') {
        document.documentElement.dataset.counting = text;
        counter.disconnect();
      }
    });
    counter.observe(document, { subtree: true, characterData: true, childList: true });
    document.addEventListener('animationstart', (event) => {
      if (event.target instanceof Element) {
        if (event.animationName === 'nr-sheet-out')
          document.documentElement.dataset.exitDuration = getComputedStyle(event.target).animationDuration;
        events.push(event.animationName);
        document.documentElement.dataset.motion = events.join(' ');
      }
    });
  });
  await signIn(page, 'treasurer_admin');
  const funds = page.locator('.funds');
  const home = await funds.elementHandle();
  const motion = page.locator('html');
  const dialog = page.getByRole('dialog');
  const trigger = page.locator('.new:visible');
  await expect(page.locator('.metric').first()).toHaveCSS('animation-duration', '0.52s');
  await expect(page.locator('.metric').last()).toHaveCSS('animation-delay', '0.2s');
  await expect(motion).toHaveAttribute('data-motion', /nr-sheen/);
  await expect(motion).toHaveAttribute('data-counting', /₹[45],/);
  expect(await funds.evaluate((el) => getComputedStyle(el, '::after').animationDuration)).toBe('1.4s');
  await expect(page.locator('.headline strong span').first()).toHaveText('₹5,76,000');
  if (!isMobile) {
    await expect(page.locator('.shell')).toHaveCSS('transition-duration', '0.38s');
    await click(page, 'Collapse sidebar');
    await expect(page.locator('aside')).toHaveCSS('width', '62px');
    await click(page, 'Expand sidebar');
    await expect(page.locator('aside')).toHaveCSS('width', '185px');
    const card = page.locator('.metric').first();
    await card.hover();
    await expect(card).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, -4)');
    await expect(card).toHaveCSS('transition-duration', '0.26s, 0.26s, 0.26s');
    expect(await card.evaluate((el) => el.style.getPropertyValue('--mx'))).toMatch(/px$/);
  }
  await click(page, 'Toggle theme');
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: info.outputPath('dark-home.png'),
    animations: 'disabled',
    fullPage: !isMobile,
  });
  if (isMobile) {
    await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toHaveCSS(
      'backdrop-filter',
      'blur(20px) saturate(1.45)',
    );
    expect(
      await page.locator('.shell').evaluate((el) => getComputedStyle(el, '::after').backdropFilter),
    ).toBe('blur(11px)');
    const amounts = await page
      .locator('.metric strong')
      .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
    expect(amounts[0]).toBe(amounts[1]);
    await page.locator('.tasks').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.locator('.tasks').screenshot({ path: info.outputPath('tasks.png') });
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await trigger.click();
  await expect(dialog).toHaveAccessibleName('What do you want to record?');
  await expect(dialog).toHaveCSS('animation-duration', '0.42s');
  expect(await dialog.evaluate((el) => getComputedStyle(el, '::backdrop').animationDuration)).toBe('0.18s');
  await expect(trigger.locator('svg')).toHaveCSS('transition-duration', '0.35s');
  await expect(trigger.locator('svg')).toHaveCSS('transform', /matrix\(0\.707107, 0\.707107/);
  await expect(page.locator('.other')).toHaveAttribute('inert', '');
  await expect(page.locator('.other')).toHaveCSS('transition-duration', '0.32s, 0.25s');
  await page.screenshot({ path: info.outputPath('dark-menu.png'), animations: 'disabled' });
  await click(page, 'Other actions');
  await expect(page.locator('.other')).toHaveCSS('opacity', '1');
  await expect(page.locator('.more-list button')).toHaveCount(6);
  await page.screenshot({ path: info.outputPath('expanded.png'), animations: 'disabled' });
  await click(page, 'Other actions');
  await expect(page.locator('.other')).toHaveCSS('height', '0px');
  await click(page, 'Record an expense');
  await expect(dialog).toHaveAccessibleName('How was the expense paid?');
  await click(page, 'Paid using committee money');
  await expect(page.locator('.sheet-body')).toHaveCSS('animation-duration', '0.3s');
  await expect(page.getByRole('button', { name: 'Back' })).toBeFocused();
  await page.screenshot({ path: info.outputPath('vendor.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(motion).toHaveAttribute('data-motion', /nr-sheet-out/);
  await expect(motion).toHaveAttribute('data-exit-duration', '0.24s');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(await home?.evaluate((el) => el.isConnected)).toBe(true);
  const names = (await motion.getAttribute('data-motion'))?.split(' ');
  expect(names?.filter((name) => name === 'nr-sheen')).toHaveLength(1);
  expect(names?.filter((name) => name === 'nr-sheet')).toHaveLength(1);
  for (const [link, title] of [
    ['View donations', 'Donation'],
    ['View expenses', 'Expenses'],
  ] as const) {
    await trigger.click();
    await click(page, link);
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(page.getByLabel('Event', { exact: true })).toHaveValue('now');
  }
  await page.getByLabel('Financial Year').selectOption('2025');
  await page.reload();
  await expect(page.getByLabel('Event', { exact: true })).toHaveValue('past');
  await expect(page.getByLabel('Financial Year')).toHaveValue('2025');
});
