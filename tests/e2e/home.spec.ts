import { expect, type Page, test } from '@playwright/test';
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
const payment = (
  payment_id: string,
  promise_id: string,
  party_name: string,
  over: Record<string, unknown>,
) => ({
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
// [parent id, child id, parent name, child name, planned paise (null = no allocation), actual paise]
const budgetLines: { row: [string, string, string, string, number | null, number]; commit?: number }[] = [
  { row: ['p', 'c', 'Puja Setup', 'Decor', 5000000, 3850000], commit: 250000 },
  { row: ['p', 'light', 'Puja Setup', 'Lighting', 1800000, 1950000] },
  { row: ['food', 'prasad', 'Food and Prasad', 'Prasad', 3000000, 2900000], commit: 150000 },
  { row: ['food', 'water', 'Food and Prasad', 'Drinking water', null, 0] },
  { row: ['misc', 'transport', 'Miscellaneous items', 'Transport', null, 180000] },
  { row: ['misc', 'other', 'Miscellaneous items', 'Other costs', 0, 35000] },
];
async function signIn(page: Page, role: Role, empty = false, down: string[] = []) {
  const calls: string[] = [];
  const writes: { name: string; args: Record<string, unknown> }[] = [];
  // Tests flip this to make the next controlled commands fail, as the database would.
  const control = { failWrites: '', failViews: down };
  const user = {
    id: 'auth-test',
    user_metadata: {},
    aud: 'authenticated',
    role: 'authenticated',
    email: 'person@example.test',
  };
  const lines = budgetLines.map((l) => ({ ...l, row: [...l.row] as (typeof l)['row'] }));
  // Treasurer-only columns (commitments, remaining) are null for the other roles, as the database does.
  const budgetView = () =>
    lines.map((l) => {
      const treasurer = role === 'treasurer_admin';
      const committed = l.commit ?? 0;
      const [pid, cid, parent, child, plan, actual] = l.row;
      return {
        parent_category_id: pid,
        child_category_id: cid,
        parent_name: parent,
        child_name: child,
        allocation_paise: plan,
        actual_paise: actual,
        open_commitments_paise: treasurer ? committed : null,
        remaining_paise: treasurer && plan !== null ? plan - actual - committed : null,
        overspend_paise: treasurer && plan !== null ? Math.max(actual - plan, 0) : null,
        is_unbudgeted: plan === null && actual > 0,
        is_over_budget: plan !== null && actual > plan,
      };
    });
  const views: Record<string, unknown> = {
    // A volunteer learns only whether they hold cash; a Treasurer sees their own amount.
    v_my_cash_custody:
      role === 'member_auditor'
        ? null
        : {
            holder_user_id: 'app-test',
            custody_paise: role === 'treasurer_admin' ? 5100000 : null,
            has_pending_expenses: false,
            has_cash: true,
          },
    v_transfer_recipients: [{ user_id: 'tre', display_name: 'Anita Rao', is_main_treasurer: true }],
    v_me: [{ role, display_name: 'Samira Mitra', user_id: 'app-test' }],
    v_events_by_year: empty ? [] : events.map((e) => ({ ...e })),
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
    v_budget_history: [
      {
        id: 'bh1',
        event_id: 'now',
        entity_id: 'c',
        entity_kind: 'budget_category',
        action: 'allocation_changed',
        actor_user_id: 'app-test',
        actor_name: role === 'volunteer' ? null : 'Treasurer fixture',
        changed_at: '2026-10-02T09:00:00Z',
        reason: null,
        before_data: role === 'volunteer' ? null : { planned_amount_paise: 4500000 },
        after_data: role === 'volunteer' ? null : { planned_amount_paise: 5000000 },
      },
      {
        id: 'bh2',
        event_id: 'now',
        entity_id: 'now',
        entity_kind: 'event',
        action: 'budget_unlocked',
        actor_user_id: 'app-test',
        actor_name: role === 'volunteer' ? null : 'Treasurer fixture',
        changed_at: '2026-10-01T09:00:00Z',
        reason: 'Add a missing line',
        before_data: null,
        after_data: null,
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
      payment('pay1', 'p1', 'Test donor', {
        status: 'pending',
        is_effective: false,
        amount_paise: 600000,
        signed_amount_paise: 600000,
        paid_on: '2026-10-04',
        payment_reference: 'UPI-4421',
        recorded_by_name: 'Volunteer fixture',
        recorded_at: '2026-10-04T10:00:00Z',
        attachments: [
          {
            id: 'f1',
            file_kind: 'payment_proof',
            filename: 'proof.jpg',
            mime_type: 'image/jpeg',
            size_bytes: 10,
          },
        ],
      }),
      payment('pay2', 'p2', 'Ananya Sen', {
        amount_paise: 2500000,
        signed_amount_paise: 2500000,
        paid_on: '2026-10-02',
        promise_source: 'with_receipt',
        verified_at: '2026-10-03T09:00:00Z',
        verified_by_name: 'Samira Mitra',
      }),
      payment('pay3', 'p1', 'Test donor', {
        status: 'rejected',
        is_effective: false,
        amount_paise: 100000,
        signed_amount_paise: 100000,
        paid_on: '2026-10-03',
        rejection_reason: 'Not found in bank statement',
        rejected_at: '2026-10-05T09:00:00Z',
        rejected_by_name: 'Samira Mitra',
        recorded_at: '2026-10-03T10:00:00Z',
      }),
    ].filter((r) => role === 'treasurer_admin' || r.status === 'posted'),
    v_sponsorship_payments: [],
    v_posted_event_activity: activity,
    v_treasurer_action_queue: [
      'claim_awaiting_settlement',
      'unverified_sponsorship',
      'unverified_expense',
      'budget_exception_unbudgeted',
    ]
      .map((item_kind, index) => ({
        entity_id: String(index),
        item_kind,
        amount_paise: 10000,
        detail: 'Review required',
      }))
      .concat([
        {
          entity_id: 'x2',
          item_kind: 'evidence_exception',
          amount_paise: 352000,
          detail: 'Posted without evidence: Bank statement checked',
        },
      ]),
    v_reimbursement_requests: [
      ...['returned', 'settled', 'submitted'].map((status, index) => claimRow(String(index), status)),
      claimRow('big', 'submitted', { claimed_amount_paise: 200000, vendor_name: 'Big vendor' }),
    ],
    v_expense_records: [
      expenseRow('x1', { amount_paise: 1850000, vendor_name: 'Roy Decorators' }),
      expenseRow('x2', {
        amount_paise: 352000,
        vendor_name: 'Anil Traders',
        funding_class: 'committee_cash',
        funding_source: 'treasurer_cash',
        payment_method: 'cash',
      }),
      expenseRow('x3', {
        amount_paise: 500000,
        vendor_name: 'Direct Caterer',
        funding_class: 'donor_direct',
        funding_source: null,
        payment_method: null,
        linked_kind: 'donation',
        linked_party_name: 'Test donor',
      }),
      expenseRow('x4', {
        amount_paise: 15000,
        vendor_name: 'Test shop',
        claim_id: '1',
        claim_submitter_name: 'Volunteer fixture',
      }),
      expenseRow('x5', {
        amount_paise: 120000,
        vendor_name: 'Pending vendor',
        status: 'pending',
        is_effective: false,
        funding_class: 'committee_cash',
        funding_source: 'volunteer_cash',
        payment_method: 'cash',
        recorded_by_name: 'Volunteer fixture',
        attachments: [{ id: 'f9', file_kind: 'payment_proof', filename: 'proof.jpg' }],
      }),
      expenseRow('x6', {
        amount_paise: 70000,
        vendor_name: 'Rejected vendor',
        status: 'rejected',
        is_effective: false,
        funding_class: 'committee_cash',
        rejection_reason: 'No bill',
        rejected_by_name: 'Samira Mitra',
      }),
    ].filter((r) => role === 'treasurer_admin' || role === 'volunteer' || r.status === 'posted'),
    v_contacts: [{ contact_id: 'party', display_name: 'Test donor' }],
    // Treasurer-only columns (commitments, remaining) are null for the other roles, as the database does.
    v_budget_vs_actual: budgetView(),
    v_budget_parents: [
      ['p', 'Puja Setup'],
      ['food', 'Food and Prasad'],
      ['misc', 'Miscellaneous items'],
      ['culture', 'Cultural Programme'],
    ].map(([parent_category_id, parent_name]) => ({
      parent_category_id,
      parent_name,
      child_count: budgetLines.filter((l) => l.row[0] === parent_category_id).length,
    })),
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
      const args = req.postDataJSON();
      writes.push({ name, args });
      if (control.failWrites) return route.fulfill({ status: 400, json: { message: control.failWrites } });
      // The fixture behaves like the database for allocations, so refreshed values can be asserted.
      if (name === 'set_category_allocation') {
        const line = lines.find((l) => l.row[1] === args.p_child_category_id);
        if (line) line.row[4] = args.p_planned_amount_paise as number | null;
        views.v_budget_vs_actual = budgetView();
      }
      return route.fulfill({ json: { status: 'posted', event_id: 'copied' } });
    }
    expect(req.headers()['accept-profile']).toBe('parbon');
    if (control.failViews.includes(name)) return route.fulfill({ status: 500, json: { message: 'down' } });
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
  return { calls, writes, views, control };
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
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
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
  await expect(page.getByRole('tab', { name: /Needs correction/ })).toBeVisible();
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
test('volunteer transfers cash: amount is typed, balance stays private', async ({ page }) => {
  const { writes, calls } = await signIn(page, 'volunteer');
  await expect(page.getByText('Transfer Cash to Parbon').first()).toBeVisible();
  await expect(page.getByText(/You hold/)).toHaveCount(0);
  await click(page, 'Transfer cash');
  await expect(page.getByText(/You hold/)).toHaveCount(0);
  await click(page, 'UPI');
  await expect(page.locator('[name=payment_proof]')).toHaveAttribute('required', '');
  await click(page, 'Change method');
  await click(page, 'Cash');
  await expect(page.locator('[name=amount]')).toBeEditable();
  await page.locator('[name=amount]').fill('1500');
  await page.locator('[name=to]').selectOption('tre');
  await page.locator('[name=actual]').check();
  await click(page, 'Submit for confirmation');
  await expect(page.getByText('Transfer submitted for Treasurer confirmation')).toBeVisible();
  expect(writes[0]).toMatchObject({
    name: 'submit_transfer',
    args: { p_transfer_kind: 'cash_handover', p_amount_paise: 150000, p_to_holder_user_id: 'tre' },
  });
  expect(calls).not.toContain('v_cash_by_holder');
});
test('treasurer deposits part of their own cash', async ({ page }) => {
  const { writes } = await signIn(page, 'treasurer_admin');
  await expect(page.getByText(/You hold ₹51,000/).first()).toBeVisible();
  await click(page, 'Deposit cash');
  await click(page, 'UPI');
  await page.locator('[name=amount]').fill('99999');
  await page.locator('[name=exception]').fill('Screenshot unavailable');
  await page.locator('[name=actual]').check();
  await expect(
    page.getByText('Insufficient cash balance. You can deposit a maximum of ₹51,000.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record deposit', exact: true })).toBeDisabled();
  expect(writes).toHaveLength(0);
  await page.locator('[name=amount]').fill('1000');
  await click(page, 'Record deposit');
  await expect(page.getByText('Cash deposited. Committee funds unchanged.')).toBeVisible();
  expect(writes[0]).toMatchObject({
    name: 'post_transfer',
    args: { p_transfer_kind: 'bank_deposit', p_amount_paise: 100000, p_from_holder_user_id: 'app-test' },
  });
});
test('a failed custody query never shows a zero balance', async ({ page }) => {
  await signIn(page, 'treasurer_admin', false, ['v_my_cash_custody']);
  await expect(page.getByText('Your cash status could not be loaded. Please try again.')).toBeVisible();
  await expect(page.getByText(/You hold ₹0/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Deposit cash' })).toBeDisabled();
});
test('module navigation: desktop options are always clickable, phones collapse them', async ({
  page,
  isMobile,
}) => {
  await signIn(page, 'treasurer_admin');
  const go = async (name: string) => {
    if (isMobile) {
      await click(page, 'More');
      await page.getByRole('dialog').getByText(name, { exact: true }).click();
    } else await click(page, name);
  };
  for (const [module, hidden, shown] of [
    ['Reports', 'Yearly summary', 'Event summary'],
    ['Administration', 'Contacts', 'Years & events'],
  ]) {
    await go(module);
    await expect(page.getByRole('button', { name: shown, exact: true })).toBeVisible();
    const extra = page.locator('.mn-extra');
    if (isMobile && (page.viewportSize()?.width ?? 0) <= 760) {
      await expect(extra).toHaveAttribute('inert', '');
      await page.locator('.mn-toggle').click();
      await expect(extra).not.toHaveAttribute('inert', '');
    } else await expect(extra).not.toHaveAttribute('inert', '');
    const button = page.getByRole('button', { name: hidden, exact: true });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  }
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
test('donation module: promise fulfilment, rejected history and linked promise', async ({
  page,
  isMobile,
}, info) => {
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
  await expect(
    drawer.getByText(/Rejected by Samira Mitra on 5 Oct 2026: Not found in bank statement/),
  ).toBeVisible();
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
test("volunteer sees confirmed payments but no one else's pending ones", async ({ page, isMobile }) => {
  await signIn(page, 'volunteer');
  await openDonation(page, isMobile);
  await page.getByRole('tab', { name: 'Payments' }).click();
  await expect(shown(page, 'Ananya Sen').first()).toBeVisible();
  await page.getByLabel('Filter by status').first().selectOption('pending');
  await expect(page.getByText('No payments found')).toBeVisible();
  await page.getByRole('tab', { name: 'Promises' }).click();
  await shown(page, 'Test donor').first().click();
  await expect(page.locator('.drawer-foot').getByRole('button', { name: 'Record payment' })).toBeVisible();
  await expect(page.locator('.drawer-foot').getByRole('button', { name: 'Cancel outstanding' })).toHaveCount(
    0,
  );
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
  await click(page, 'Deposit Cash to Bank');
  await click(page, 'UPI');
  await expect(page.locator('[name=amount]')).toBeVisible();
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
  await expect(page.locator('.more-list button')).toHaveCount(1);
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
    await page
      .getByRole('dialog')
      .getByText(/Expenses|Claims/)
      .click();
  } else
    await page
      .getByRole('button', { name: /^(Expenses|Claims)$/ })
      .first()
      .click();
  await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible();
}
test('expenses: treasurer overview, filters and claim settlement thresholds', async ({
  page,
  isMobile,
}, info) => {
  const { writes } = await signIn(page, 'treasurer_admin');
  await openExpenses(page, isMobile);
  await expect(page.getByRole('tab', { name: 'Reimbursements' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Expense records' })).toBeVisible();
  // Confirmed expenditure only: pending and rejected vendor payments never count; submitted claims neither.
  await expect(page.locator('.ex-hero .headline strong span').first()).toHaveText('₹27,170');
  await expect(page.getByText('1 vendor payment awaiting verification')).toBeVisible();
  await checkWidth(page);
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: info.outputPath('expenses-overview.png'),
    animations: 'disabled',
    fullPage: !isMobile,
  });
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
  await page
    .locator('[name=payment_proof]')
    .setInputFiles({ name: 'p.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await page.locator('[name=paid]').scrollIntoViewIfNeeded();
  await page.locator('[name=paid]').check();
  await page.locator('dialog').last().getByRole('button', { name: 'Settle', exact: true }).click();
  await expect(page.getByText('Reimbursement settled')).toBeVisible();
  expect(writes[0]).toMatchObject({
    name: 'settle_claim',
    args: { p_claim_id: '2', p_approve: false, p_funding_source: 'committee_bank', p_payment_method: 'upi' },
  });
});
test('expenses: explicit approval at Rs 2,000 and return with reason', async ({ page, isMobile }) => {
  const { writes } = await signIn(page, 'treasurer_admin');
  await openExpenses(page, isMobile);
  await page.getByRole('tab', { name: 'Reimbursements' }).click();
  await shown(page, 'Big vendor').first().click();
  await page.getByRole('button', { name: 'Approve and Settle' }).first().click();
  const submit = page.locator('dialog').last().getByRole('button', { name: 'Approve and Settle' });
  await page
    .locator('[name=payment_proof]')
    .setInputFiles({ name: 'p.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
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

const pencil = (p: Page | ReturnType<Page['locator']>, name: string) =>
  p.getByRole('button', { name: `Edit planned amount for ${name}`, exact: true });
const field = (p: Page | ReturnType<Page['locator']>, name: string) =>
  p.getByRole('textbox', { name: `Planned amount for ${name}`, exact: true });
async function openBudget(page: Page, tab?: string) {
  await click(page, 'Budget');
  await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible();
  if (tab) await page.getByRole('tab', { name: tab }).click();
}
test('budget: treasurer overview totals, exceptions and parent drill-down', async ({
  page,
  isMobile,
}, info) => {
  await signIn(page, 'treasurer_admin');
  await openBudget(page);
  await expect(page.getByRole('tab', { name: 'Manage budget' })).toBeVisible();
  // Planned is the sum of child allocations; blank allocations add nothing, actual includes unbudgeted spending.
  await expect(page.locator('.bd-hero .headline strong span').first()).toHaveText('₹98,000');
  await expect(page.locator('.bd-hero .split')).toContainText('₹89,150');
  await expect(page.locator('.bd-hero .split')).toContainText('₹4,000');
  await expect(page.locator('.bd-hero .split')).toContainText('₹4,850');
  await expect(page.getByText('Budget remaining is what is left of the plan.')).toBeVisible();
  await expect(page.getByText('4 categories need attention')).toBeVisible();
  await expect(page.getByRole('button', { name: /Overspent categories/ })).toContainText('₹1,850');
  await expect(page.getByRole('button', { name: /Unbudgeted expenses/ })).toContainText('₹1,800');
  await checkWidth(page);
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: info.outputPath('budget-overview.png'),
    animations: 'disabled',
    fullPage: !isMobile,
  });
  await page.locator('summary', { hasText: 'Child allocations' }).first().click();
  await expect(pencil(page, 'Decor')).toBeVisible();
  await page
    .getByRole('button', { name: /Puja Setup/ })
    .first()
    .click();
  await expect(page.getByRole('tab', { name: 'Categories' })).toHaveAttribute('aria-selected', 'true');
  await expect(shown(page, 'Lighting').first()).toBeVisible();
  await expect(shown(page, 'Prasad')).toHaveCount(0);
  await page.getByLabel('Filter by parent category').selectOption('all');
  await page.getByLabel('Filter by allocation status').selectOption('exceptions');
  for (const name of ['Lighting', 'Transport', 'Other costs', 'Prasad'])
    await expect(shown(page, name).first()).toBeVisible();
  await expect(shown(page, 'Decor')).toHaveCount(0);
  await expect(page.locator('.dn-status', { hasText: 'At risk' })).toBeVisible();
  await page.getByLabel('Filter by allocation status').selectOption('blank');
  await expect(shown(page, 'Drinking water').first()).toBeVisible();
  await page.getByLabel('Filter by allocation status').selectOption('zero');
  await expect(shown(page, 'Other costs').first()).toBeVisible();
  await page.getByLabel('Search categories').fill('zzz');
  await expect(page.getByText('No matching categories')).toBeVisible();
  await page.screenshot({ path: info.outputPath('budget-categories.png'), animations: 'disabled' });
});
test('budget: inline allocation editing saves once, cancels locally and reports failures', async ({
  page,
  isMobile,
}, info) => {
  const { writes, control } = await signIn(page, 'treasurer_admin');
  await openBudget(page, 'Categories');
  const row = () => page.locator('.bd-row').filter({ hasText: 'Decor' }).first();
  await expect(row()).toContainText('₹50,000');
  // Cancel with the X, with Escape, and an unchanged value: nothing is written.
  await pencil(page, 'Decor').click();
  await expect(field(page, 'Decor')).toBeFocused();
  await expect(field(page, 'Decor')).toHaveValue('50000');
  await field(page, 'Decor').fill('60000');
  await page.getByRole('button', { name: 'Cancel editing Decor' }).click();
  await expect(row()).toContainText('₹50,000');
  await expect(pencil(page, 'Decor')).toBeFocused();
  await pencil(page, 'Decor').click();
  await field(page, 'Decor').fill('60000');
  await field(page, 'Decor').press('Escape');
  await expect(row()).toContainText('₹50,000');
  await pencil(page, 'Decor').click();
  await page.getByRole('button', { name: 'Save planned amount for Decor' }).click();
  await expect(field(page, 'Decor')).toHaveCount(0);
  expect(writes).toEqual([]);
  // Invalid values are rejected before any request.
  await pencil(page, 'Decor').click();
  for (const bad of ['-5', 'abc', '10.999', '1,00']) {
    await field(page, 'Decor').fill(bad);
    await field(page, 'Decor').press('Enter');
    await expect(page.getByRole('alert').filter({ hasText: 'Enter an amount' })).toBeVisible();
    await expect(field(page, 'Decor')).toHaveAttribute('aria-invalid', 'true');
  }
  expect(writes).toEqual([]);
  // A failed save keeps the stored value and allows a retry.
  control.failWrites = 'The budget is finalised';
  await field(page, 'Decor').fill('55000');
  await field(page, 'Decor').press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'The budget is finalised' })).toBeVisible();
  await expect(field(page, 'Decor')).toHaveValue('55000');
  await page.screenshot({ path: info.outputPath('budget-inline-error.png'), animations: 'disabled' });
  expect(writes).toHaveLength(1);
  control.failWrites = '';
  await field(page, 'Decor').press('Enter');
  await expect(row()).toContainText('₹55,000');
  await expect(page.getByText('Planned amount updated')).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[1]).toMatchObject({
    name: 'set_category_allocation',
    args: { p_child_category_id: 'c', p_planned_amount_paise: 5500000 },
  });
  // Totals refresh: planned grows by Rs 5,000 and Decor stays within budget.
  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(page.locator('.bd-hero .headline strong span').first()).toHaveText('₹1,03,000');
  await page.getByRole('tab', { name: 'Categories' }).click();
  // Blank and zero are separate states.
  await pencil(page, 'Decor').click();
  await field(page, 'Decor').fill('');
  await field(page, 'Decor').press('Enter');
  await expect(row()).toContainText('—');
  expect(writes[2]).toMatchObject({ args: { p_planned_amount_paise: null } });
  await pencil(page, 'Decor').click();
  await expect(field(page, 'Decor')).toHaveValue('');
  await field(page, 'Decor').fill('0');
  await field(page, 'Decor').press('Enter');
  await expect(row()).toContainText('₹0');
  expect(writes[3]).toMatchObject({ args: { p_planned_amount_paise: 0 } });
  await pencil(page, 'Decor').click();
  await field(page, 'Decor').fill('1250.5');
  await page.getByRole('button', { name: 'Save planned amount for Decor' }).click();
  await expect(row()).toContainText('₹1,250.50');
  expect(writes[4]).toMatchObject({ args: { p_planned_amount_paise: 125050 } });
  await checkWidth(page);
  if (isMobile) {
    await pencil(page, 'Decor').click();
    const box = await page.getByRole('button', { name: 'Cancel editing Decor' }).boundingBox();
    expect(box && box.x + box.width <= (page.viewportSize()?.width ?? 0)).toBe(true);
  }
});
test('budget: details drawer edits inline, shows expenses, commitments and history', async ({
  page,
}, info) => {
  const { writes } = await signIn(page, 'treasurer_admin');
  await openBudget(page, 'Categories');
  await shown(page, 'Decor').first().click();
  const drawer = page.locator('dialog.drawer');
  await expect(drawer.getByRole('heading', { name: 'Decor', exact: true })).toBeVisible();
  await expect(drawer).toContainText('Pending claims');
  await expect(drawer).toContainText('₹2,500');
  await expect(drawer.getByText('Planned amount ₹45,000 → ₹50,000')).toBeVisible();
  await expect(drawer.getByText('Roy Decorators')).toBeVisible();
  // Donor-direct spending counts against the category; pending and rejected payments do not.
  await expect(drawer.getByText('Direct Caterer')).toBeVisible();
  await expect(drawer.getByText('Pending vendor')).toHaveCount(0);
  await expect(drawer.getByText('Rejected vendor')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('budget-detail.png'), animations: 'disabled' });
  await pencil(drawer, 'Decor').click();
  await field(drawer, 'Decor').fill('52000');
  await field(drawer, 'Decor').press('Escape');
  // Escape cancels the edit only; the drawer stays open.
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText('₹50,000');
  expect(writes).toEqual([]);
  await pencil(drawer, 'Decor').click();
  await field(drawer, 'Decor').fill('52000');
  await page.screenshot({ path: info.outputPath('budget-inline-editor.png'), animations: 'disabled' });
  await drawer.getByRole('button', { name: 'Save planned amount for Decor' }).click();
  await expect(drawer).toContainText('₹52,000');
  await expect(drawer).toBeVisible();
  expect(writes).toHaveLength(1);
});
test('budget: manage budget finalise, unlock, copy and lock state', async ({ page }, info) => {
  const { writes, views } = await signIn(page, 'treasurer_admin');
  await openBudget(page, 'Manage budget');
  await expect(page.getByText('Budget is editable')).toBeVisible();
  await expect(shown(page, 'Cultural Programme').first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('budget-manage.png'), animations: 'disabled' });
  await click(page, 'Rename Decor');
  await page.locator('[name=name]').fill('Decoration');
  await click(page, 'Save name');
  await expect(page.getByText('Category renamed')).toBeVisible();
  expect(writes[0]).toMatchObject({
    name: 'rename_budget_child',
    args: { p_child_category_id: 'c', p_name: 'Decoration' },
  });
  await click(page, 'Done');
  // Phones merge the two add buttons into one menu; wider screens show them separately.
  if ((page.viewportSize()?.width ?? 1280) <= 760) {
    await click(page, 'Add category');
    await page.screenshot({ path: info.outputPath('budget-add-menu.png'), animations: 'disabled' });
  }
  await click(page, 'Add parent category');
  await page.locator('[name=name]').fill('Hospitality');
  await page.locator('dialog').last().getByRole('button', { name: 'Add parent category' }).click();
  expect(writes[1]).toMatchObject({
    name: 'add_parent_category',
    args: { p_event_id: 'now', p_name: 'Hospitality' },
  });
  await click(page, 'Done');
  await page.getByRole('button', { name: 'Finalise budget' }).click();
  const submit = page.locator('dialog').last().getByRole('button', { name: 'Finalise budget' });
  await expect(page.locator('dialog').last()).toContainText('₹98,000');
  await expect(page.locator('dialog').last()).toContainText('6 child categories · 2 with no allocation');
  await expect(submit).toBeDisabled();
  await page.locator('dialog').last().locator('input[type=checkbox]').check();
  await submit.click();
  await expect.poll(() => writes.length).toBe(3);
  expect(writes[2]).toMatchObject({ name: 'finalise_budget', args: { p_event_id: 'now' } });
  await expect(page.getByText('Budget finalised').first()).toBeVisible();
  // The lock comes from the database; reload as the app would after the event list refreshes.
  const lockedEvent = (views.v_events_by_year as { budget_locked_at?: string }[])[0];
  if (lockedEvent) lockedEvent.budget_locked_at = '2026-10-03T10:00:00Z';
  await page.reload();
  await expect(page.getByText('Total Committee Funds')).toBeVisible();
  await openBudget(page, 'Manage budget');
  await expect(page.getByText('Budget finalised').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Edit planned amount/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add parent category' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Rename Decor' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Overview' }).click();
  await page.locator('summary', { hasText: 'Child allocations' }).first().click();
  await expect(page.getByRole('button', { name: /^Edit planned amount/ })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Manage budget' }).click();
  await page.getByRole('button', { name: 'Unlock budget' }).click();
  const unlock = page.locator('dialog').last().getByRole('button', { name: 'Unlock budget' });
  await expect(unlock).toBeDisabled();
  await page.locator('[name=reason]').fill('Add a missing line');
  await unlock.click();
  await expect.poll(() => writes.length).toBe(4);
  expect(writes[3]).toMatchObject({ name: 'unlock_budget', args: { p_reason: 'Add a missing line' } });
});
test('budget: copy categories creates a draft event once', async ({ page }) => {
  const phone = (page.viewportSize()?.width ?? 1280) <= 760;
  const { writes } = await signIn(page, 'treasurer_admin');
  await openBudget(page, 'Manage budget');
  await click(page, phone ? 'Copy Categories' : 'Copy categories to new event');
  await expect(page.locator('dialog').last().locator('.bd-copy-tree')).toContainText('Drinking water');
  await expect(page.getByText('Every allocation starts blank')).toBeVisible();
  await page.locator('[name=name]').fill('Cultural Evening');
  await page.locator('[name=year]').selectOption('2027');
  await click(page, 'Create draft event');
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({
    name: 'copy_event',
    args: { p_source_event_id: 'now', p_year: 2027, p_name: 'Cultural Evening' },
  });
  expect(writes).toHaveLength(1);
});
for (const role of ['volunteer', 'member_auditor'] as const)
  test(`budget: ${role} sees committee totals but no Treasurer data or editing`, async ({ page }, info) => {
    const { calls, writes } = await signIn(page, role);
    await openBudget(page);
    await expect(page.getByRole('tab', { name: 'Manage budget' })).toHaveCount(0);
    await expect(page.locator('.bd-hero .headline strong span').first()).toHaveText('₹98,000');
    await expect(page.locator('.bd-hero .split')).toContainText('Remaining after spending');
    await expect(page.locator('.bd-hero .split')).toContainText('₹8,850');
    await expect(page.getByText('Pending claims')).toHaveCount(0);
    await expect(page.getByText('need attention')).toHaveCount(0);
    await expect(page.getByText('Overspent categories')).toHaveCount(0);
    await page.locator('summary', { hasText: 'Child allocations' }).first().click();
    await expect(page.getByRole('button', { name: /^Edit planned amount/ })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Categories' }).click();
    await expect(
      page.getByLabel('Filter by allocation status').locator('option[value=exceptions]'),
    ).toHaveCount(0);
    await expect(page.getByText('Over budget')).toHaveCount(0);
    await shown(page, 'Lighting').first().click();
    const drawer = page.locator('dialog.drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).not.toContainText('Pending claims');
    await expect(drawer.getByRole('button', { name: /^Edit planned amount/ })).toHaveCount(0);
    await page.screenshot({ path: info.outputPath(`budget-${role}.png`), animations: 'disabled' });
    expect(calls).not.toContain('v_cash_by_holder');
    expect(writes).toEqual([]);
  });
test('budget: auditor history shows old and new amounts and who changed them', async ({ page }) => {
  const { calls } = await signIn(page, 'member_auditor');
  await openBudget(page, 'Categories');
  await shown(page, 'Decor').first().click();
  const drawer = page.locator('dialog.drawer');
  await expect(drawer.getByText('Planned amount ₹45,000 → ₹50,000')).toBeVisible();
  await expect(drawer).toContainText('Treasurer fixture');
  expect(calls).toContain('v_budget_history');
  expect(calls).not.toContain('v_change_history');
});
test('budget: the event state is shown once, with only the lock state added by the module', async ({
  page,
}) => {
  await signIn(page, 'treasurer_admin');
  await openBudget(page);
  await expect(page.locator('.status.active')).toHaveCount(1);
  // Measure only after the entrance animations have finished.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const note = await page.locator('.bd-footnote').boundingBox();
  const hero = await page.locator('.bd-hero').boundingBox();
  expect(note && hero && note.y - (hero.y + hero.height)).toBeGreaterThanOrEqual(8);
});
test('budget: closed event is read-only', async ({ page }) => {
  await signIn(page, 'treasurer_admin');
  await page.getByLabel('Financial Year').selectOption('2025');
  await openBudget(page);
  await expect(page.getByText('This event is closed. Its budget is read-only.')).toBeVisible();
  await page.getByRole('tab', { name: 'Manage budget' }).click();
  await expect(page.getByText('Closed event', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Finalise budget' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Unlock budget' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add parent category' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Edit planned amount/ })).toHaveCount(0);
});

async function openAction(page: Page, isMobile: boolean, role: 'treasurer_admin' | 'volunteer') {
  const name = role === 'treasurer_admin' ? (isMobile ? 'Tasks' : 'Action Centre') : 'My Activity';
  await page.getByRole('button', { name, exact: true }).first().click();
  await expect(
    page.getByRole('tab', { name: role === 'treasurer_admin' ? /Pending actions/ : /Needs correction/ }),
  ).toBeVisible();
  // Rows and counters finish animating before anything is measured or captured.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}
const queueRow = (page: Page, name: RegExp) => page.getByRole('button', { name }).filter({ visible: true });
test('action centre: treasurer queue, summary cards, search and sorting', async ({
  page,
  isMobile,
}, info) => {
  await signIn(page, 'treasurer_admin');
  await openAction(page, isMobile, 'treasurer_admin');
  // 2 claims + 1 donation + 1 vendor payment; the sponsorship queue is empty and the linked direct expense is not listed.
  await expect(page.locator('.ac-count')).toContainText('4');
  const card = (name: string) => page.locator('.ac-card').filter({ hasText: name });
  await expect(card('Reimbursements').locator('strong')).toContainText('2');
  await expect(card('Donations').locator('strong')).toContainText('1');
  await expect(card('Sponsorships').locator('strong')).toContainText('0');
  await expect(card('Vendor payments').locator('strong')).toContainText('1');
  await expect(page.getByText('Direct Caterer')).toHaveCount(0);
  await expect(queueRow(page, /^Reimbursement, Volunteer fixture, ₹150,/)).toBeVisible();
  await expect(page.getByText(/days? waiting/).first()).toBeVisible();
  await expect(page.getByText('Explicit approval').first()).toBeVisible();
  await expect(page.getByText('Auto eligible').first()).toBeVisible();
  await expect(page.getByText(/exceptions? need review/)).toBeVisible();
  await checkWidth(page);
  await page.screenshot({
    path: info.outputPath('action-centre.png'),
    animations: 'disabled',
    fullPage: !isMobile,
  });
  // A summary card filters the queue; selecting it again clears the filter.
  await card('Donations').click();
  await expect(card('Donations')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.ac-row:not(.ac-heads)')).toHaveCount(1);
  await card('Donations').click();
  await expect(page.locator('.ac-row:not(.ac-heads)')).toHaveCount(4);
  await page.getByLabel('Filter by task type').selectOption('vendor');
  await expect(page.locator('.ac-row:not(.ac-heads)')).toHaveCount(1);
  await page.getByLabel('Filter by task type').selectOption('all');
  await page.getByLabel('Search tasks').fill('nothing matches');
  await expect(page.getByText('No matching items')).toBeVisible();
  await page.getByLabel('Search tasks').fill('big vendor');
  await expect(page.locator('.ac-row:not(.ac-heads)')).toHaveCount(1);
  await page.getByLabel('Search tasks').fill('');
  await page.getByLabel('Sort tasks').selectOption('highest');
  await expect(page.locator('.ac-row:not(.ac-heads)').first()).toContainText('₹6,000');
  await page.getByLabel('Sort tasks').selectOption('oldest');
  await expect(page.locator('.ac-row:not(.ac-heads)').first()).toContainText('Pending');
});
test('action centre: reimbursement thresholds, settlement and counters', async ({ page, isMobile }) => {
  const { writes, calls } = await signIn(page, 'treasurer_admin');
  await openAction(page, isMobile, 'treasurer_admin');
  // Below Rs 2,000: Settle, no explicit approval.
  await queueRow(page, /^Reimbursement, Volunteer fixture, ₹150,/).click();
  const drawer = page.locator('dialog.drawer');
  await expect(drawer.getByRole('button', { name: 'Settle', exact: true })).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Approve and Settle' })).toHaveCount(0);
  await drawer.getByRole('button', { name: 'Settle', exact: true }).click();
  await expect(page.getByLabel('I explicitly approve this reimbursement')).toHaveCount(0);
  const submit = page.locator('dialog').last().getByRole('button', { name: 'Settle', exact: true });
  await expect(submit).toBeDisabled();
  await page
    .locator('[name=payment_proof]')
    .setInputFiles({ name: 'p.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await page.locator('[name=paid]').scrollIntoViewIfNeeded();
  await page.locator('[name=paid]').check();
  const before = calls.filter((c) => c === 'v_reimbursement_requests').length;
  await submit.click();
  await expect(page.getByText('Reimbursement settled')).toBeVisible();
  expect(writes[0]).toMatchObject({ name: 'settle_claim', args: { p_claim_id: '2', p_approve: false } });
  // Everything that shows the queue is refreshed from the database after the action.
  await expect
    .poll(() => calls.filter((c) => c === 'v_reimbursement_requests').length)
    .toBeGreaterThan(before);
  await click(page, 'Done');
  await expect(page.getByRole('tab', { name: /Pending actions/ })).toBeVisible();
  // Rs 2,000 or more: Approve and Settle, with explicit approval.
  await queueRow(page, /^Reimbursement, Volunteer fixture, ₹2,000,/).click();
  await expect(drawer.getByRole('button', { name: 'Approve and Settle' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Approve and Settle' }).click();
  const approve = page.locator('dialog').last().getByRole('button', { name: 'Approve and Settle' });
  await page
    .locator('[name=payment_proof]')
    .setInputFiles({ name: 'p.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await page.locator('[name=paid]').scrollIntoViewIfNeeded();
  await page.locator('[name=paid]').check();
  await expect(approve).toBeDisabled();
  await page.locator('[name=approve]').check();
  await approve.click();
  await expect(page.getByText('Reimbursement approved and settled')).toBeVisible();
  expect(writes[1]).toMatchObject({ name: 'settle_claim', args: { p_claim_id: 'big', p_approve: true } });
});
test('action centre: return, reject with reasons and verify payments', async ({ page, isMobile }) => {
  const { writes } = await signIn(page, 'treasurer_admin');
  await openAction(page, isMobile, 'treasurer_admin');
  const drawer = page.locator('dialog.drawer');
  const dialog = () => page.locator('dialog').last();
  // Return a claim: the reason is mandatory.
  await queueRow(page, /^Reimbursement, Volunteer fixture, ₹150,/).click();
  await drawer.getByRole('button', { name: 'Return', exact: true }).click();
  await expect(dialog().getByRole('button', { name: 'Return claim' })).toBeDisabled();
  await page.locator('[name=reason]').fill('Bill is blurred');
  await dialog().getByRole('button', { name: 'Return claim' }).click();
  await expect(page.getByText('Claim returned')).toBeVisible();
  expect(writes[0]).toMatchObject({
    name: 'return_claim',
    args: { p_claim_id: '2', p_reason: 'Bill is blurred' },
  });
  await click(page, 'Done');
  // Verify a pending donation.
  await queueRow(page, /^Donation, Test donor,/).click();
  await expect(drawer.getByText('proof.jpg').first()).toBeVisible();
  await drawer.getByRole('button', { name: 'Confirm payment' }).click();
  await dialog().locator('input[type=checkbox]').check();
  await dialog().getByRole('button', { name: 'Confirm payment' }).click();
  await expect(page.getByText('Payment confirmed')).toBeVisible();
  expect(writes[1]).toMatchObject({
    name: 'verify_receipt',
    args: { p_kind: 'donation', p_payment_id: 'pay1' },
  });
  await click(page, 'Done');
  // Verify, then reject, a vendor payment.
  await queueRow(page, /^Vendor payment, Pending vendor,/).click();
  await drawer.getByRole('button', { name: 'Verify payment' }).click();
  await dialog().locator('input[type=checkbox]').check();
  await dialog().getByRole('button', { name: 'Confirm payment' }).click();
  await expect(page.getByText('Payment confirmed')).toBeVisible();
  expect(writes[2]).toMatchObject({ name: 'verify_volunteer_expense', args: { p_expense_id: 'x5' } });
  await click(page, 'Done');
  await queueRow(page, /^Vendor payment, Pending vendor,/).click();
  await drawer.getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(dialog().getByRole('button', { name: /^Reject/ })).toBeDisabled();
  await page.locator('[name=reason]').fill('No bill');
  await dialog()
    .getByRole('button', { name: /^Reject/ })
    .click();
  expect(writes[3]).toMatchObject({
    name: 'reject_pending_record',
    args: { p_kind: 'expense', p_id: 'x5', p_reason: 'No bill' },
  });
});
test('action centre: exceptions open the budget or the record, and history keeps outcomes', async ({
  page,
  isMobile,
}, info) => {
  await signIn(page, 'treasurer_admin');
  await openAction(page, isMobile, 'treasurer_admin');
  await page.getByRole('tab', { name: /Exceptions/ }).click();
  // Lighting and Other costs are over budget, Prasad is at risk once claims settle, Transport has no allocation.
  await expect(page.locator('.ac-row:not(.ac-heads)')).toHaveCount(5);
  await expect(shown(page, 'Over budget').first()).toBeVisible();
  await expect(shown(page, 'At risk')).toBeVisible();
  await expect(shown(page, 'Unbudgeted expense')).toBeVisible();
  await expect(shown(page, 'Evidence exception').first()).toBeVisible();
  await page.screenshot({
    path: info.outputPath('action-centre-exceptions.png'),
    animations: 'disabled',
    fullPage: !isMobile,
  });
  await page.locator('.ac-row', { hasText: 'Lighting' }).click();
  const drawer = page.locator('dialog.drawer');
  await expect(drawer.getByText('Pending claims')).toBeVisible();
  await drawer.getByRole('button', { name: 'View in Budget' }).click();
  await expect(page.getByRole('tab', { name: 'Categories' })).toBeVisible();
  await openAction(page, isMobile, 'treasurer_admin');
  await page.getByRole('tab', { name: /Exceptions/ }).click();
  await page.locator('.ac-row', { hasText: 'Evidence exception' }).first().click();
  await expect(page.locator('dialog.drawer').getByRole('heading', { name: 'Expense details' })).toBeVisible();
  await expect(page.locator('dialog.drawer')).toContainText('Anil Traders');
  await click(page, 'Close');
  await page.getByRole('tab', { name: 'History' }).click();
  await expect(page.getByLabel('Sort tasks')).toHaveValue('newest');
  await expect(shown(page, 'Approved – Settled')).toBeVisible();
  await expect(shown(page, 'Rejected').first()).toBeVisible();
  await expect(shown(page, 'Not found in bank statement')).toBeVisible();
});
test('action centre: volunteer sees only their own work, reasons and can resubmit', async ({
  page,
  isMobile,
}, info) => {
  const { writes, calls } = await signIn(page, 'volunteer');
  await openAction(page, isMobile, 'volunteer');
  await expect(page.getByRole('tab', { name: /Awaiting review/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Exceptions' })).toHaveCount(0);
  await expect(page.locator('.ac-card')).toHaveCount(0);
  await expect(page.locator('.ac-count')).toContainText('1');
  await expect(shown(page, 'Bill is unclear').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Settle/ })).toHaveCount(0);
  expect(calls).not.toContain('v_treasurer_action_queue');
  await checkWidth(page);
  await page.screenshot({
    path: info.outputPath('my-activity.png'),
    animations: 'disabled',
    fullPage: !isMobile,
  });
  await page.getByRole('tab', { name: /Awaiting review/ }).click();
  await expect(shown(page, 'Pending vendor')).toBeVisible();
  await page.getByRole('tab', { name: 'History' }).click();
  await expect(shown(page, 'Approved – Settled')).toBeVisible();
  await page.getByRole('tab', { name: /Needs correction/ }).click();
  await queueRow(page, /^Reimbursement, Volunteer fixture, ₹150, Returned/).click();
  await page.locator('dialog.drawer').getByRole('button', { name: 'Edit & resubmit' }).click();
  await page.locator('[name=amount]').fill('180');
  await page.getByLabel('Parent category').selectOption('p');
  await page.locator('[name=category]').selectOption('c');
  await page.locator('dialog').last().getByRole('button', { name: 'Resubmit claim' }).click();
  await expect(page.getByText('Claim resubmitted')).toBeVisible();
  expect(writes[0]).toMatchObject({ name: 'resubmit_claim', args: { p_claimed_amount_paise: 18000 } });
});
test('action centre: auditors never see review queues and closed events are read-only', async ({
  page,
  isMobile,
}) => {
  await signIn(page, 'member_auditor');
  await expect(page.getByRole('button', { name: 'Action Centre', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'My Activity', exact: true })).toHaveCount(0);
  if (isMobile) await expect(page.getByRole('button', { name: 'Tasks', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reports', exact: true }).first()).toBeVisible();
});
test('action centre: a closed event has no pending work', async ({ page, isMobile }) => {
  await signIn(page, 'treasurer_admin');
  await page.getByLabel('Financial Year').selectOption('2025');
  await openAction(page, isMobile, 'treasurer_admin');
  await expect(page.getByText('This event is closed')).toBeVisible();
  await expect(page.locator('.ac-card')).toHaveCount(0);
  await expect(page.getByText('All caught up')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Settle/ })).toHaveCount(0);
});
for (const role of ['treasurer_admin', 'volunteer'] as const)
  test(`action centre: ${role} dark theme`, async ({ page, isMobile }, info) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await signIn(page, role);
    await openAction(page, isMobile, role);
    await checkWidth(page);
    await page.screenshot({
      path: info.outputPath(`action-centre-${role}-dark.png`),
      animations: 'disabled',
      fullPage: !isMobile,
    });
    await page.locator('.ac-row:not(.ac-heads)').first().click();
    await expect(page.locator('dialog.drawer')).toBeVisible();
    await page.screenshot({
      path: info.outputPath(`action-centre-${role}-dark-detail.png`),
      animations: 'disabled',
    });
  });
