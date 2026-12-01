/** The screens. Talks only to PF.data. All text from PF.T and settings; no business values here. */
(function () {
  'use strict';
  var D = self.PF.data, T = self.PF.T;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var app = $('#app');
  var S = { settings: {}, lookups: null, donors: [], me: null, perms: [], year: null, tab: 'home', mode: 'in', busy: false };

  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function can(p) { return S.perms.indexOf(p) >= 0; }
  function money(n) {
    var cur = S.settings['currency.code'] || 'INR', loc = S.settings.locale || undefined;
    try { return new Intl.NumberFormat(loc, { style: 'currency', currency: cur, maximumFractionDigits: 2 }).format(Number(n) || 0); }
    catch (e) { return String(n); }
  }
  function label(status) { var m = S.settings['labels.status'] || {}; return m[status] || String(status || '').replace(/_/g, ' '); }
  function byId(list, id, k) { var f = (list || []).filter(function (x) { return x.id === id; })[0]; return f ? f[k || 'name'] : ''; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  /** Amounts are typed as plain digits with an optional decimal point; never parsed from locale text. */
  function parseAmount(s) { s = String(s || '').trim(); return /^\d+(\.\d{1,2})?$/.test(s) ? s : null; }
  function toast(msg, bad) {
    var t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.className = 'toast'; }, 4000);
  }
  function nice(e) { return String((e && e.message) || e).replace(/^permission denied: /, 'Not allowed: '); }
  function render(html) { app.innerHTML = html; }

  /** Small modal asking for one line of text (reason / comment). */
  function ask(title, field, required) {
    return new Promise(function (resolve) {
      var dlg = $('#ask'); $('#askTitle').textContent = title; var inp = $('#askInput'); inp.value = ''; inp.placeholder = field || T.reason;
      var form = $('#askForm');
      function done(v) { dlg.close(); form.onsubmit = null; $('#askCancel').onclick = null; resolve(v); }
      form.onsubmit = function (ev) { ev.preventDefault(); var v = inp.value.trim(); if (required && !v) { inp.focus(); return; } done(v); };
      $('#askCancel').onclick = function () { done(null); };
      dlg.showModal(); inp.focus();
    });
  }
  /** Run an action, report the outcome, then refresh the current tab. */
  async function act(fn, okMsg) {
    if (S.busy) return; S.busy = true;
    try { await fn(); toast(okMsg || T.saved); await show(S.tab); }
    catch (e) { toast(nice(e), true); D.logEvent('denied', { tab: S.tab, message: String(e.message || e).slice(0, 200) }); }
    finally { S.busy = false; }
  }

  /* ============================================================ sign in */
  function authScreen(mode, note) {
    var up = mode === 'up';
    render('<div class="card auth"><h1>' + esc(S.settings['org.name'] || '') + '</h1><p class="muted">' + esc(S.settings['org.tagline'] || '') + '</p>' +
      (note ? '<p class="note">' + esc(note) + '</p>' : '') +
      '<form id="authForm">' + (up ? '<label>' + T.name + '<input name="name" autocomplete="name" required></label>' : '') +
      '<label>' + T.email + '<input name="email" type="email" autocomplete="email" required></label>' +
      '<label>' + T.password + '<input name="password" type="password" autocomplete="' + (up ? 'new-password' : 'current-password') + '" minlength="8" required></label>' +
      '<button class="primary" type="submit">' + (up ? T.signUp : T.signIn) + '</button></form>' +
      '<p><button class="link" id="swap">' + (up ? T.haveAccount : T.needAccount) + '</button>' + (up ? '' : ' · <button class="link" id="forgot">' + T.forgot + '</button>') + '</p></div>');
    $('#swap').onclick = function () { authScreen(up ? 'in' : 'up'); };
    if (!up) $('#forgot').onclick = async function () {
      var em = $('#authForm [name=email]').value.trim(); if (!em) { toast(T.email + ' – ' + T.required, true); return; }
      try { await D.resetPassword(em); } catch (e) { /* never reveal whether the address exists */ } toast(T.resetSent);
    };
    $('#authForm').onsubmit = async function (ev) {
      ev.preventDefault(); var f = ev.target, em = f.email.value.trim();
      try {
        if (up) { await D.signUp(em, f.password.value, f.name.value.trim()); authScreen('in', T.checkMail); }
        else await D.signIn(em, f.password.value);
      } catch (e) { toast(nice(e), true); }
    };
  }

  /* ============================================================ shell */
  var TABS = [
    { id: 'home', perm: 'totals.read', t: 'home' }, { id: 'donations', perm: 'donor.read', t: 'donations', alt: 'donation.record' },
    { id: 'expenses', perm: 'expense.submit', t: 'expenses', alt: 'expense.approve' }, { id: 'books', perm: 'money.read_all', t: 'books' },
    { id: 'admin', perm: 'users.manage', t: 'admin' },
  ];
  function visibleTabs() { return TABS.filter(function (x) { return can(x.perm) || (x.alt && can(x.alt)); }); }
  function shell(inner) {
    var yearOpts = (S.lookups.years || []).map(function (y) { return '<option value="' + y.id + '"' + (y.id === S.year ? ' selected' : '') + '>' + esc(y.label) + '</option>'; }).join('');
    render('<header class="top"><div><strong>' + esc(S.settings['org.short_name'] || S.settings['org.name'] || '') + '</strong> <span class="muted">' + esc(S.me.profile.full_name || S.me.profile.email) + '</span></div>' +
      '<div><select id="yearSel" aria-label="' + T.year + '">' + yearOpts + '</select> <button class="link" id="out">' + T.signOut + '</button></div></header>' +
      '<main>' + inner + '</main><nav class="tabs">' + visibleTabs().map(function (x) { return '<button data-tab="' + x.id + '" class="' + (x.id === S.tab ? 'on' : '') + '">' + T[x.t] + '</button>'; }).join('') + '</nav>');
    $('#out').onclick = function () { D.signOut(); };
    $('#yearSel').onchange = function (e) { S.year = e.target.value; show(S.tab); };
    app.querySelectorAll('[data-tab]').forEach(function (b) { b.onclick = function () { show(b.dataset.tab); }; });
  }
  async function show(tab) {
    S.tab = tab; var v = { home: home, donations: donations, expenses: expenses, books: books, admin: admin }[tab] || home;
    try { shell('<p class="muted">' + T.loading + '</p>'); shell(await v()); bind(tab); }
    catch (e) { shell('<p class="note bad">' + esc(nice(e)) + '</p><button id="retry">' + T.retry + '</button>'); $('#retry').onclick = function () { show(tab); }; }
  }

  /* ============================================================ home */
  async function home() {
    var t = await D.totals(S.year), f = t.fund || {};
    var tile = function (k, v) { return '<div class="tile"><span class="muted">' + k + '</span><strong>' + money(v) + '</strong></div>'; };
    return '<div class="tiles">' + tile(T.collected, f.collected) + tile(T.pending, f.pending) + tile(T.spent, f.spent) + tile(T.closing, f.closing) + '</div>' +
      '<h3>' + T.accounts + '</h3><ul class="rows">' + (t.accounts_all_time || []).map(function (a) { return '<li><span>' + esc(a.name) + '</span><b>' + money(a.balance) + '</b></li>'; }).join('') + '</ul>' +
      '<h3>' + T.byCategory + '</h3><ul class="rows">' + (t.by_category || []).map(function (c) { return '<li><span>' + esc(c.name) + '</span><span>' + money(c.received) + ' / ' + money(c.committed) + '</span></li>'; }).join('') + '</ul>';
  }

  /** Proof buttons for one record: view what is attached, add more. */
  function proofBtns(field, id) {
    var mine = (S.att || []).filter(function (a) { return a[field] === id; }), out = '';
    mine.forEach(function (a, i) { out += '<button class="ghost" data-a="pview" data-path="' + esc(a.storage_path) + '">' + T.viewProof + (mine.length > 1 ? ' ' + (i + 1) : '') + '</button>'; });
    if (can('proof.upload')) out += '<button class="ghost" data-a="padd" data-field="' + field + '" data-id="' + id + '">' + T.addProof + '</button>';
    return out;
  }
  function proofDialog(field, id) {
    var dlg = $('#proofDlg'), f = $('#proofForm'), maxBytes = Number(S.settings['proof.max_bytes']) || 0;
    f.innerHTML = '<h3>' + T.addProof + '</h3><label>' + T.proofType + '<select name="kind">' + S.lookups.proofKinds.filter(function (k) { return k.is_active; }).map(function (k) { return '<option value="' + k.id + '">' + esc(k.name) + '</option>'; }).join('') + '</select></label>' +
      '<label>' + T.file + '<input name="file" type="file" accept="image/*,application/pdf" required></label><div class="acts" style="margin-top:12px"><button class="primary" style="width:auto;margin:0">' + T.upload + '</button><button type="button" class="ghost" id="proofCancel">' + T.cancel + '</button></div>';
    $('#proofCancel').onclick = function () { dlg.close(); };
    f.onsubmit = function (ev) {
      ev.preventDefault(); var file = f.file.files[0]; if (!file) return; dlg.close();
      var parent = { donation_payment_id: { donationPaymentId: id }, expense_id: { expenseId: id }, expense_payment_id: { expensePaymentId: id } }[field];
      act(function () { return D.uploadProof(file, f.kind.value, parent, maxBytes); });
    };
    dlg.showModal();
  }

  /* ============================================================ donations */
  async function donations() {
    S.donors = await D.donors(); var rows = await D.donations(S.year), L = S.lookups; S.att = await D.attachments();
    var form = can('donation.record') ? '<details class="card"><summary>' + T.newDonation + '</summary><form id="donForm">' +
      '<label>' + T.donor + '<select name="donor" required><option value="">—</option>' + S.donors.map(function (d) { return '<option value="' + d.id + '">' + esc(d.full_name) + (d.flat ? ' · ' + esc(d.block || '') + esc(d.flat) : '') + '</option>'; }).join('') + '<option value="__new">' + T.newDonor + '</option></select></label>' +
      '<div id="newDonor" class="hidden"><label>' + T.name + '<input name="dname"></label><label>' + T.category + '<select name="dcat">' + L.donorCategories.filter(function (c) { return c.is_active; }).map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '</option>'; }).join('') + '</select></label>' +
      '<label>' + T.block + '<input name="dblock"></label><label>' + T.flat + '<input name="dflat"></label></div>' +
      '<label>' + T.amount + '<input name="amount" inputmode="decimal" required></label>' +
      '<label>' + T.mode + '<select name="mode" required>' + L.modes.filter(function (m) { return m.is_active; }).map(function (m) { return '<option value="' + m.id + '">' + esc(m.name) + '</option>'; }).join('') + '</select></label>' +
      '<label>' + T.date + '<input name="date" type="date" value="' + today() + '" required></label><label>' + T.txnRef + '<input name="ref"></label><label>' + T.notes + '<input name="notes"></label>' +
      '<button class="primary">' + T.save + '</button></form></details>' : '';
    var list = rows.map(function (r) {
      var who = r.pledges && r.pledges.donors ? r.pledges.donors.full_name : '';
      var acts = '';
      if (r.status === 'pending_verification' && can('donation.verify')) acts += '<button data-a="verify" data-id="' + r.id + '">' + T.verify + '</button><button class="ghost" data-a="reject" data-id="' + r.id + '">' + T.reject + '</button>';
      if (r.status === 'verified' && can('donation.void')) acts += '<button class="ghost" data-a="void" data-id="' + r.id + '">' + T.void + '</button>';
      acts += proofBtns('donation_payment_id', r.id);
      return '<li><div><b>' + esc(who) + '</b> <span class="pill ' + esc(r.status) + '">' + esc(label(r.status)) + '</span><br><small class="muted">' + esc(r.doc_no || '') + ' · ' + esc(r.received_on) + ' · ' + esc(byId(L.modes, r.mode_id)) + '</small></div><div class="r"><b>' + money(r.amount) + '</b>' + (acts ? '<div class="acts">' + acts + '</div>' : '') + '</div></li>';
    }).join('');
    return form + '<ul class="rows big">' + (list || '<li class="muted">' + T.none + '</li>') + '</ul>';
  }

  /* ============================================================ expenses */
  async function expenses() {
    var rows = await D.expenses(S.year), L = S.lookups; S.att = await D.attachments();
    S.donors = can('expense.pay') ? await D.donors() : [];
    var form = can('expense.submit') ? '<details class="card"><summary>' + T.newExpense + '</summary><form id="expForm">' +
      '<label>' + T.category + '<select name="cat" required>' + L.expenseCategories.filter(function (c) { return c.is_active; }).map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '</option>'; }).join('') + '</select></label>' +
      '<label>' + T.vendor + '<select name="vendor"><option value="">—</option>' + L.vendors.map(function (v) { return '<option value="' + v.id + '">' + esc(v.name) + '</option>'; }).join('') + '</select></label>' +
      '<label>' + T.description + '<input name="desc" required></label><label>' + T.billAmount + '<input name="amount" inputmode="decimal" required></label>' +
      '<label>' + T.invoice + '<input name="inv"></label><label>' + T.date + '<input name="date" type="date" value="' + today() + '" required></label><label>' + T.notes + '<input name="notes"></label>' +
      '<button class="primary">' + T.save + '</button></form></details>' : '';
    var uid = S.me.profile.id;
    var list = rows.map(function (r) {
      var paid = (r.expense_payments || []).filter(function (p) { return p.status === 'posted'; }).reduce(function (s, p) { return s + Number(p.amount); }, 0);
      var acts = '';
      if (r.status === 'submitted' && can('expense.approve') && r.requested_by !== uid) acts += '<button data-a="eapprove" data-id="' + r.id + '">' + T.approve + '</button><button class="ghost" data-a="ereject" data-id="' + r.id + '">' + T.reject + '</button>';
      if ((r.status === 'approved') && can('expense.pay')) acts += '<button data-a="epay" data-id="' + r.id + '" data-amt="' + (Number(r.bill_amount) - paid).toFixed(2) + '">' + T.pay + '</button>';
      if (['draft', 'submitted', 'approved'].indexOf(r.status) >= 0 && (r.requested_by === uid || can('expense.void'))) acts += '<button class="ghost" data-a="ecancel" data-id="' + r.id + '">' + T.cancelExpense + '</button>';
      acts += proofBtns('expense_id', r.id);
      return '<li><div><b>' + esc(r.description) + '</b> <span class="pill ' + esc(r.status) + '">' + esc(label(r.status)) + '</span><br><small class="muted">' + esc(r.doc_no || '') + ' · ' + esc(r.bill_date) + ' · ' + esc(r.expense_categories ? r.expense_categories.name : '') + (r.vendors ? ' · ' + esc(r.vendors.name) : '') + (r.auto_approved ? ' · ' + T.autoApproved : '') + '</small></div><div class="r"><b>' + money(r.bill_amount) + '</b><small class="muted">' + money(paid) + ' paid</small>' + (acts ? '<div class="acts">' + acts + '</div>' : '') + '</div></li>';
    }).join('');
    return form + '<ul class="rows big">' + (list || '<li class="muted">' + T.none + '</li>') + '</ul>';
  }

  /* ============================================================ books */
  async function books() {
    var res = await Promise.all([D.totals(S.year), D.flags(S.year)]), t = res[0], flags = res[1];
    var bud = (t.budget || []).map(function (b) { return '<li><span>' + esc(b.category) + ' <span class="pill">' + esc(b.status || '') + '</span></span><span>' + money(b.spent) + ' / ' + money(b.budget_amount) + '</span></li>'; }).join('');
    var fl = flags.map(function (f) { return '<li><span>' + esc(f.flag) + ' · ' + esc(f.doc_no || '') + '</span><span class="muted">' + esc(f.detail || '') + '</span></li>'; }).join('');
    return '<h3>' + T.budgetVsActual + '</h3><ul class="rows">' + (bud || '<li class="muted">' + T.none + '</li>') + '</ul><h3>' + T.flags + '</h3><ul class="rows">' + (fl || '<li class="muted">' + T.none + '</li>') + '</ul>';
  }

  /* ============================================================ admin */
  async function admin() {
    var u = await D.users(), roles = S.lookups.roles;
    var roleOpts = roles.map(function (r) { return '<option value="' + r.id + '">' + esc(r.name) + '</option>'; }).join('');
    var rolesOf = function (uid) { return u.userRoles.filter(function (x) { return x.user_id === uid; }).map(function (x) { return byId(roles, x.role_id); }).join(', '); };
    var me = S.me.profile.id;
    var users = u.profiles.map(function (p) {
      return '<li><div><b>' + esc(p.full_name || p.email) + '</b>' + (p.id === me ? ' <small class="muted">(' + T.you + ')</small>' : '') + ' <span class="pill ' + esc(p.status) + '">' + (p.status === 'active' ? T.active : T.disabled) + '</span><br><small class="muted">' + esc(p.email || '') + ' · ' + esc(rolesOf(p.id) || '—') + '</small></div>' +
        '<div class="acts">' + (p.id !== me && p.status === 'active' ? '<button class="ghost" data-a="uremove" data-id="' + p.id + '">' + T.remove + '</button>' : '') + '</div></li>';
    }).join('');
    var inv = u.invites.filter(function (i) { return i.status === 'pending'; }).map(function (i) {
      return '<li><div><b>' + esc(i.full_name || i.email) + '</b> <span class="pill">' + T.pendingInvite + '</span><br><small class="muted">' + esc(i.email) + ' · ' + esc(byId(roles, i.role_id)) + '</small></div><div class="acts"><button class="ghost" data-a="icancel" data-id="' + i.id + '">' + T.cancel + '</button></div></li>';
    }).join('');
    return '<details class="card" open><summary>' + T.inviteUser + '</summary><form id="invForm"><label>' + T.name + '<input name="name"></label><label>' + T.email + '<input name="email" type="email" required></label><label>' + T.role + '<select name="role" required>' + roleOpts + '</select></label><button class="primary">' + T.add + '</button></form></details>' +
      '<h3>' + T.invites + '</h3><ul class="rows big">' + (inv || '<li class="muted">' + T.none + '</li>') + '</ul><h3>' + T.users + '</h3><ul class="rows big">' + users + '</ul>';
  }

  /* ============================================================ event wiring after each render */
  function bind(tab) {
    var donF = $('#donForm'), expF = $('#expForm'), invF = $('#invForm');
    if (donF) (function (f) {
      f.donor.onchange = function () { $('#newDonor').classList.toggle('hidden', f.donor.value !== '__new'); };
      f.onsubmit = function (ev) {
        ev.preventDefault();
        var amt = parseAmount(f.amount.value); if (!amt) return toast(T.invalidAmount, true);
        if (!f.date.value) return toast(T.invalidDate, true);
        act(async function () {
          var donorId = f.donor.value;
          if (donorId === '__new') { if (!f.dname.value.trim()) throw new Error(T.name + ' – ' + T.required); donorId = await D.addDonor({ name: f.dname.value.trim(), categoryId: f.dcat.value, block: f.dblock.value.trim(), flat: f.dflat.value.trim() }); }
          await D.recordDonation({ yearId: S.year, donorId: donorId, amount: amt, modeId: f.mode.value, date: f.date.value, txnRef: f.ref.value.trim(), notes: f.notes.value.trim() });
        });
      };
    })(donF);
    if (expF) (function (f) { f.onsubmit = function (ev) {
      ev.preventDefault(); var amt = parseAmount(f.amount.value); if (!amt) return toast(T.invalidAmount, true);
      act(function () { return D.submitExpense({ yearId: S.year, categoryId: f.cat.value, vendorId: f.vendor.value, description: f.desc.value.trim(), amount: amt, invoiceNo: f.inv.value.trim(), date: f.date.value, notes: f.notes.value.trim() }); });
    }; })(expF);
    if (invF) invF.onsubmit = function (ev) {
      ev.preventDefault(); act(function () { return D.inviteUser(invF.email.value.trim(), invF.name.value.trim(), invF.role.value); });
    };
    app.querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { rowAction(b.dataset.a, b.dataset.id, b); }; });
  }
  async function rowAction(a, id, btn) {
    var r;
    if (a === 'verify') return act(function () { return D.verifyDonation(id); });
    if (a === 'reject') { r = await ask(T.reject, T.reason, true); return r && act(function () { return D.rejectDonation(id, r); }); }
    if (a === 'void') { r = await ask(T.void, T.reason, true); return r && act(function () { return D.voidDonation(id, r); }); }
    if (a === 'eapprove') return act(function () { return D.approveExpense(id, null); });
    if (a === 'ereject') { r = await ask(T.reject, T.reason, true); return r && act(function () { return D.rejectExpense(id, r); }); }
    if (a === 'ecancel') { r = await ask(T.cancelExpense, T.reason, true); return r && act(function () { return D.cancelExpense(id, r); }); }
    if (a === 'padd') return proofDialog(btn.dataset.field, id);
    if (a === 'pview') { try { window.open(await D.proofUrl(btn.dataset.path), '_blank', 'noopener'); } catch (e) { toast(nice(e), true); } return; }
    if (a === 'epay') return payDialog(id, btn.dataset.amt);
    if (a === 'uremove') { r = await ask(T.removeUser, T.reason, true); return r && act(function () { return D.removeUser(id, r); }); }
    if (a === 'icancel') { r = await ask(T.cancel, T.reason, true); return r && act(function () { return D.cancelInvite(id, r); }); }
  }
  function payDialog(expenseId, due) {
    var L = S.lookups, dlg = $('#pay'), f = $('#payForm');
    var opts = function (l) { return l.filter(function (x) { return x.is_active; }).map(function (x) { return '<option value="' + x.id + '" data-donor="' + (x.is_donor_funded ? 1 : 0) + '">' + esc(x.name) + '</option>'; }).join(''); };
    f.innerHTML = '<h3>' + T.payExpense + '</h3><label>' + T.amount + '<input name="amount" inputmode="decimal" value="' + esc(due) + '" required></label>' +
      '<label>' + T.mode + '<select name="mode">' + opts(L.modes) + '</select></label><label>' + T.stage + '<select name="stage">' + opts(L.stages) + '</select></label>' +
      '<label>' + T.fundedBy + '<select name="fund">' + opts(L.fundedBy) + '</select></label>' +
      '<label id="donWrap" class="hidden">' + T.donor + '<select name="donor"><option value="">—</option>' + S.donors.map(function (d) { return '<option value="' + d.id + '">' + esc(d.full_name) + '</option>'; }).join('') + '</select></label>' +
      '<label>' + T.paidOn + '<input name="date" type="date" value="' + today() + '" required></label><label>' + T.txnRef + '<input name="ref"></label><label>' + T.noBill + '<input name="nobill"></label>' +
      '<div class="acts"><button class="primary">' + T.pay + '</button><button type="button" class="ghost" id="payCancel">' + T.cancel + '</button></div>';
    var sync = function () { $('#donWrap').classList.toggle('hidden', f.fund.selectedOptions[0].dataset.donor !== '1'); }; f.fund.onchange = sync; sync();
    $('#payCancel').onclick = function () { dlg.close(); };
    f.onsubmit = function (ev) {
      ev.preventDefault(); var amt = parseAmount(f.amount.value); if (!amt) return toast(T.invalidAmount, true);
      dlg.close(); act(function () { return D.payExpense({ expenseId: expenseId, amount: amt, modeId: f.mode.value, stageId: f.stage.value, fundedById: f.fund.value, date: f.date.value, donorId: f.donor.value, txnRef: f.ref.value.trim(), noBillReason: f.nobill.value.trim() }); });
    };
    dlg.showModal();
  }

  /* ============================================================ boot */
  async function enter(session) {
    if (!session) { S.me = null; return authScreen('in'); }
    try {
      S.settings = await D.settings(); S.me = await D.me(); S.perms = S.me.permissions;
      if (S.me.profile.status !== 'active' || !S.perms.length || !visibleTabs().length) { render('<div class="card auth"><p class="note">' + esc(T.notListed) + '</p><button id="out2">' + T.signOut + '</button></div>'); $('#out2').onclick = function () { D.signOut(); }; return; }
      S.lookups = await D.lookups();
      var open = (S.lookups.years || []).filter(function (y) { return y.status === 'open'; })[0] || S.lookups.years[0];
      S.year = S.year || (open && open.id);
      await show(visibleTabs()[0].id);
    } catch (e) { render('<div class="card auth"><p class="note bad">' + esc(nice(e)) + '</p><button id="retry">' + T.retry + '</button></div>'); $('#retry').onclick = function () { enter(session); }; }
  }
  async function boot() {
    try { S.settings = await D.publicSettings(); } catch (e) { /* offline: plain sign-in */ }
    if (S.settings['org.name']) document.title = S.settings['org.name'];
    var last;
    // Fires once on load with the stored session, then on sign-in / sign-out. Token refreshes are ignored.
    D.onAuth(function (s) { var k = s ? s.user.id : ''; if (k === last) return; last = k; enter(s); });
  }
  boot();
})();
