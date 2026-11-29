/**
 * Parbon Fund Tracker — the spreadsheet logic, ported from Code.gs.
 *
 * Same sheets, same columns, same business rules as the Apps Script it
 * replaces; the difference is that it now runs in the browser against the
 * Sheets API (js/google.js). gsRun(name, ...args) keeps its name and shape, so
 * index.html did not have to change how it calls any of this.
 *
 * Like the original, it only ever writes the INPUT cells of a row. It never
 * touches the formula cells (Balance Due, Status, Total Received on Donations)
 * and never inserts or deletes rows, so the Bank Ledger's positional mirror
 * formulas keep working exactly as before.
 *
 * Two things differ from Apps Script, deliberately:
 *   - No LockService. Writes from this device are serialised through a promise
 *     queue below, which covers the realistic case (one treasurer). Two devices
 *     saving in the same second can still race, as could any client-side app.
 *   - Dates are read as spreadsheet serial numbers and converted by plain
 *     arithmetic, so there is no timezone round-trip at all (the old
 *     off-by-one-day bug came from exactly that).
 */
(function () {
  'use strict';

  var S = function () { return self.PF.sheets; };
  var PAYMENTS_SHEET = 'Payments Log';
  var PAYMENTS_HEADERS = ['Payment ID', 'Date', 'Puja Year', 'Donor', 'Category', 'Amount (₹)', 'Mode', 'Type', 'Recorded At', 'Notes'];

  /* ---------------------------------------------------------------
     SMALL HELPERS
  --------------------------------------------------------------- */
  function pad(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2);
  }

  /** Spreadsheet serial -> 'YYYY-MM-DD'. Pure calendar arithmetic, no timezone. */
  function serialToISO(v) {
    if (typeof v === 'number') return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000).toISOString().slice(0, 10);
    return v || null;
  }
  function serialToMs(v) {
    return typeof v === 'number' ? Math.round((v - 25569) * 86400000) : 0;
  }
  function parseDate(s) {
    // Handed to Sheets as the plain ISO string; USER_ENTERED parses it as that
    // exact calendar date.
    return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? String(s) : '';
  }
  function num(v) { return Number(v) || 0; }
  function cell(row, i) { var v = row[i]; return v === undefined || v === null ? '' : v; }
  function pick(row, i) { return cell(row, i); }
  function norm(s) { return String(s || '').trim().toLowerCase(); }

  var tzCache = null;
  var titlesCache = null;
  async function meta() {
    var m = await S().meta();
    tzCache = (m.properties && m.properties.timeZone) || 'UTC';
    titlesCache = {};
    (m.sheets || []).forEach(function (s) { titlesCache[s.properties.title] = s.properties.sheetId; });
    return m;
  }
  /** "yyyy-MM-dd HH:mm:ss" as the SPREADSHEET's clock reads, so a Recorded At
   *  typed in lands on the right instant whatever timezone the phone is in. */
  function nowInSheetTz() {
    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tzCache || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date()).reduce(function (o, p) { o[p.type] = p.value; return o; }, {});
    return parts.year + '-' + parts.month + '-' + parts.day + ' ' + parts.hour + ':' + parts.minute + ':' + parts.second;
  }

  /** Writes are queued so two taps never interleave their read-modify-write. */
  var queue = Promise.resolve();
  function serial(fn) {
    var run = queue.then(fn, fn);
    queue = run.catch(function () {});
    return run;
  }

  function q(title) { return "'" + title + "'"; }

  /* ---------------------------------------------------------------
     READ
  --------------------------------------------------------------- */
  /** Donations: rows 2.. until the first blank Name, exactly as Code.gs did. */
  function donationRows(raw) {
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      if (cell(raw[i], 3) === '') break;
      out.push(raw[i]);
    }
    return out;
  }

  function mapDonations(raw) {
    return donationRows(raw).map(function (r, i) {
      return {
        row: i + 2, sl: pick(r, 0), year: pick(r, 1), category: pick(r, 2), donorName: pick(r, 3),
        block: pick(r, 4), flat: pick(r, 5),
        committedAmount: num(r[6]), receivedBankAmount: num(r[7]), balanceDue: num(r[8]),
        paymentDate: serialToISO(r[9]), paymentMode: pick(r, 10), status: pick(r, 11),
        notes: pick(r, 12), receivedDirectAmount: num(r[13]), receivedAmount: num(r[14]),
      };
    }).filter(function (d) { return d.donorName; });
  }

  function mapExpenses(raw) {
    var rows = [];
    for (var i = 0; i < raw.length; i++) { if (cell(raw[i], 2) === '') break; rows.push(raw[i]); }
    return rows.map(function (r, i) {
      return {
        row: i + 2, date: serialToISO(r[0]), year: pick(r, 1), category: pick(r, 2), vendor: pick(r, 3),
        stage: pick(r, 4), amount: num(r[5]), mode: pick(r, 6), voucherRef: pick(r, 7),
        fundedBy: r[8] || 'Bank Account', donorName: pick(r, 9), notes: pick(r, 10),
      };
    }).filter(function (e) { return e.category; });
  }

  /** The MOST RECENT year in Budget, not the calendar year. */
  function mapCategories(raw) {
    var latest = 0, i;
    for (i = 0; i < raw.length; i++) {
      var y = Number(raw[i][0]);
      if (raw[i][1] && y > latest) latest = y;
    }
    var out = [];
    for (i = 0; i < raw.length; i++) {
      if (Number(raw[i][0]) === latest && raw[i][1]) {
        out.push({ name: raw[i][1], budgetAmount: num(raw[i][2]), actualSpent: num(raw[i][3]) });
      }
    }
    return out;
  }

  function mapPayments(raw) {
    return raw.filter(function (r) { return cell(r, 0) !== '' || cell(r, 3) !== ''; }).map(function (r) {
      return {
        id: pick(r, 0), date: serialToISO(r[1]), year: pick(r, 2), donorName: pick(r, 3), category: pick(r, 4),
        amount: num(r[5]), mode: pick(r, 6), type: pick(r, 7), recordedAt: serialToMs(r[8]), notes: pick(r, 9),
      };
    });
  }

  function isCash(mode) { return norm(mode) === 'cash'; }

  /** Opening Balance rows in the Bank Ledger: Type (C) = 'Opening Balance', inflow in F. */
  function openingFrom(raw) {
    var sum = 0;
    raw.forEach(function (r) { if (r[0] === 'Opening Balance') sum += num(r[3]); });
    return sum;
  }

  async function readAll() {
    await meta();
    var hasLog = !!titlesCache[PAYMENTS_SHEET];
    var ranges = ['Donations!A2:O', 'Expenses!A2:K', 'Budget!A1:D', "'Bank Ledger'!C2:F"];
    if (hasLog) ranges.push(q(PAYMENTS_SHEET) + '!A2:J');
    var v = await S().read(ranges);
    return {
      hasLog: hasLog,
      donations: mapDonations(v[0]),
      expensesRaw: v[1],
      expenses: mapExpenses(v[1]),
      categories: mapCategories(v[2]),
      openingBalance: openingFrom(v[3]),
      payments: hasLog ? mapPayments(v[4]) : null,
    };
  }

  /** Before the log exists: the rows it WILL be seeded with. */
  function backfillFrom(donations) {
    return donations.filter(function (d) { return d.receivedBankAmount > 0; }).map(function (d) {
      return {
        id: null, date: d.paymentDate || '', year: d.year, donorName: d.donorName, category: d.category,
        amount: d.receivedBankAmount, mode: d.paymentMode || '', type: 'Backfill', recordedAt: 0, notes: '',
      };
    });
  }

  async function getAllData() {
    var d = await readAll();
    var all = d.payments || backfillFrom(d.donations);
    var cutoff = new Date(Date.now() - 7 * 86400000);
    var cutoffStr = cutoff.getFullYear() + '-' + pad(cutoff.getMonth() + 1, 2) + '-' + pad(cutoff.getDate(), 2);
    return {
      donations: d.donations,
      expenses: d.expenses,
      categories: d.categories,
      openingBalance: d.openingBalance,
      receiptsCash: all.reduce(function (s, p) { return isCash(p.mode) ? s + p.amount : s; }, 0),
      payments: all.filter(function (p) { return p.date && String(p.date) >= cutoffStr && p.amount !== 0; })
        .sort(function (a, b) { return b.recordedAt - a.recordedAt; }),
    };
  }

  /* ---------------------------------------------------------------
     PAYMENTS LOG
  --------------------------------------------------------------- */
  /** Creates the log if it is missing, seeded with what each donor has already
   *  paid. Must run BEFORE the Donations sheet is changed, or the seed would
   *  already include the payment about to be logged. Returns the next row. */
  async function ensureLog(donations) {
    if (!titlesCache) await meta();
    if (titlesCache[PAYMENTS_SHEET]) return null;
    var made = await S().structure([{ addSheet: { properties: { title: PAYMENTS_SHEET, gridProperties: { frozenRowCount: 1 } } } }]);
    var id = made.replies[0].addSheet.properties.sheetId;
    titlesCache[PAYMENTS_SHEET] = id;
    var fmt = function (col, type, pattern) {
      return { repeatCell: {
        range: { sheetId: id, startRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 },
        cell: { userEnteredFormat: { numberFormat: { type: type, pattern: pattern } } },
        fields: 'userEnteredFormat.numberFormat' } };
    };
    await S().structure([
      { repeatCell: { range: { sheetId: id, startRowIndex: 0, endRowIndex: 1 },
        cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat.bold' } },
      fmt(1, 'DATE', 'dd-mmm-yyyy'), fmt(5, 'NUMBER', '#,##0'), fmt(8, 'DATE_TIME', 'dd-mmm-yyyy hh:mm'),
    ]);
    await S().write([{ range: q(PAYMENTS_SHEET) + '!A1', values: [PAYMENTS_HEADERS] }]);
    var seed = backfillFrom(donations).map(function (p) {
      return { date: p.date, year: p.year, donor: p.donorName, category: p.category, amount: p.amount,
        mode: p.mode, type: 'Backfill', notes: 'Already received when the log was created' };
    });
    if (seed.length) await appendPayments(seed);
    return true;
  }

  /** One row per payment, appended after the last used row. */
  async function appendPayments(list) {
    if (!list.length) return;
    var colA = (await S().read([q(PAYMENTS_SHEET) + '!A:A']))[0];
    var next = colA.length + 1;               // rows used so far, header included
    var stamp = nowInSheetTz();
    var rows = list.map(function (p, i) {
      var seq = next - 1 + i;                 // same numbering Code.gs used: row - 1
      return ['PAY-' + new Date().getFullYear() + '-' + pad(seq, 4), p.date || '', p.year || new Date().getFullYear(),
        p.donor || '', p.category || '', num(p.amount), p.mode || '', p.type || 'Payment', stamp, p.notes || ''];
    });
    await S().write([{ range: q(PAYMENTS_SHEET) + '!A' + next, values: rows }]);
  }

  async function currentPayments() {
    var v = await S().read([q(PAYMENTS_SHEET) + '!A2:J']);
    return mapPayments(v[0]);
  }

  /* ---------------------------------------------------------------
     WRITE — Donations
  --------------------------------------------------------------- */
  function addDonation(data) {
    return serial(async function () {
      var d = await readAll();
      await ensureLog(d.donations);
      var year = new Date().getFullYear();
      var today = todayStr();
      var nameNorm = norm(data.donorName);
      var existing = nameNorm ? d.donations.filter(function (x) {
        return Number(x.year) === year && norm(x.donorName) === nameNorm;
      })[0] : null;

      if (existing) {
        var addedNow = num(data.receivedAmount);
        var newReceived = existing.receivedBankAmount + addedNow;
        var newCommitted = num(data.committedAmount) > existing.committedAmount ? num(data.committedAmount) : existing.committedAmount;
        var mergedNotes = [existing.notes, data.notes].filter(Boolean).join(' | ');
        var payDate = parseDate(data.paymentDate) || (addedNow > 0 ? today : '');
        var r = existing.row;
        await S().write([
          { range: 'Donations!C' + r + ':H' + r, values: [[
            data.category || existing.category, existing.donorName,
            data.block || existing.block || '', data.flat || existing.flat || '', newCommitted, newReceived]] },
          { range: 'Donations!J' + r + ':K' + r, values: [[
            payDate || existing.paymentDate || '', data.paymentMode || existing.paymentMode || '']] },
          { range: 'Donations!M' + r, values: [[mergedNotes]] },
        ]);
        if (addedNow > 0) {
          await appendPayments([{ date: payDate, year: year, donor: existing.donorName,
            category: data.category || existing.category, amount: addedNow,
            mode: data.paymentMode || existing.paymentMode || '', type: 'Payment', notes: data.notes || '' }]);
        }
        return { ok: true, row: r, merged: true, addedNow: addedNow, newReceivedTotal: newReceived,
          committedTotal: newCommitted, donorName: existing.donorName };
      }

      // New donor: first blank Name, found against the sheet's own rows.
      var colD = (await S().read(['Donations!D2:D']))[0];
      var row = 2;
      while (row - 2 < colD.length && cell(colD[row - 2], 0) !== '') row++;
      var nextSl = d.donations.length + 1;
      var received = num(data.receivedAmount);
      var pd = parseDate(data.paymentDate) || (received > 0 ? today : '');
      await S().write([
        { range: 'Donations!A' + row + ':H' + row, values: [[
          nextSl, year, data.category || '', data.donorName || '', data.block || '', data.flat || '',
          num(data.committedAmount), received]] },
        { range: 'Donations!J' + row + ':K' + row, values: [[pd, data.paymentMode || '']] },
        { range: 'Donations!M' + row, values: [[data.notes || '']] },
      ]);
      if (received > 0) {
        await appendPayments([{ date: pd, year: year, donor: data.donorName, category: data.category,
          amount: received, mode: data.paymentMode || '', type: 'Payment', notes: data.notes || '' }]);
      }
      return { ok: true, row: row, merged: false };
    });
  }

  /** Editing sets absolute values, so the change in "received" is logged as a
   *  payment (up) or a correction (down) — the log always adds up. */
  function updateDonation(row, data) {
    return serial(async function () {
      var d = await readAll();
      await ensureLog(d.donations);
      var before = (await S().read(['Donations!H' + row]))[0];
      var beforeBank = num(before[0] && before[0][0]);
      var afterBank = num(data.receivedAmount);
      var delta = afterBank - beforeBank;
      var payDate = parseDate(data.paymentDate) || (delta > 0 ? todayStr() : '');
      await S().write([
        { range: 'Donations!C' + row + ':H' + row, values: [[
          data.category || '', data.donorName || '', data.block || '', data.flat || '', num(data.committedAmount), afterBank]] },
        { range: 'Donations!J' + row + ':K' + row, values: [[payDate, data.paymentMode || '']] },
        { range: 'Donations!M' + row, values: [[data.notes || '']] },
      ]);
      if (delta !== 0) {
        await appendPayments([{ date: payDate || todayStr(), year: new Date().getFullYear(), donor: data.donorName,
          category: data.category, amount: delta, mode: data.paymentMode || '', type: delta > 0 ? 'Payment' : 'Adjustment',
          notes: delta > 0 ? 'Added by editing the entry' : 'Correction made by editing the entry' }]);
      }
      return { ok: true };
    });
  }

  function deleteDonation(row) {
    return serial(async function () {
      var d = await readAll();
      await ensureLog(d.donations);
      var v = (await S().read(['Donations!A' + row + ':K' + row]))[0][0] || [];
      var rowYear = cell(v, 1), category = cell(v, 2), donor = cell(v, 3);
      var bankBefore = num(v[7]);
      var rowMode = cell(v, 10);
      await S().clear(['Donations!A' + row + ':H' + row, 'Donations!J' + row + ':K' + row, 'Donations!M' + row]);
      if (bankBefore > 0) {
        // Reverse each payment in the mode it came in, so a donor who paid part
        // cash and part UPI does not leave the cash figure wrong; then any
        // remainder the log did not know about, in the row's own mode.
        var nameNorm = norm(donor), byMode = {};
        (await currentPayments()).forEach(function (p) {
          if (norm(p.donorName) === nameNorm && Number(p.year) === Number(rowYear)) {
            var k = p.mode || '';
            byMode[k] = (byMode[k] || 0) + p.amount;
          }
        });
        var logged = 0, adj = [];
        var yr = rowYear || new Date().getFullYear();
        Object.keys(byMode).forEach(function (k) {
          if (byMode[k] === 0) return;
          logged += byMode[k];
          adj.push({ date: todayStr(), year: yr, donor: donor, category: category, amount: -byMode[k], mode: k, type: 'Adjustment', notes: 'Entry deleted' });
        });
        var rest = bankBefore - logged;
        if (rest !== 0) adj.push({ date: todayStr(), year: yr, donor: donor, category: category, amount: -rest, mode: rowMode || '', type: 'Adjustment', notes: 'Entry deleted' });
        await appendPayments(adj);
      }
      return { ok: true };
    });
  }

  /* ---------------------------------------------------------------
     WRITE — Expenses (no formula columns: plain full-row writes)
  --------------------------------------------------------------- */
  function expenseRow(data) {
    return [parseDate(data.date) || todayStr(), new Date().getFullYear(), data.category || '',
      data.vendor || '', data.stage || '', num(data.amount), data.mode || '',
      data.voucherRef || '', data.fundedBy || 'Bank Account', data.donorName || '', data.notes || ''];
  }

  function addExpense(data) {
    return serial(async function () {
      var colC = (await S().read(['Expenses!C2:C']))[0];
      var row = 2;
      while (row - 2 < colC.length && cell(colC[row - 2], 0) !== '') row++;
      await S().write([{ range: 'Expenses!A' + row + ':K' + row, values: [expenseRow(data)] }]);
      return { ok: true, row: row };
    });
  }
  function updateExpense(row, data) {
    return serial(async function () {
      await S().write([{ range: 'Expenses!A' + row + ':K' + row, values: [expenseRow(data)] }]);
      return { ok: true };
    });
  }
  function deleteExpense(row) {
    return serial(async function () {
      await S().clear(['Expenses!A' + row + ':K' + row]);
      return { ok: true };
    });
  }

  /* ---------------------------------------------------------------
     DISPATCH — only these names are callable, as with the old whitelist
  --------------------------------------------------------------- */
  var ACTIONS = {
    getAllData: getAllData,
    addDonation: addDonation, updateDonation: updateDonation, deleteDonation: deleteDonation,
    addExpense: addExpense, updateExpense: updateExpense, deleteExpense: deleteExpense,
  };

  self.gsRun = function gsRun(name) {
    var fn = ACTIONS[name];
    if (!fn) return Promise.reject(new Error('Unknown action: ' + name));
    return fn.apply(null, Array.prototype.slice.call(arguments, 1));
  };
  self.PF = self.PF || {};
  self.PF.backend = { _serialToISO: serialToISO };
})();
