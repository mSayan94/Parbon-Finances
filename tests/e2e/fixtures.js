/**
 * Shared test rig: a fake Apps Script API, and the dataset the assertions are
 * built on.
 *
 * The dataset is not arbitrary. It is shaped to exercise every business rule in
 * the app at once, so that a regression in any of them shows up as a wrong
 * number on the dashboard rather than as a silent drift:
 *
 *   - a donor who paid fully, in CASH            (cash in hand)
 *   - a donor who paid part, by UPI              (partial status, bank money)
 *   - a donor who paid a VENDOR directly         (counts as both a donation and
 *                                                 an expense, and belongs to
 *                                                 neither cash nor bank)
 *   - a donor who has pledged and paid nothing   (pending, and the time-window
 *                                                 filters must not hide them)
 *   - a cash expense and a bank expense          (cash out vs bank out)
 *   - an opening balance carried forward         (fund balance)
 */
import { expect } from '@playwright/test';

export const API_URL = 'https://script.google.com/macros/s/TEST_DEPLOYMENT_ID/exec';
export const PASSCODE = 'test-passcode';

/** The device's local date, which is what the app means by "today". */
export function todayISO() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function makeData(today = todayISO()) {
  const year = new Date().getFullYear();
  return {
    donations: [
      {
        row: 2, sl: 1, year, category: 'Internal Volunteer', donorName: 'Alice Sen',
        block: 'A', flat: '101', committedAmount: 10000,
        receivedBankAmount: 10000, balanceDue: 0, paymentDate: today, paymentMode: 'Cash',
        status: 'Received in Full', notes: '', receivedDirectAmount: 0, receivedAmount: 10000,
      },
      {
        row: 3, sl: 2, year, category: 'External Devotee', donorName: 'Bimal Roy',
        block: 'B', flat: '202', committedAmount: 5000,
        receivedBankAmount: 2000, balanceDue: 3000, paymentDate: today, paymentMode: 'UPI',
        status: 'Partially Received', notes: '', receivedDirectAmount: 0, receivedAmount: 2000,
      },
      {
        // Paid the idol maker directly. Never touched the bank or the cash box.
        row: 4, sl: 3, year, category: 'Sponsorship', donorName: 'Chitra Devi',
        block: 'C', flat: '303', committedAmount: 20000,
        receivedBankAmount: 0, balanceDue: 5000, paymentDate: today, paymentMode: '',
        status: 'Partially Received', notes: '', receivedDirectAmount: 15000, receivedAmount: 15000,
      },
      {
        row: 5, sl: 4, year, category: 'Internal Volunteer', donorName: 'Dipak Ghosh',
        block: 'D', flat: '404', committedAmount: 3000,
        receivedBankAmount: 0, balanceDue: 3000, paymentDate: '', paymentMode: '',
        status: 'Pending', notes: '', receivedDirectAmount: 0, receivedAmount: 0,
      },
    ],
    expenses: [
      {
        row: 2, date: today, year, category: 'Pandal', vendor: 'Sarkar Decorators',
        stage: 'Advance', amount: 8000, mode: 'Bank Transfer', voucherRef: 'V1',
        fundedBy: 'Bank Account', donorName: '', notes: '',
      },
      {
        row: 3, date: today, year, category: 'Dhaki', vendor: 'Dhaki Group',
        stage: 'Advance', amount: 4000, mode: 'Cash', voucherRef: 'V2',
        fundedBy: 'Bank Account', donorName: '', notes: '',
      },
      {
        row: 4, date: today, year, category: 'Idol', vendor: 'Kumartuli Studio',
        stage: 'Full Payment', amount: 15000, mode: 'Bank Transfer', voucherRef: 'V3',
        fundedBy: 'Direct Donor Payment', donorName: 'Chitra Devi', notes: '',
      },
    ],
    categories: [
      { name: 'Pandal', budgetAmount: 30000, actualSpent: 8000 },
      { name: 'Idol', budgetAmount: 20000, actualSpent: 15000 },
      { name: 'Dhaki', budgetAmount: 6000, actualSpent: 4000 },
    ],
    openingBalance: 12000,
    receiptsCash: 10000,
    payments: [
      { id: 'PAY-0001', date: today, year, donorName: 'Alice Sen', category: 'Internal Volunteer', amount: 10000, mode: 'Cash', type: 'Payment', recordedAt: 2, notes: '' },
      { id: 'PAY-0002', date: today, year, donorName: 'Bimal Roy', category: 'External Devotee', amount: 2000, mode: 'UPI', type: 'Payment', recordedAt: 1, notes: '' },
    ],
  };
}

/**
 * Every figure the dashboard is supposed to show, derived by hand from the
 * dataset above rather than by re-running the app's own arithmetic — otherwise
 * a bug in the rule would simply be mirrored in the expectation.
 *
 *   pledged   10000 + 5000 + 20000 + 3000            = 38000
 *   collected 10000 + 2000 + 15000 + 0               = 27000
 *   pending   38000 - 27000                          = 11000
 *   spent     8000 + 4000 + 15000                    = 27000
 *   balance   12000 carried + 27000 in - 27000 out   = 12000
 *   cash in   10000 cash received                    = 10000
 *   cash out  4000 (the Dhaki payment; the direct
 *             donor payment is not cash)             =  4000
 *   cash      10000 - 4000                           =  6000
 *   bank      12000 balance - 6000 cash              =  6000
 *   budget    30000 + 20000 + 6000                   = 56000
 *   remaining 56000 - 27000                          = 29000
 *   collected% round(27000 / 38000 * 100)            =    71
 *   utilised% round(27000 / 56000 * 100)             =    48
 *   today in  10000 + 2000 cash/UPI + 15000 direct   = 27000
 *   today out 8000 + 4000 + 15000                    = 27000
 */
export const EXPECTED = {
  balance: '₹12,000',
  bank: '₹6,000',
  cash: '₹6,000',
  pledged: '₹38,000',
  collected: '₹27,000',
  pending: '₹11,000',
  budget: '₹56,000',
  spent: '₹27,000',
  remaining: '₹29,000',
  pctCollected: '71% collected',
  pctUtil: '48%',
  todayIn: '+₹27,000',
  todayOut: '−₹27,000',
  todayNet: 'Net +₹0',
};

/**
 * Stand in for the Apps Script deployment.
 *
 * Returns a handle whose `.requests` holds every parsed request body, so a test
 * can assert on what the app actually sent, and whose `.fail()` / `.restore()`
 * simulate the backend going away.
 */
export async function mockApi(page, { data = makeData(), passcode = PASSCODE } = {}) {
  // Every test that mocks the API also wants the fonts served locally; see
  // mockFonts above for why. Harmless to call twice.
  await mockFonts(page);

  const state = {
    requests: [],
    data,
    mode: 'ok', // 'ok' | 'network' | 'auth' | 'locked' | 'html'
    writeResult: { ok: true, row: 99 },
  };

  await page.route('https://script.google.com/**', async (route) => {
    const request = route.request();
    let body = {};
    try {
      body = JSON.parse(request.postData() || '{}');
    } catch (e) {
      /* recorded below as an unparseable request */
    }
    state.requests.push({ method: request.method(), headers: request.headers(), body });

    if (state.mode === 'network') return route.abort('failed');

    const json = (payload, status = 200) =>
      route.fulfill({
        status,
        // The real endpoint answers with a wildcard ACAO; without it here the
        // browser would reject the response and the test would be measuring
        // the mock rather than the app.
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
      });

    if (state.mode === 'html') {
      return route.fulfill({
        status: 200,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/html' },
        body: '<!doctype html><title>Error</title><p>Sorry, the file you have requested does not exist.',
      });
    }
    if (state.mode === 'locked') return json({ ok: false, error: 'locked', message: 'Too many wrong tries. Try again in 5 minutes.' });
    if (state.mode === 'auth' || body.passcode !== passcode) return json({ ok: false, error: 'auth', message: 'Wrong passcode.' });

    switch (body.action) {
      case 'ping':
        return json({ ok: true, data: { service: 'Parbon Fund Tracker API' } });
      case 'getAllData':
        return json({ ok: true, data: state.data });
      case 'addDonation':
      case 'updateDonation':
      case 'deleteDonation':
      case 'addExpense':
      case 'updateExpense':
      case 'deleteExpense':
        return json({ ok: true, data: state.writeResult });
      default:
        return json({ ok: false, error: 'unknown_action', message: 'Unknown action: ' + body.action });
    }
  });

  return {
    get requests() { return state.requests; },
    lastRequest: () => state.requests[state.requests.length - 1],
    requestsFor: (action) => state.requests.filter((r) => r.body.action === action),
    setMode: (mode) => { state.mode = mode; },
    setData: (d) => { state.data = d; },
    setWriteResult: (r) => { state.writeResult = r; },
    clear: () => { state.requests.length = 0; },
  };
}

/**
 * Serve the Google Fonts stylesheet and font files locally.
 *
 * Two reasons, and the second is the important one:
 *   - Speed. index.html loads the stylesheet with a render-blocking <link>, so
 *     every page load in the suite would otherwise wait on a real request to
 *     fonts.googleapis.com.
 *   - Honesty. A suite that silently depends on the network passes or fails for
 *     reasons that have nothing to do with this app.
 *
 * The CSS is shaped exactly like Google's — a `/* latin *\/` comment above each
 * @font-face block — because the dashboard snapshot parses that shape to inline
 * the fonts, and a differently-shaped stylesheet would skip that code path.
 */
export async function mockFonts(page) {
  await page.route('https://fonts.googleapis.com/**', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/css' },
      body: [
        '/* latin-ext */',
        "@font-face { font-family: 'Inter'; font-style: normal; font-weight: 400;",
        "  src: url(https://fonts.gstatic.com/s/inter/test-latin-ext.woff2) format('woff2');",
        '  unicode-range: U+0100-02AF; }',
        '/* latin */',
        "@font-face { font-family: 'Inter'; font-style: normal; font-weight: 400;",
        "  src: url(https://fonts.gstatic.com/s/inter/test-latin.woff2) format('woff2');",
        '  unicode-range: U+0000-00FF; }',
      ].join('\n'),
    })
  );
  await page.route('https://fonts.gstatic.com/**', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'font/woff2' },
      // Not a real font — nothing here renders text from it, and the snapshot
      // only needs the bytes to base64-encode without throwing.
      body: Buffer.from('wOFF2-not-a-real-font'),
    })
  );
}

/** Pretend the passcode (and endpoint) were entered on a previous visit. */
export async function seedCredentials(page, { url = API_URL, passcode = PASSCODE } = {}) {
  await page.addInitScript(
    ([u, p]) => {
      try {
        localStorage.setItem('pf-api-url', u);
        localStorage.setItem('pf-passcode', p);
      } catch (e) {}
    },
    [url, passcode]
  );
}

/**
 * Wait until the lock screen has actually gone.
 *
 * Note what is NOT a signal that the app is unlocked: the dashboard being
 * visible. index.html renders the dashboard with zeros at boot, before any
 * request is made, and the lock screen is simply an opaque layer on top of it.
 * So `expect('.d-hero-amt').toBeVisible()` passes even while the app is locked,
 * and any test using it as a gate silently asserts nothing.
 */
export async function expectUnlocked(page) {
  const lock = page.locator('.pf-lock');
  if (await lock.count()) await expect(lock).not.toHaveClass(/open/);
}

/** Open the app, already unlocked, and wait for the sheet to have answered. */
export async function openUnlocked(page, opts = {}) {
  await mockFonts(page);
  const api = await mockApi(page, opts);
  await seedCredentials(page, opts);
  await page.goto('./');
  // Wait for a real answer, not for the zero-filled first paint.
  await expect.poll(() => api.requestsFor('getAllData').length, { timeout: 15000 }).toBeGreaterThan(0);
  await expect(page.locator('.pf-lock')).toHaveCount(0); // never even built: credentials were already there
  await expect(page.locator('.d-hero-amt')).toBeVisible();
  return api;
}

/** Remove any service worker and cached shell left behind by another test. */
export async function resetWorkers(page) {
  await page.evaluate(async () => {
    if (navigator.serviceWorker) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if (window.caches) {
      const names = await caches.keys();
      await Promise.all(names.map((n) => caches.delete(n)));
    }
  });
}
