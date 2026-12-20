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
const claimRow = (claim_id: string, status: string, over: Record<string, unknown> = {}) => ({
  claim_id,
  event_id: 'e',
  status,
  bill_date: '2026-10-05',
  claimed_amount_paise: 15000,
  vendor_name: 'Test shop',
  vendor_contact_id: 'party',
  parent_category_name: 'Event',
  child_category_name: 'Decor',
  budget_child_category_id: 'c',
  submitted_by_user_id: 'app-test',
  submitted_by_name: 'Volunteer fixture',
  comments: null,
  bill_file_id: 'bill1',
  bill_reference: 'bill.pdf',
  last_decision_reason: status === 'returned' ? 'Bill is unclear' : null,
  last_decision_action: status === 'returned' ? 'claim_returned' : null,
  last_decision_at: null,
  approval_type: null,
  current_settlement_expense_id: status === 'settled' ? 'x1' : null,
  settled_amount_paise: status === 'settled' ? 15000 : null,
  settled_on: status === 'settled' ? '2026-10-07' : null,
  settled_payment_method: null,
  settled_payment_reference: null,
  settled_at: null,
  settled_by_name: status === 'settled' ? 'Samira Mitra' : null,
  settlement_attachments: [],
  created_at: '2026-10-05T10:00:00Z',
  ...over,
});
const expenseRow = (expense_id: string, over: Record<string, unknown>) => ({
  expense_id,
  event_id: 'e',
  claim_id: null,
  vendor_contact_id: 'party',
  vendor_name: 'Roy Decorators',
  budget_child_category_id: 'c',
  parent_category_name: 'Event',
  child_category_name: 'Decor',
  amount_paise: 100000,
  signed_amount_paise: 100000,
  paid_on: '2026-10-10',
  payment_method: 'upi',
  status: 'posted',
  entry_kind: 'original',
  funding_class: 'committee_bank',
  funding_source: 'committee_bank',
  reverses_id: null,
  replaces_id: null,
  reversed_by_id: null,
  replaced_by_id: null,
  is_effective: true,
  recorded_at: '2026-10-10T10:00:00Z',
  verified_at: null,
  verified_by_name: null,
  payment_reference: null,
  comments: null,
  recorded_by_name: 'Samira Mitra',
  evidence_exception_reason: null,
  cash_holder_name: null,
  claim_submitter_name: null,
  linked_kind: null,
  linked_payment_id: null,
  linked_promise_id: null,
  linked_party_name: null,
  rejection_reason: null,
  rejected_at: null,
  rejected_by_name: null,
  correction_reason: null,
  corrected_at: null,
  attachments: [],
  ...over,
});
const payment = (payment_id: string, promise_id: string, party_name: string, over: Record<string, unknown>) => ({
  payment_id,
  event_id: 'e',
  promise_id,
  party_contact_id: 'c',
  party_name,
  promise_source: 'standalone',
  amount_paise: 0,
  signed_amount_paise: 0,
  paid_on: '2026-10-01',
  destination: 'committee',
  payment_method: 'upi',
  status: 'posted',
  entry_kind: 'original',
  reverses_id: null,
  replaces_id: null,
  reversed_by_id: null,
  replaced_by_id: null,
  is_effective: true,
  recorded_at: '2026-10-02T10:00:00Z',
  verified_at: null,
  verified_by_name: null,
  payment_reference: null,
  recorded_by_name: null,
  evidence_exception_reason: null,
  cash_collector_name: null,
  vendor_name: null,
  parent_category_name: null,
  child_category_name: null,
  rejection_reason: null,
  rejected_at: null,
  rejected_by_name: null,
  correction_reason: null,
  corrected_at: null,
  attachments: [],
  ...over,
});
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
    v_change_history: [
      {
        id: 'h1',
        entity_id: '0',
        action: 'donation_recorded',
        changed_at: '2026-10-16T08:00:00Z',
        reason: null,
        reverses_id: null,
      },
    ],
    v_donation_promise_balances: [
      ['p1', 'Test donor', 2000000, 500000, 600000, 900000, 'standalone'],
      ['p2', 'Ananya Sen', 2500000, 2500000, 0, 0, 'with_receipt'],
    ].map(([promise_id, party, promised, done, pending, open, promise_source]) => ({
      promise_id,
      party_id: promise_id === 'p1' ? 'party' : 'ananya',
      party,
      promised_on: '2026-10-01',
      promised_amount_paise: promised,
      net_fulfilled_paise: done,
      pending_verification_paise: pending,
      open_paise: open,
      cancelled_at: null,
      cancellation_reason: null,
      promise_source,
    })),
    v_sponsorship_promise_balances: [],
    v_donation_payments: [
      payment('pay1', 'p1', 'Test donor', { status: 'pending', is_effective: false, amount_paise: 600000, signed_amount_paise: 600000, paid_on: '2026-10-04', payment_reference: 'UPI-4421', recorded_by_name: 'Volunteer fixture', recorded_at: '2026-10-04T10:00:00Z', attachments: [{ id: 'f1', file_kind: 'payment_proof', filename: 'proof.jpg', mime_type: 'image/jpeg', size_bytes: 10 }] }),
      payment('pay2', 'p2', 'Ananya Sen', { amount_paise: 2500000, signed_amount_paise: 2500000, paid_on: '2026-10-02', promise_source: 'with_receipt', verified_at: '2026-10-03T09:00:00Z', verified_by_name: 'Samira Mitra' }),
      payment('pay3', 'p1', 'Test donor', { status: 'rejected', is_effective: false, amount_paise: 100000, signed_amount_paise: 100000, paid_on: '2026-10-03', rejection_reason: 'Not found in bank statement', rejected_at: '2026-10-05T09:00:00Z', rejected_by_name: 'Samira Mitra', recorded_at: '2026-10-03T10:00:00Z' }),
    ].filter((r) => role === 'treasurer_admin' || r.status === 'posted'),
    v_sponsorship_payments: [],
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
    v_reimbursement_requests: [
      ...['returned', 'settled', 'submitted'].map((status, index) => claimRow(String(index), status)),
      claimRow('big', 'submitted', { claimed_amount_paise: 200000, vendor_name: 'Big vendor' }),
    ],
    v_expense_records: [
      expenseRow('x1', { amount_paise: 1850000, vendor_name: 'Roy Decorators' }),
      expenseRow('x2', { amount_paise: 352000, vendor_name: 'Anil Traders', funding_class: 'committee_cash', funding_source: 'treasurer_cash', payment_method: 'cash' }),
      expenseRow('x3', { amount_paise: 500000, vendor_name: 'Direct Caterer', funding_class: 'donor_direct', funding_source: null, payment_method: null, linked_kind: 'donation', linked_party_name: 'Test donor' }),
      expenseRow('x4', { amount_paise: 15000, vendor_name: 'Test shop', claim_id: '1', claim_submitter_name: 'Volunteer fixture' }),
      expenseRow('x5', { amount_paise: 120000, vendor_name: 'Pending vendor', status: 'pending', is_effective: false, funding_class: 'committee_cash', funding_source: 'volunteer_cash', payment_method: 'cash', recorded_by_name: 'Volunteer fixture', attachments: [{ id: 'f9', file_kind: 'payment_proof', filename: 'proof.jpg' }] }),
      expenseRow('x6', { amount_paise: 70000, vendor_name: 'Rejected vendor', status: 'rejected', is_effective: false, funding_class: 'committee_cash', rejection_reason: 'No bill', rejected_by_name: 'Samira Mitra' }),
    ].filter((r) => role === 'treasurer_admin' || role === 'volunteer' || r.status === 'posted'),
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
  await page.route('**/functions/v1/file-access', (route) => {
    calls.push('file-access');
    return route.fulfill({
      json: {
        url: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22200%22 height=%2290%22%3E%3Crect width=%22200%22 height=%2290%22 fill=%22%23ddd%22/%3E%3C/svg%3E',
        filename: 'proof.jpg',
        mime_type: 'image/jpeg',
        expires_in: 60,
      },
      headers: { 'access-control-allow-origin': '*' },
    });
  });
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
const shown = (p: Page, text: string) => p.getByText(text).filter({ visible: true });
async function openDonation(page: Page, isMobile: boolean, role = 'More') {
  if (isMobile) {
    await click(page, role);
    await page.getByRole('dialog').getByText('Donation').click();
  } else await click(page, 'Donation');
  await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible();
}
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
  await click(page, 'Record Contribution');
  await click(page, 'Record Donation');
  await page.locator('[name=party]').selectOption('party');
  await page.locator('[name=promise]').selectOption('p1');
  await expect(page.locator('[name=amount]')).toHaveValue('9000');
  await page.locator('[name=promise]').selectOption('');
  await page.locator('[name=method]').selectOption('cash');
  await page.locator('[name=amount]').fill('1250.75');
  await page.locator('[name=date]').fill('2026-01-01');
  await click(page, 'Record payment');
  await expect(page.getByRole('status')).toContainText('Payment recorded');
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
  await expect(page.getByRole('button', { name: 'Other actions' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Record Contribution' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record Promise' })).toBeVisible();
  await expect(page.locator('dialog')).toHaveCSS('animation-name', 'none');
  await click(page, 'Record Spending');
  await expect(page.getByText('You paid with your own money and need reimbursement.')).toBeVisible();
  await expect(page.getByText('You paid a vendor using committee cash you hold.')).toBeVisible();
  await click(page, 'Record Vendor Payment');
  await expect(page.getByText('Proof of the actual payment · Required')).toBeVisible();
  await expect(page.getByLabel('Paid from')).toHaveValue('Committee cash I hold');
  await expect(page.locator('[name=method]')).toHaveCount(0);
  await click(page, 'Back');
  await click(page, 'Submit Claim');
  await page.locator('[name=vendor]').selectOption('party');
  await page.getByLabel('Parent category').selectOption('p');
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
  await expect(shown(page, 'Ananya Sen')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'New entry' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Promises' }).click();
  await page.getByLabel('Search donor').fill('Test');
  await shown(page, 'Test donor').click();
  await expect(page.getByRole('heading', { name: 'Promise details' })).toBeVisible();
  await expect(page.locator('.drawer-foot')).toHaveCount(0);
  expect(calls).not.toContain('v_reimbursement_requests');
  expect(calls).not.toContain('v_cash_by_holder');
  expect(calls).not.toContain('v_treasurer_action_queue');
  expect(writes).toEqual([]);
});
test('donation module: lists, filters and treasurer verification', async ({ page, isMobile }, info) => {
  const { writes } = await signIn(page, 'treasurer_admin');
  await openDonation(page, isMobile);
  await expect(page.getByText('Total donations received')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sponsorships' })).toBeVisible();
  await checkWidth(page);
  await page.screenshot({ path: info.outputPath('donation-overview.png'), animations: 'disabled' });
  // The awaiting-verification card opens the filtered payments.
  await page.getByRole('button', { name: /Awaiting verification/ }).click();
  await expect(page.getByLabel('Filter by status').first()).toHaveValue('pending');
  await expect(shown(page, 'Pending verification').first()).toBeVisible();
  await expect(page.getByText('1 payment', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('donation-payments.png'), animations: 'disabled' });
  await page.getByRole('tab', { name: 'Promises' }).click();
  await page.getByLabel('Filter by status').first().selectOption('open');
  await expect(page.getByText('1 promise', { exact: true })).toBeVisible();
  await page.getByLabel('Search donor').fill('nobody');
  await expect(page.getByText('No promises found')).toBeVisible();
  await page.getByLabel('Search donor').fill('');
  await page.getByRole('tab', { name: 'Payments' }).click();
  await page.getByLabel('Filter by status').first().selectOption('pending');
  await shown(page, 'Test donor').first().click();
  await expect(page.getByRole('heading', { name: 'Payment details' })).toBeVisible();
  await expect(page.getByText('proof.jpg').first()).toBeVisible();
  await expect(page.getByText('UPI-4421')).toBeVisible();
  await page.getByRole('button', { name: 'Preview proof.jpg' }).click();
  await expect(page.locator('.dn-preview img')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download proof.jpg' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('donation-drawer.png'), animations: 'disabled' });
  await page.locator('.drawer-foot').getByRole('button', { name: 'Confirm payment' }).click();
  const sheet = page.getByRole('dialog').last();
  await sheet.getByRole('checkbox').check();
  await sheet.getByRole('button', { name: 'Confirm payment' }).click();
  await expect(page.getByText('Payment confirmed')).toBeVisible();
  expect(writes[0]).toMatchObject({
    name: 'verify_receipt',
    args: { p_kind: 'donation', p_payment_id: 'pay1' },
  });
});
test('donation module: promise fulfilment, rejected history and linked promise', async ({ page, isMobile }, info) => {
  const { writes } = await signIn(page, 'treasurer_admin');
  await openDonation(page, isMobile);
  await page.getByRole('tab', { name: 'Promises' }).click();
  await shown(page, 'Test donor').first().click();
  const drawer = page.locator('.drawer');
  await expect(drawer.getByRole('heading', { name: 'Awaiting verification' })).toBeVisible();
  await expect(drawer.getByRole('heading', { name: 'Payment history' })).toBeVisible();
  await expect(drawer.getByText('Rejected', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('donation-promise.png'), animations: 'disabled' });
  await drawer.getByRole('button', { name: /Rejected/ }).click();
  await expect(drawer.getByText(/Rejected by Samira Mitra on 5 Oct 2026: Not found in bank statement/)).toBeVisible();
  await expect(drawer.getByRole('heading', { name: 'Linked promise' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('donation-rejected.png'), animations: 'disabled' });
  await drawer.getByRole('button', { name: /outstanding/ }).click();
  await expect(page.getByRole('heading', { name: 'Promise details' })).toBeVisible();
  expect(writes).toEqual([]);
});
test('donation module: promise actions for the treasurer', async ({ page, isMobile }) => {
  const { writes } = await signIn(page, 'treasurer_admin');
  await openDonation(page, isMobile);
  await page.getByRole('tab', { name: 'Promises' }).click();
  await shown(page, 'Test donor').first().click();
  const foot = page.locator('.drawer-foot');
  await expect(foot.getByRole('button', { name: 'Record payment' })).toBeVisible();
  await expect(foot.getByRole('button', { name: 'Edit promise' })).toBeVisible();
  await foot.getByRole('button', { name: 'Cancel outstanding' }).click();
  const sheet = page.getByRole('dialog').last();
  await sheet.locator('[name=reason]').fill('Donor withdrew');
  await sheet.getByRole('button', { name: 'Cancel outstanding' }).click();
  await expect(page.getByText('Outstanding promise cancelled')).toBeVisible();
  expect(writes[0]).toMatchObject({
    name: 'cancel_promise',
    args: { p_kind: 'donation', p_promise_id: 'p1', p_reason: 'Donor withdrew' },
  });
});
test('volunteer sees confirmed payments but no one else\'s pending ones', async ({ page, isMobile }) => {
  await signIn(page, 'volunteer');
  await openDonation(page, isMobile);
  await page.getByRole('tab', { name: 'Payments' }).click();
  await expect(shown(page, 'Ananya Sen').first()).toBeVisible();
  await page.getByLabel('Filter by status').first().selectOption('pending');
  await expect(page.getByText('No payments found')).toBeVisible();
  await page.getByRole('tab', { name: 'Promises' }).click();
  await shown(page, 'Test donor').first().click();
  await expect(page.locator('.drawer-foot').getByRole('button', { name: 'Record payment' })).toBeVisible();
  await expect(page.locator('.drawer-foot').getByRole('button', { name: 'Cancel outstanding' })).toHaveCount(0);
  await expect(page.locator('.drawer-foot').getByRole('button', { name: 'Edit promise' })).toHaveCount(0);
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
  await click(page, 'Record Contribution');
  await click(page, 'Record Sponsorship');
  await expect(page.locator('[name=destination]')).toHaveCount(2);
  await page.locator('[name=destination][value=vendor]').check();
  await expect(page.locator('[name=vendor]')).toBeVisible();
  await page.screenshot({ path: info.outputPath('contribution-form.png'), animations: 'disabled' });
  await expect(page.locator('[name=payment_proof]')).toHaveAttribute('required', '');
  await page.locator('[name=destination][value=committee]').check();
  await page.locator('[name=method]').selectOption('bank_transfer');
  await page.getByLabel('Proof unavailable. Record a justified exception').check();
  await expect(page.locator('[name=exception]')).toBeVisible();
  await expect(page.locator('[name=payment_proof]')).not.toHaveAttribute('required', '');
  await click(page, 'Back');
  await click(page, 'Back');
  await click(page, 'Record Promise');
  await click(page, 'Donation Promise');
  await expect(page.getByText('Save promise')).toBeVisible();
  await click(page, 'Back');
  await click(page, 'Sponsorship Promise');
  await expect(page.getByText('Save promise')).toBeVisible();
  await click(page, 'Back');
  await click(page, 'Back');
  await click(page, 'Record Expense');
  await expect(page.getByText('The committee has paid the shop or vendor.')).toBeVisible();
  await click(page, 'Record My Reimbursement');
  await page.locator('[name=vendor]').selectOption('party');
  await page.getByLabel('Parent category').selectOption('p');
  await page.locator('[name=category]').selectOption('c');
  await page.locator('[name=date]').fill('2026-10-01');
  await page.locator('[name=amount]').fill('1850');
  await page.locator('[name=paidOn]').fill('2026-10-04');
  await page.locator('[name=method]').selectOption('upi');
  for (const name of ['bill', 'payment_proof'])
    await page
      .locator(`[name=${name}]`)
      .setInputFiles({ name: `${name}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('fixture') });
  await click(page, 'Record as settled');
  await expect(page.getByText('Reimbursement recorded as settled')).toBeVisible();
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
    await expect(page.locator('aside')).toHaveCSS('width', '92px');
    await click(page, 'Expand sidebar');
    await expect(page.locator('aside')).toHaveCSS('width', '208px');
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
  await expect(page.locator('.more-list button')).toHaveCount(2);
  await page.screenshot({ path: info.outputPath('expanded.png'), animations: 'disabled' });
  await click(page, 'Other actions');
  await expect(page.locator('.other')).toHaveCSS('height', '0px');
  await click(page, 'Record Expense');
  await expect(dialog).toHaveAccessibleName('What was paid?');
  await click(page, 'Record Vendor Payment');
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

async function openExpenses(page: Page, isMobile: boolean) {
  if (isMobile) {
    await click(page, 'More');
    await page.getByRole('dialog').getByText(/Expenses|Claims/).click();
  } else await page.getByRole('button', { name: /^(Expenses|Claims)$/ }).first().click();
  await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible();
}
test('expenses: treasurer overview, filters and claim settlement thresholds', async ({ page, isMobile }, info) => {
  const { writes } = await signIn(page, 'treasurer_admin');
  await openExpenses(page, isMobile);
  await expect(page.getByRole('tab', { name: 'Reimbursements' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Expense records' })).toBeVisible();
  // Confirmed expenditure only: pending and rejected vendor payments never count; submitted claims neither.
  await expect(page.locator('.ex-hero .headline strong span').first()).toHaveText('₹27,170');
  await expect(page.getByText('1 vendor payment awaiting verification')).toBeVisible();
  await checkWidth(page);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: info.outputPath('expenses-overview.png'), animations: 'disabled', fullPage: !isMobile });
  await page.getByRole('tab', { name: 'Expense records' }).click();
  await page.getByLabel('Filter by status').selectOption('direct');
  await expect(shown(page, 'Direct Caterer')).toBeVisible();
  await expect(shown(page, 'Roy Decorators')).toHaveCount(0);
  await page.getByLabel('Filter by status').selectOption('pending');
  await expect(shown(page, 'Pending vendor')).toBeVisible();
  await page.getByLabel('Search records').fill('nothing here');
  await expect(page.getByText('No expense records found')).toBeVisible();
  await page.getByLabel('Search records').fill('');
  await page.getByLabel('Filter by status').selectOption('all');
  await shown(page, 'Direct Caterer').click();
  await expect(page.getByRole('button', { name: /View linked contribution/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit expense' })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('expenses-direct.png'), animations: 'disabled' });
  await click(page, 'Close');
  await page.getByRole('tab', { name: 'Reimbursements' }).click();
  // Below Rs 2,000 settles automatically, Rs 2,000 needs explicit approval.
  await page.getByLabel('Filter by status').selectOption('submitted');
  await shown(page, 'Test shop').first().click();
  await page.getByRole('button', { name: 'Settle', exact: true }).first().click();
  await expect(page.getByLabel('I explicitly approve this reimbursement')).toHaveCount(0);
  await page.locator('[name=payment_proof]').setInputFiles({ name: 'p.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await page.locator('[name=paid]').scrollIntoViewIfNeeded();
  await page.locator('[name=paid]').check();
  await page.locator('dialog').last().getByRole('button', { name: 'Settle', exact: true }).click();
  await expect(page.getByText('Reimbursement settled')).toBeVisible();
  expect(writes[0]).toMatchObject({ name: 'settle_claim', args: { p_claim_id: '2', p_approve: false, p_funding_source: 'committee_bank', p_payment_method: 'upi' } });
});
test('expenses: explicit approval at Rs 2,000 and return with reason', async ({ page, isMobile }) => {
  const { writes } = await signIn(page, 'treasurer_admin');
  await openExpenses(page, isMobile);
  await page.getByRole('tab', { name: 'Reimbursements' }).click();
  await shown(page, 'Big vendor').first().click();
  await page.getByRole('button', { name: 'Approve and Settle' }).first().click();
  const submit = page.locator('dialog').last().getByRole('button', { name: 'Approve and Settle' });
  await page.locator('[name=payment_proof]').setInputFiles({ name: 'p.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await page.locator('[name=paid]').scrollIntoViewIfNeeded();
  await page.locator('[name=paid]').check();
  await expect(submit).toBeDisabled();
  await page.locator('[name=approve]').check();
  await submit.click();
  await expect(page.getByText('Reimbursement approved and settled')).toBeVisible();
  expect(writes[0]).toMatchObject({ name: 'settle_claim', args: { p_claim_id: 'big', p_approve: true } });
  await click(page, 'Done');
  await page.getByLabel('Filter by status').selectOption('submitted');
  await shown(page, 'Test shop').first().click();
  await page.getByRole('button', { name: 'Return', exact: true }).click();
  const send = page.locator('dialog').last().getByRole('button', { name: 'Return claim' });
  await expect(send).toBeDisabled();
  await page.locator('[name=reason]').fill('Bill is blurred');
  await send.click();
  await expect(page.getByText('Claim returned')).toBeVisible();
  expect(writes[1]).toMatchObject({ name: 'return_claim', args: { p_reason: 'Bill is blurred' } });
});
test('expenses: treasurer verifies a pending vendor payment', async ({ page, isMobile }) => {
  const { writes } = await signIn(page, 'treasurer_admin');
  await openExpenses(page, isMobile);
  await page.getByRole('tab', { name: 'Expense records' }).click();
  await page.getByLabel('Filter by status').selectOption('pending');
  await shown(page, 'Pending vendor').click();
  await expect(page.getByText('proof.jpg').first()).toBeVisible();
  await click(page, 'Verify payment');
  await page.locator('dialog').last().locator('input[type=checkbox]').check();
  await page.locator('dialog').last().getByRole('button', { name: 'Confirm payment' }).click();
  await expect(page.getByText('Payment confirmed')).toBeVisible();
  expect(writes[0]).toMatchObject({ name: 'verify_volunteer_expense', args: { p_expense_id: 'x5' } });
});
test('expenses: volunteer sees claims and own pending records only', async ({ page, isMobile }, info) => {
  const { writes } = await signIn(page, 'volunteer');
  await openExpenses(page, isMobile);
  await expect(page.getByRole('tab', { name: 'My claims' })).toBeVisible();
  await expect(page.getByText('My pending claims')).toBeVisible();
  await expect(page.getByText('Treasurer-held cash')).toHaveCount(0);
  await checkWidth(page);
  await page.getByRole('tab', { name: 'My claims' }).click();
  await page.getByLabel('Filter by status').selectOption('returned');
  await shown(page, 'Test shop').first().click();
  await expect(page.getByText('Bill is unclear').first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('claim-returned.png'), animations: 'disabled' });
  await click(page, 'Edit & resubmit');
  await page.locator('[name=amount]').fill('180');
  await page.getByLabel('Parent category').selectOption('p');
  await page.locator('[name=category]').selectOption('c');
  await page.locator('dialog').last().getByRole('button', { name: 'Resubmit claim' }).click();
  await expect(page.getByText('Claim resubmitted')).toBeVisible();
  expect(writes[0]).toMatchObject({ name: 'resubmit_claim', args: { p_claimed_amount_paise: 18000 } });
});
test('expenses: auditor is read-only and sees confirmed expenses only', async ({ page, isMobile }) => {
  const { writes, calls } = await signIn(page, 'member_auditor');
  await openExpenses(page, isMobile);
  await expect(page.getByRole('tab', { name: 'Paid expenses' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New entry' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Paid expenses' }).click();
  await expect(shown(page, 'Pending vendor')).toHaveCount(0);
  await expect(shown(page, 'Rejected vendor')).toHaveCount(0);
  await shown(page, 'Roy Decorators').click();
  await expect(page.locator('.drawer-foot')).toHaveCount(0);
  expect(calls).not.toContain('v_cash_by_holder');
  expect(writes).toEqual([]);
});
