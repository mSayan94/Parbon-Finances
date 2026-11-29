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

export const SHEET_ID = 'TEST_SHEET_ID_abc123XYZ789qq';
export const CLIENT_ID = 'test-client.apps.googleusercontent.com';
export const TOKEN = 'test-access-token';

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

/* =====================================================================
   A FAKE GOOGLE
   Two pieces: Google Identity Services (the sign-in pop-up, which hands out an
   access token) and an in-memory spreadsheet that answers the real Sheets REST
   shapes. Because js/backend.js is the code under test, the fake has to behave
   like the real API where it matters: trailing empty cells and rows are
   trimmed, dates come back as serial numbers, and a write to an A1 range lands
   in exactly those cells.
===================================================================== */
const toSerial = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000) + 25569;
};

/** The dataset above, laid out as the real tabs lay it out. */
export function makeSheets(data = makeData()) {
  const year = new Date().getFullYear();
  const grid = (rows) => rows.map((r) => r.slice());
  return {
    Donations: [['SL', 'Year', 'Category', 'Name'], ...grid(data.donations.map((d) => [
      d.sl, d.year, d.category, d.donorName, d.block, d.flat, d.committedAmount, d.receivedBankAmount,
      d.balanceDue, d.paymentDate ? toSerial(d.paymentDate) : '', d.paymentMode, d.status, d.notes,
      d.receivedDirectAmount, d.receivedAmount]))],
    Expenses: [['Date', 'Year', 'Category'], ...grid(data.expenses.map((e) => [
      toSerial(e.date), e.year, e.category, e.vendor, e.stage, e.amount, e.mode, e.voucherRef,
      e.fundedBy, e.donorName, e.notes]))],
    Budget: [['Year', 'Category', 'Budgeted', 'Actual'], ...data.categories.map((c) => [year, c.name, c.budgetAmount, c.actualSpent])],
    'Bank Ledger': [
      ['Date', 'Year', 'Type', 'Description', 'Party', 'Inflow'],
      ['', year - 1, 'Opening Balance', 'Carried forward', '', data.openingBalance],
    ],
    'Payments Log': [
      ['Payment ID', 'Date', 'Puja Year', 'Donor', 'Category', 'Amount', 'Mode', 'Type', 'Recorded At', 'Notes'],
      ...data.payments.map((p) => [p.id, toSerial(p.date), p.year, p.donorName, p.category, p.amount, p.mode,
        p.type, 45000 + p.recordedAt / 1000, p.notes]),
    ],
  };
}

const colNum = (letters) => letters.split('').reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);

/** "'Bank Ledger'!C2:F" -> {sheet, c1, r1, c2, r2}. A missing end row means "to the bottom". */
function parseA1(range) {
  const [rawSheet, ref] = range.split('!');
  const sheet = rawSheet.replace(/^'|'$/g, '');
  const m = ref.match(/^([A-Z]+)(\d*)(?::([A-Z]+)(\d*))?$/);
  if (!m) throw new Error('fake sheets cannot parse range ' + range);
  const c1 = colNum(m[1]);
  const r1 = m[2] ? Number(m[2]) : 1;
  // "A5:K5" ends at 5; "A2:O" and "A:A" run to the bottom; a lone "H5" is one cell.
  const r2 = m[4] ? Number(m[4]) : m[3] ? Infinity : r1;
  return { sheet, c1, r1, c2: m[3] ? colNum(m[3]) : c1, r2 };
}

export async function mockApi(page, { data = makeData() } = {}) {
  await mockFonts(page);
  const state = { sheets: makeSheets(data), nextSheetId: 100, mode: 'ok', requests: [], writes: [], clears: [], structure: [] };

  // --- Google Identity Services -------------------------------------------
  await page.route('https://accounts.google.com/gsi/client', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' },
      body: `window.__gsi = { calls: [], revoked: 0 };
window.google = { accounts: { oauth2: {
  initTokenClient: function (cfg) { return { requestAccessToken: function (o) {
    window.__gsi.calls.push({ client_id: cfg.client_id, scope: cfg.scope, prompt: o && o.prompt });
    setTimeout(function () {
      if (window.__gsiDeny) cfg.error_callback({ type: 'popup_closed', message: 'Popup window closed' });
      else cfg.callback({ access_token: '${TOKEN}', expires_in: 3600 });
    }, 10);
  } }; },
  revoke: function (t, cb) { window.__gsi.revoked++; if (cb) cb(); }
} } };`,
    })
  );

  // --- Sheets API ----------------------------------------------------------
  const read = (a) => {
    const rows = state.sheets[a.sheet] || [];
    const out = [];
    for (let r = a.r1; r <= Math.min(a.r2, rows.length); r++) {
      const row = [];
      for (let c = a.c1; c <= a.c2; c++) { const v = (rows[r - 1] || [])[c - 1]; row.push(v === undefined ? '' : v); }
      out.push(row);
    }
    // Real Sheets drops trailing empty cells in each row, and trailing empty rows.
    out.forEach((row) => { while (row.length && row[row.length - 1] === '') row.pop(); });
    while (out.length && out[out.length - 1].length === 0) out.pop();
    return out;
  };
  const put = (a, values) => {
    const rows = (state.sheets[a.sheet] = state.sheets[a.sheet] || []);
    values.forEach((vr, i) => vr.forEach((v, j) => {
      const R = a.r1 + i, C = a.c1 + j;
      while (rows.length < R) rows.push([]);
      while (rows[R - 1].length < C) rows[R - 1].push('');
      rows[R - 1][C - 1] = v;
    }));
  };
  const blank = (a) => {
    const rows = state.sheets[a.sheet] || [];
    for (let r = a.r1; r <= Math.min(a.r2, rows.length); r++)
      for (let c = a.c1; c <= a.c2; c++) if (rows[r - 1] && c - 1 < rows[r - 1].length) rows[r - 1][c - 1] = '';
  };

  await page.route('https://sheets.googleapis.com/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    state.requests.push({ method: req.method(), path: url.pathname, query: url.search, body, headers: req.headers() });
    const json = (payload, status = 200) => route.fulfill({ status, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });

    if (state.mode === 'network') return route.abort('failed');
    if (req.headers().authorization !== 'Bearer ' + TOKEN) return json({ error: { code: 401, message: 'Invalid Credentials' } }, 401);
    if (state.mode === 'forbidden') return json({ error: { code: 403, message: 'The caller does not have permission' } }, 403);
    if (!url.pathname.includes(SHEET_ID)) return json({ error: { code: 404, message: 'Requested entity was not found.' } }, 404);

    const path = url.pathname.replace('/v4/spreadsheets/' + SHEET_ID, '');
    if (path === '' && req.method() === 'GET') {
      return json({
        properties: { timeZone: 'Asia/Kolkata', title: 'Test accounts' },
        sheets: Object.keys(state.sheets).map((t, i) => ({ properties: { sheetId: i + 1, title: t } })),
      });
    }
    if (path === '/values:batchGet') {
      const ranges = url.searchParams.getAll('ranges');
      return json({ valueRanges: ranges.map((r) => ({ range: r, values: read(parseA1(r)) })) });
    }
    if (path === '/values:batchUpdate') {
      body.data.forEach((d) => { state.writes.push({ range: d.range, values: d.values }); put(parseA1(d.range), d.values); });
      return json({ totalUpdatedCells: 1 });
    }
    if (path === '/values:batchClear') {
      body.ranges.forEach((r) => { state.clears.push(r); blank(parseA1(r)); });
      return json({ clearedRanges: body.ranges });
    }
    if (path === ':batchUpdate') {
      state.structure.push(...body.requests);
      const replies = body.requests.map((r) => {
        if (r.addSheet) { state.sheets[r.addSheet.properties.title] = []; return { addSheet: { properties: { sheetId: state.nextSheetId++, title: r.addSheet.properties.title } } }; }
        return {};
      });
      return json({ replies });
    }
    return json({ error: { code: 400, message: 'fake sheets does not handle ' + path } }, 400);
  });

  return {
    get requests() { return state.requests; },
    get writes() { return state.writes; },
    get clears() { return state.clears; },
    get structure() { return state.structure; },
    sheets: state.sheets,
    cells: (sheet) => state.sheets[sheet] || [],
    reads: () => state.requests.filter((r) => r.path.endsWith('/values:batchGet')),
    setMode: (m) => { state.mode = m; },
    setData: (d) => { Object.assign(state.sheets, makeSheets(d)); },
    clear: () => { state.requests.length = 0; state.writes.length = 0; state.clears.length = 0; },
    /** Writes that touched a given tab, as {range, values}. */
    writesTo: (tab) => state.writes.filter((w) => w.range.replace(/^'|'(?=!)/g, '').startsWith(tab + '!')),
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

/** Pretend sign-in was done on a previous visit: the IDs are remembered and Google
 *  will hand back a token silently. */
export async function seedCredentials(page, { signedIn = true, client = CLIENT_ID, sheet = SHEET_ID } = {}) {
  await page.addInitScript(([c, sh, si]) => {
    try {
      if (c) localStorage.setItem('pf-client-id', c);
      if (sh) localStorage.setItem('pf-sheet-id', sh);
      if (si) localStorage.setItem('pf-signed-in', '1');
    } catch (e) {}
  }, [client, sheet, signedIn]);
}

/** The sign-in screen has gone. NOT "the dashboard is visible": index.html paints
 *  the dashboard with zeros at boot and the sign-in screen sits on top of it. */
export async function expectUnlocked(page) {
  const lock = page.locator('.pf-lock');
  if (await lock.count()) await expect(lock).not.toHaveClass(/open/);
}

/** Open the app already signed in, and wait for the sheet to have answered. */
export async function openUnlocked(page, opts = {}) {
  const api = await mockApi(page, opts);
  await seedCredentials(page, opts);
  await page.goto('./');
  await expect.poll(() => api.reads().length, { timeout: 15000 }).toBeGreaterThan(0);
  await expect(page.locator('.pf-lock.open')).toHaveCount(0);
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
