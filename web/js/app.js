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
    try { await fn(); closeSheet(); toast(okMsg || T.saved); await show(S.tab); }
    catch (e) { toast(nice(e), true); D.logEvent('denied', { tab: S.tab, message: String(e.message || e).slice(0, 200) }); }
    finally { S.busy = false; }
  }

  /* ============================================================ sign in */
  function authScreen(mode, note) {
    var up = mode === 'up'; setAuthed(false); closeSheet();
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

  /* ============================================================ theme, icons, sheet */
  var ICON = {
    home: '<path d="M3 11.5 12 3l9 8.5"/><path d="M5.5 10v10h13V10"/>',
    donations: '<path d="M12 20.2s-7.6-4.6-9.3-9.6A5 5 0 0 1 12 7.6a5 5 0 0 1 9.3 3c-1.7 5-9.3 9.6-9.3 9.6z"/>',
    expenses: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9.5 8h5M9.5 12h5"/>',
    books: '<path d="M12 3v9h9A9 9 0 1 1 12 3z"/><path d="M15.5 3.6A9 9 0 0 1 20.4 8.5H15.5z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>', card: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h3"/>', hand: '<path d="M11 17l2 2a1.5 1.5 0 0 0 2.1-2.1M14 14l2.5 2.5a1.5 1.5 0 0 0 2.1-2.1L15.5 10.5M3 12l4-4 4 1 3-2 5 4v2M3 12v4l5 4"/>',
    down: '<path d="M17 7 7 17M7 8v9h9"/>', up: '<path d="M7 17 17 7M8 7h9v9"/>', chev: '<path d="M6 9l6 6 6-6"/>', arrow: '<path d="M9 6l6 6-6 6"/>',
  };
  function svg(name, size, sw) { return '<svg viewBox="0 0 24 24" width="' + (size || 20) + '" height="' + (size || 20) + '" fill="none" stroke="currentColor" stroke-width="' + (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[name] + '</svg>'; }
  var THEME_ICON = {
    toLight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.5M12 19v2.5M4.2 4.2l1.8 1.8M18 18l1.8 1.8M2.5 12H5M19 12h2.5M4.2 19.8L6 18M18 6l1.8-1.8"/></svg>',
    toDark: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M20.7 14.9A8.2 8.2 0 1 1 9.1 3.3a9 9 0 1 0 11.6 11.6z"/></svg>',
  };
  function isDark() { var t = document.documentElement.getAttribute('data-theme'); return t === 'dark' || (!t && window.matchMedia('(prefers-color-scheme: dark)').matches); }
  function applyTheme(mode) {
    if (mode === 'light' || mode === 'dark') document.documentElement.setAttribute('data-theme', mode); else document.documentElement.removeAttribute('data-theme');
    $('#themeToggle').innerHTML = isDark() ? THEME_ICON.toLight : THEME_ICON.toDark;
  }
  function initTheme() {
    var saved = null; try { saved = localStorage.getItem('pf-theme'); } catch (e) { /* storage blocked */ }
    applyTheme(saved);
    $('#themeToggle').onclick = function () { var next = isDark() ? 'light' : 'dark'; applyTheme(next); try { localStorage.setItem('pf-theme', next); } catch (e) { /* ignore */ } };
  }
  var sheetOpener = null;
  function openSheet(title, html) {
    sheetOpener = document.activeElement;
    $('#sheet').innerHTML = '<div class="sheet-handle"></div><div class="sheet-title">' + esc(title) + '</div>' + html;
    $('#overlay').classList.add('open'); var f = $('#sheet').querySelector('button,input,select'); if (f) f.focus();
  }
  function closeSheet() {
    var foot = $('#acctFoot'); if (foot && !$('#footHost').contains(foot)) $('#footHost').appendChild(foot);
    $('#overlay').classList.remove('open'); $('#sheet').innerHTML = ''; if (sheetOpener && sheetOpener.focus) sheetOpener.focus();
  }
  $('#overlay').addEventListener('click', function (e) { if (e.target === $('#overlay')) closeSheet(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('#overlay').classList.contains('open')) closeSheet(); });
  initTheme();

  /* ============================================================ shell */
  var TABS = [
    { id: 'home', perm: 'totals.read', t: 'home', icon: 'home' }, { id: 'donations', perm: 'donor.read', t: 'donations', alt: 'donation.record', icon: 'donations' },
    { id: 'expenses', perm: 'expense.submit', t: 'expenses', alt: 'expense.approve', icon: 'expenses' }, { id: 'books', perm: 'money.read_all', t: 'books', icon: 'books' },
    { id: 'admin', perm: 'users.manage', t: 'admin', menu: true },
  ];
  function tabAllowed(x) { return can(x.perm) || (x.alt && can(x.alt)); }
  function visibleTabs() { return TABS.filter(function (x) { return tabAllowed(x) && !x.menu; }); }
  function firstTab() { return visibleTabs()[0] || TABS.filter(tabAllowed)[0]; }
  function setAuthed(on) { $('#phone').classList.toggle('noauth', !on); }
  function fabTarget() {
    if (S.tab === 'donations') return can('donation.record') ? 'donations' : null;
    if (S.tab === 'expenses') return can('expense.submit') ? 'expenses' : null;
    return (can('donation.record') || can('expense.submit')) ? 'choose' : null;
  }
  function shell(inner) {
    setAuthed(true);
    var cur = TABS.filter(function (x) { return x.id === S.tab; })[0];
    $('#headerTitle').textContent = cur ? T[cur.t] : '';
    $('#tabbar').innerHTML = visibleTabs().map(function (x) { return '<button class="tab' + (x.id === S.tab ? ' active' : '') + '" data-tab="' + x.id + '" aria-label="' + esc(T[x.t]) + '"' + (x.id === S.tab ? ' aria-current="page"' : '') + '>' + svg(x.icon) + '</button>'; }).join('');
    $('#fabBtn').hidden = !fabTarget(); $('#fabBtn').setAttribute('aria-label', T.add);
    render(inner);
    document.querySelectorAll('#tabbar [data-tab]').forEach(function (b) { b.onclick = function () { show(b.dataset.tab); }; });
    $('#menuBtn').onclick = accountSheet; $('#fabBtn').onclick = onFab;
  }
  function openForm(tab) {
    var go = function () { if (tab === 'donations') donationSheet(); else expenseSheet(); };
    if (S.tab === tab) go(); else show(tab).then(go);
  }
  function onFab() {
    var t = fabTarget(); if (!t) return;
    if (t !== 'choose') return openForm(t);
    openSheet(T.chooseLog, (can('donation.record') ? '<button class="primary" id="chDon">' + T.logDonation + '</button>' : '') + (can('expense.submit') ? '<button class="primary" id="chExp" style="background:var(--surface);color:var(--text);border-color:var(--border)">' + T.logExpense + '</button>' : ''));
    if ($('#chDon')) $('#chDon').onclick = function () { closeSheet(); openForm('donations'); };
    if ($('#chExp')) $('#chExp').onclick = function () { closeSheet(); openForm('expenses'); };
  }
  function accountSheet() {
    var yearOpts = (S.lookups.years || []).map(function (y) { return '<option value="' + y.id + '"' + (y.id === S.year ? ' selected' : '') + '>' + esc(y.label) + '</option>'; }).join('');
    openSheet(S.me.profile.full_name || S.me.profile.email, '<p class="muted" style="margin:-10px 0 14px;font-size:12.5px">' + esc(S.me.profile.email || '') + '</p>' +
      '<label>' + T.year + '<select id="yearSel">' + yearOpts + '</select></label>' +
      (can('users.manage') ? '<button class="primary" id="goAdmin" data-tab="admin" style="background:var(--surface);color:var(--text);border-color:var(--border)">' + T.admin + '</button>' : '') +
      '<button class="primary" id="out">' + T.signOut + '</button>');
    $('#yearSel').onchange = function (e) { S.year = e.target.value; closeSheet(); show(S.tab); };
    if ($('#goAdmin')) $('#goAdmin').onclick = function () { closeSheet(); show('admin'); };
    $('#out').onclick = function () { closeSheet(); D.signOut(); };
    $('#sheet').appendChild($('#acctFoot'));
  }
  async function show(tab) {
    S.tab = tab; var v = { home: home, donations: donations, expenses: expenses, books: books, admin: admin }[tab] || home;
    try { shell(skeleton()); var html = await v(); if (S.tab !== tab) return; shell(html); bind(tab); }
    catch (e) { shell('<p class="note bad">' + esc(nice(e)) + '</p><button id="retry">' + T.retry + '</button>'); $('#retry').onclick = function () { show(tab); }; }
  }

  /* ============================================================ home (dashboard) */
  function loc() { return S.settings.locale || undefined; }
  function whole(n) {
    var cur = S.settings['currency.code'] || 'INR';
    try { return new Intl.NumberFormat(loc(), { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(Number(n) || 0); } catch (e) { return String(Math.round(Number(n) || 0)); }
  }
  function signed(n, plus) { var v = Math.abs(Number(n) || 0); return (n < 0 ? '−' : (plus ? '+' : '')) + whole(v); }
  function initials(name) {
    var w = String(name || '').split(/\s+/).filter(function (x) { return x && x !== '&' && x.toLowerCase() !== 'and'; });
    return (w[0] ? [...w[0]][0] : '') + (w[1] ? [...w[1]][0] : '');
  }
  function pct(a, b) { return Number(b) > 0 ? Math.round(Number(a) / Number(b) * 100) : 0; }
  var PALETTE = ['var(--primary)', 'var(--accent)', 'var(--success)', 'var(--warning)', 'var(--danger)'];
  function donut(parts) {
    var total = parts.reduce(function (s, p) { return s + p.v; }, 0), live = parts.filter(function (p) { return p.v > 0; });
    if (!total) return 'var(--border)';
    if (live.length === 1) return live[0].c;
    var gap = 1.1, at = 0, stops = [];
    live.forEach(function (p) { var w = p.v / total * 100, a = at, b = at + w; stops.push(p.c + ' ' + (a + gap / 2).toFixed(2) + '% ' + (b - gap / 2).toFixed(2) + '%', 'transparent ' + (b - gap / 2).toFixed(2) + '% ' + (b + gap / 2).toFixed(2) + '%'); at = b; });
    return 'conic-gradient(from 0deg, transparent 0 ' + (gap / 2).toFixed(2) + '%, ' + stops.join(', ') + ')';
  }
  function todayOpen() { try { return JSON.parse(localStorage.getItem('pf-today-open')) || { in: 1, out: 1 }; } catch (e) { return { in: 1, out: 1 }; } }
  function saveTodayOpen(o) { try { localStorage.setItem('pf-today-open', JSON.stringify(o)); } catch (e) { /* ignore */ } }
  function todaySection(kind, rows, open) {
    var inn = kind === 'in', sum = rows.reduce(function (s, r) { return s + Number(r.amount); }, 0);
    var items = rows.map(function (r) {
      var amt = Number(r.amount);
      return '<div class="t-item"><div class="t-av ' + kind + '">' + (inn ? esc(initials(r.party)) : svg('up', 16)) + '</div><div class="t-im"><div class="t-n1">' + esc(r.party) + '</div><div class="t-n2">' + esc([r.mode, label(r.status)].filter(Boolean).join(' · ')) + '</div></div><div class="t-amt ' + (inn ? 'd-pos' : 'd-neg') + '">' + signed(inn ? amt : -amt, true) + '</div></div>';
    }).join('');
    return '<div class="t-sec" data-open="' + (open ? 1 : 0) + '" data-k="' + kind + '"><button class="t-head" aria-expanded="' + (open ? 'true' : 'false') + '"><span class="t-title ' + (inn ? 'd-pos' : 'd-neg') + '">' + svg(inn ? 'down' : 'up', 15) + '<span style="color:var(--text)">' + (inn ? T.donationsReceived : T.expensesPaid) + '</span></span>' +
      '<span class="t-right"><span class="t-sum ' + (inn ? 'd-pos' : 'd-neg') + '">' + signed(inn ? sum : -sum, true) + '</span><span class="t-count">' + rows.length + '</span><span class="t-chev">' + svg('chev', 16) + '</span></span></button>' +
      '<div class="t-body">' + (rows.length ? items + '<div class="t-total"><span>' + (inn ? T.totalReceived : T.totalSpent) + '</span><b class="' + (inn ? 'd-pos' : 'd-neg') + '">' + whole(sum) + '</b></div>' : '<div class="t-empty">' + (inn ? T.noDonationsToday : T.noExpensesToday) + '</div>') + '</div></div>';
  }
  async function home() {
    var now = new Date(), res = await Promise.all([D.totals(S.year), D.today(today()).catch(function () { return null; })]);
    var t = res[0], todays = res[1], f = t.fund || {}, org = S.settings['org.name'] || '', year = S.lookups.years.filter(function (y) { return y.id === S.year; })[0] || {};
    var committed = Number(f.committed) || 0, collected = Number(f.collected) || 0, pending = Number(f.pending) || 0;
    var budget = Number(f.budget_total) || 0, spent = Number(f.spent) || 0, remaining = Number(f.budget_remaining) || 0, used = budget > 0 ? spent / budget : 0;
    var accs = (t.accounts_all_time || []).filter(function (a) { return a.type !== 'pass_through'; }).sort(function (a, b) { return Math.abs(b.balance) - Math.abs(a.balance); });
    var band = accs.slice(0, 2).map(function (a) { return '<div><span class="k">' + esc(a.name) + '</span><span class="v display">' + whole(a.balance) + '</span></div>'; }).join('<span class="sep"></span>');
    var more = accs.length > 2 ? '<details class="d-allacc"><summary>' + T.allAccounts + '</summary>' + accs.map(function (a) { return '<div><span>' + esc(a.name) + '</span><b>' + whole(a.balance) + '</b></div>'; }).join('') + '</details>' : '';
    var cats = t.by_category || [], ctotal = cats.reduce(function (s, c) { return s + Number(c.received); }, 0);
    var parts = cats.map(function (c, i) { return { v: Number(c.received) || 0, c: c.color || PALETTE[i % PALETTE.length] }; });
    var legend = cats.map(function (c, i) {
      var col = parts[i].c, p = pct(c.received, c.committed);
      return '<div><div class="d-lrow-top"><span class="d-dot" style="background:' + col + '"></span><span class="d-lname">' + esc(c.name) + '</span><span class="d-lamt">' + whole(c.received) + '</span></div><div class="d-lsub"><div class="d-minibar"><i style="width:' + Math.min(100, p) + '%;background:' + col + '"></i></div><span>' + p + '% ' + T.ofPledged + ' ' + whole(c.committed) + '</span></div></div>';
    }).join('');
    var open = todayOpen(), dons = (todays || []).filter(function (r) { return r.kind === 'donation'; }), exps = (todays || []).filter(function (r) { return r.kind === 'expense'; });
    var net = dons.reduce(function (s, r) { return s + Number(r.amount); }, 0) - exps.reduce(function (s, r) { return s + Number(r.amount); }, 0);
    var tm = new Intl.DateTimeFormat(loc(), { hour: 'numeric', minute: '2-digit', hour12: true }).format(now);
    var wd = new Intl.DateTimeFormat(loc(), { weekday: 'long' }).format(now), ld = new Intl.DateTimeFormat(loc(), { day: 'numeric', month: 'long', year: 'numeric' }).format(now);
    return '<div class="d-brand"><div class="d-logo display" aria-hidden="true">' + esc(initials(org)) + '</div><div class="d-bt"><div class="d-name display">' + esc(org) + '</div><div class="d-tag">' + esc(S.settings['org.tagline'] || '') + '</div></div>' +
      '<div class="d-dt">' + esc(wd) + '<b>' + esc(ld) + '</b>' + T.asOf + ' ' + esc(tm) + '</div></div>' +
      '<div class="d-hero-wrap"><div class="d-hero"><div class="d-ring1"></div><div class="d-blob"></div><div class="d-hero-top"><span class="d-hero-label">' + T.availableFund + '</span><span class="d-year">' + esc(year.label || '') + '</span></div>' +
      '<div class="d-hero-amt display">' + whole(f.closing) + '</div><div class="d-hero-sub">' + (Number(f.opening) ? T.includesCarried.replace('{amount}', whole(f.opening)) : T.collectedMinusSpent) + '</div>' +
      (band ? '<div class="d-split">' + band + '</div>' : '') + more + '</div></div>' +
      '<div class="d-card"><div class="d-head"><h3>' + T.donations + '</h3><span class="d-pill pos">' + pct(collected, committed) + '% ' + T.collectedLower + '</span></div><div class="d-bar"><i style="width:' + Math.min(100, pct(collected, committed)) + '%"></i></div>' +
      '<div class="d-trio"><div><span class="d-k"><span class="d-dot" style="background:var(--text)"></span>' + T.totalPledged + '</span><span class="d-v">' + whole(committed) + '</span></div>' +
      '<div><span class="d-k d-pos"><span class="d-dot" style="background:var(--success)"></span>' + T.collected + '</span><span class="d-v d-pos">' + whole(collected) + '</span></div>' +
      '<div><span class="d-k d-warn"><span class="d-dot" style="background:var(--warning)"></span>' + T.yetToCollect + '</span><span class="d-v d-warn">' + whole(pending) + '</span></div></div></div>' +
      '<div class="d-card"><div class="d-bud-top"><div><div class="d-k2">' + T.approvedBudget + ' · ' + esc(year.label || '') + '</div><div class="d-bud-total display">' + whole(budget) + '</div></div>' +
      '<div class="d-ring" style="background:conic-gradient(var(--primary) 0 ' + Math.min(100, used * 100).toFixed(1) + '%, var(--border) 0)"><div class="d-ring-hole"><b class="display">' + Math.round(used * 100) + '%</b><small>' + T.utilised + '</small></div></div></div>' +
      '<div class="d-duo"><div><span class="d-k"><span class="d-dot" style="background:var(--primary)"></span>' + T.spent + '</span><span class="d-v">' + whole(spent) + '</span></div><div><span class="d-k d-neg"><span class="d-dot" style="background:var(--danger)"></span>' + T.remaining + '</span><span class="d-v d-neg">' + whole(remaining) + '</span></div></div>' +
      (can('money.read_all') ? '<button class="d-link" data-tab="books">' + T.seeBreakdown + ' ' + svg('arrow', 14, 2.4) + '</button>' : '') + '</div>' +
      '<div class="d-card"><div class="d-head"><h3>' + T.byCategory + '</h3></div>' + (ctotal || cats.length ? '<div class="d-cat"><div class="d-donut-wrap"><div class="d-donut" style="background:' + donut(parts) + '"></div><div class="d-donut-hole"><b class="display">' + whole(ctotal) + '</b><small>' + T.collectedLower + '</small></div></div><div class="d-legend">' + legend + '</div></div>' : '<div class="d-empty">' + T.noDonationsYet + '</div>') + '</div>' +
      (todays ? '<div class="d-card" id="todayCard"><div class="d-head"><div><h3>' + T.today + '</h3><div class="d-sub">' + esc(new Intl.DateTimeFormat(loc(), { weekday: 'long', day: 'numeric', month: 'short' }).format(now)) + '</div></div><span class="d-pill ' + (net >= 0 ? 'pos' : 'neg') + '">' + T.net + ' ' + signed(net, true) + '</span></div>' +
        todaySection('in', dons, open.in) + '<div class="t-divider"></div>' + todaySection('out', exps, open.out) + '</div>' : '');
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

  /* ============================================================ shared list helpers */
  var WIN = T.windows;
  function inWindow(dateStr, key) {
    if (!dateStr) return true;
    var w = WIN.filter(function (x) { return x.key === key; })[0]; if (!w || !w.hours) return true;
    var d = new Date(dateStr + 'T00:00:00'); if (isNaN(d)) return true;
    return Date.now() - d.getTime() <= w.hours * 3600000;
  }
  function shortDate(iso) { if (!iso) return '—'; var d = new Date(iso + 'T00:00:00'); return isNaN(d) ? iso : new Intl.DateTimeFormat(loc(), { day: '2-digit', month: 'short', year: 'numeric' }).format(d); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function icon(name, size) { return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[name] + '</svg>'; }
  function searchBox(id, ph, val) { return '<div class="search-wrap">' + icon('search', 16) + '<input type="text" id="' + id + '" placeholder="' + esc(ph) + '" value="' + esc(val) + '" autocomplete="off" aria-label="' + esc(ph) + '">' + (val ? '<button class="clear-btn" data-clear="' + id + '" aria-label="' + esc(T.clear) + '">&times;</button>' : '') + '</div>'; }
  function chips(attr, list, cur, dim) { return '<div class="filter-row"' + (dim ? ' style="opacity:.4;pointer-events:none"' : '') + '>' + list.map(function (c) { return '<button class="chip' + (cur === c.k ? ' active' : '') + '" data-' + attr + '="' + esc(c.k) + '">' + esc(c.l) + '</button>'; }).join('') + '</div>'; }
  function emptyState(text) { return '<div class="empty">' + icon('info', 40) + '<p>' + esc(text) + '</p></div>'; }
  function skeleton() { return '<div class="sk-card sk"></div><div class="sk-card sk" style="height:96px"></div><div class="sk-row sk"></div><div class="sk-row sk"></div><div class="sk-row sk"></div>'; }
  /** Names for the autocomplete: it re-fires an input event on pick so dependent hints update. */
  function attachAuto(input, list, names) {
    function draw() {
      var q = input.value.trim().toLowerCase(); if (!q) { list.className = 'ac-list'; list.innerHTML = ''; return; }
      var m = names.filter(function (n) { return n.toLowerCase().indexOf(q) >= 0; }).slice(0, 8);
      if (!m.length) { list.className = 'ac-list'; list.innerHTML = ''; return; }
      list.innerHTML = m.map(function (n) { return '<div class="ac-item">' + esc(n) + '</div>'; }).join(''); list.className = 'ac-list open';
    }
    input.addEventListener('input', draw); input.addEventListener('focus', draw);
    list.addEventListener('pointerdown', function (e) { var it = e.target.closest('.ac-item'); if (!it) return; e.preventDefault(); input.value = it.textContent; list.className = 'ac-list'; list.innerHTML = ''; input.dispatchEvent(new Event('input', { bubbles: true })); });
    input.addEventListener('blur', function () { setTimeout(function () { list.className = 'ac-list'; list.innerHTML = ''; }, 120); });
  }
  function opts(list, sel, blank) { return (blank ? '<option value="">' + esc(blank) + '</option>' : '') + list.filter(function (x) { return x.is_active !== false; }).map(function (x) { return '<option value="' + x.id + '"' + (x.id === sel ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join(''); }
  function field(label, inner, extra) { return '<div class="field"' + (extra || '') + '><label>' + label + '</label>' + inner + '</div>'; }
  /** Keep the search box focused (with caret) when the list under it is redrawn. */
  function keepFocus(id, fn) { fn(); var el = $('#' + id); if (el) { el.focus(); var n = el.value.length; try { el.setSelectionRange(n, n); } catch (e) { /* ignore */ } } }
  function stagger() { app.querySelectorAll('.rise').forEach(function (el, i) { el.style.animationDelay = Math.min(i, 12) * 28 + 'ms'; }); }

  /* ============================================================ donations */
  var DF = { q: '', win: '48h', f: 'all' };
  function donStatus(p) { return p.status === 'received' || p.status === 'overpaid' ? 'full' : p.status; }
  function badge(kind, text) { return '<span class="badge ' + kind + '">' + esc(text) + '</span>'; }
  async function donations() {
    var r = await Promise.all([D.pledges(S.year), D.donations(S.year), D.donors(), D.attachments()]);
    S.att = r[3]; var L = S.lookups, byDonor = {}; r[2].forEach(function (d) { byDonor[d.id] = d; });
    var pays = {}; r[1].forEach(function (x) { (pays[x.pledge_id] = pays[x.pledge_id] || []).push(x); });
    S.donors = r[2]; S.pays = pays; S.donorIndex = byDonor;
    S.dn = r[0].map(function (p) {
      var d = byDonor[p.donor_id] || {}, mine = pays[p.pledge_id] || [], dates = mine.filter(function (x) { return x.status === 'verified' || x.status === 'pending_verification'; }).map(function (x) { return x.received_on; }).sort();
      return { id: p.pledge_id, donorId: p.donor_id, name: d.full_name || '', cat: byId(L.donorCategories, p.donor_category_id), catId: p.donor_category_id, committed: Number(p.committed_amount) || 0, received: Number(p.received) || 0, due: Number(p.balance_due) || 0, status: p.status, last: dates.length ? dates[dates.length - 1] : '' };
    });
    return donHtml();
  }
  function donRows() {
    var rows = S.dn, f = DF.f, dateless = f === 'pending' || f === 'outstanding';
    if (DF.q.trim()) { var q = DF.q.trim().toLowerCase(); rows = rows.filter(function (d) { return d.name.toLowerCase().indexOf(q) >= 0 || String(d.committed).indexOf(q) >= 0 || String(d.received).indexOf(q) >= 0 || String(d.due).indexOf(q) >= 0; }); }
    if (dateless) rows = rows.filter(function (d) { return f === 'outstanding' ? (d.status === 'pending' || d.status === 'partial') : d.status === 'pending'; });
    else {
      rows = rows.filter(function (d) { return d.status !== 'pending'; });
      if (f === 'partial' || f === 'full') rows = rows.filter(function (d) { return donStatus(d) === f; });
      else if (f !== 'all') rows = rows.filter(function (d) { return d.catId === f; });
    }
    var hidden = 0;
    if (!dateless) { var before = rows.length; rows = rows.filter(function (d) { return inWindow(d.last, DF.win); }); hidden = before - rows.length; rows = rows.slice().sort(function (a, b) { return (b.last || '').localeCompare(a.last || ''); }); }
    else rows = rows.slice().sort(function (a, b) { return b.due - a.due; });
    return { rows: rows, hidden: hidden };
  }
  function donHtml() {
    var L = S.lookups, dateless = DF.f === 'pending' || DF.f === 'outstanding', res = donRows(), rows = res.rows;
    var fl = [{ k: 'all', l: T.all }].concat(L.donorCategories.filter(function (c) { return c.is_active; }).map(function (c) { return { k: c.id, l: c.name }; }), [{ k: 'outstanding', l: T.outstanding }, { k: 'pending', l: T.pendingStatus }, { k: 'partial', l: T.partial }, { k: 'full', l: T.fullyReceived }]);
    var body;
    if (!rows.length && res.hidden) body = emptyState(T.outsideRange.replace('{n}', plural(res.hidden, T.donation, T.donations)));
    else if (!rows.length) body = emptyState(T.noDonationsHere);
    else body = (res.hidden ? '<div class="readonly-banner">' + esc(T.olderHidden.replace('{n}', plural(res.hidden, T.donation, T.donations))) + '</div>' : '') + rows.map(function (d) {
      var st = donStatus(d), kind = d.status === 'overpaid' ? 'full' : st;
      return '<div class="list-row rise" role="button" tabindex="0" data-pledge="' + d.id + '"><div class="avatar">' + esc(initials(d.name)) + '</div><div class="list-main"><div class="list-title">' + esc(d.name) + '</div><div class="list-sub">' + esc(d.cat) + '</div></div>' +
        '<div class="list-right"><div class="list-amt">' + whole(d.received) + ' / ' + whole(d.committed) + '</div>' + badge(kind, T['st_' + d.status] || d.status) + '</div></div>';
    }).join('');
    return searchBox('donQ', T.searchDonations, DF.q) + chips('dwin', WIN.map(function (w) { return { k: w.key, l: w.label }; }), DF.win, dateless) + chips('dfil', fl, DF.f) + '<div id="donList">' + body + '</div>';
  }
  function redrawDon(focus) { var run = function () { app.innerHTML = donHtml(); bind('donations'); stagger(); }; if (focus) keepFocus(focus, run); else run(); }
  function bindDon() {
    var q = $('#donQ'); if (q) q.oninput = function () { DF.q = q.value; redrawDon('donQ'); };
    app.querySelectorAll('[data-clear=donQ]').forEach(function (b) { b.onclick = function () { DF.q = ''; redrawDon(); }; });
    app.querySelectorAll('[data-dwin]').forEach(function (b) { b.onclick = function () { DF.win = b.dataset.dwin; redrawDon(); }; });
    app.querySelectorAll('[data-dfil]').forEach(function (b) { b.onclick = function () { DF.f = b.dataset.dfil; redrawDon(); }; });
    app.querySelectorAll('[data-pledge]').forEach(function (b) { b.onclick = function () { pledgeSheet(b.dataset.pledge); }; b.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pledgeSheet(b.dataset.pledge); } }; });
  }
  function proofBtns(field, id) {
    var mine = (S.att || []).filter(function (a) { return a[field] === id; }), out = '';
    mine.forEach(function (a, i) { out += '<button class="ghost" data-a="pview" data-path="' + esc(a.storage_path) + '">' + T.viewProof + (mine.length > 1 ? ' ' + (i + 1) : '') + '</button>'; });
    if (can('proof.upload')) out += '<button class="ghost" data-a="padd" data-field="' + field + '" data-id="' + id + '">' + T.addProof + '</button>';
    return out;
  }
  function sheetActs() { $('#sheet').querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { rowAction(b.dataset.a, b.dataset.id, b); }; }); }
  function pledgeSheet(id) {
    var d = S.dn.filter(function (x) { return x.id === id; })[0]; if (!d) return; var L = S.lookups;
    var list = (S.pays[id] || []).map(function (r) {
      var acts = '';
      if (r.status === 'verified' && can('donation.void')) acts += '<button class="ghost" data-a="void" data-id="' + r.id + '">' + T.void + '</button>';
      acts += proofBtns('donation_payment_id', r.id);
      return '<li><div><b>' + whole(r.amount) + '</b> <span class="pill ' + esc(r.status) + '">' + esc(label(r.status)) + '</span><br><small class="muted">' + esc(r.doc_no || '') + ' · ' + esc(shortDate(r.received_on)) + ' · ' + esc(byId(L.modes, r.mode_id)) + '</small></div>' + (acts ? '<div class="acts">' + acts + '</div>' : '') + '</li>';
    }).join('');
    var add = can('donation.record') ? '<h3>' + T.addPayment + '</h3><form id="payAddF"><div class="field-row">' + field(T.paymentNow, '<input name="amount" inputmode="decimal" placeholder="0" required>') + field(T.committedKeep, '<input name="committed" inputmode="decimal" placeholder="' + d.committed + '">') + '</div>' +
      '<div class="field-row">' + field(T.date, '<input name="date" type="date" value="' + today() + '" required>') + field(T.mode, '<select name="mode" required>' + opts(L.modes) + '</select>') + '</div>' + field(T.txnRef, '<input name="ref">') + field(T.notes, '<input name="notes">') + proofFields() + '<button class="primary">' + T.save + '</button></form>' : '';
    openSheet(d.name, '<div class="sheet-sub">' + esc(d.cat) + ' ' + badge(d.status === 'overpaid' ? 'full' : donStatus(d), T['st_' + d.status] || d.status) + '</div><div class="d-trio" style="margin-bottom:14px"><div><span class="d-k">' + T.committed + '</span><span class="d-v">' + whole(d.committed) + '</span></div><div><span class="d-k d-pos">' + T.received + '</span><span class="d-v d-pos">' + whole(d.received) + '</span></div><div><span class="d-k d-warn">' + T.balanceDue + '</span><span class="d-v d-warn">' + whole(d.due) + '</span></div></div>' +
      '<ul class="rows">' + (list || '<li class="muted">' + T.none + '</li>') + '</ul>' + add);
    sheetActs();
    var f = $('#payAddF'); if (f) f.onsubmit = function (ev) {
      ev.preventDefault(); var amt = parseAmount(f.amount.value); if (!amt) return toast(T.invalidAmount, true);
      var com = f.committed.value.trim() ? parseAmount(f.committed.value) : null; if (f.committed.value.trim() && !com) return toast(T.invalidAmount, true);
      act(async function () { await D.recordDonation({ yearId: S.year, donorId: d.donorId, amount: amt, modeId: f.mode.value, date: f.date.value, txnRef: f.ref.value.trim(), committed: com && Number(com) !== d.committed ? com : null, categoryId: d.catId, notes: f.notes.value.trim(), ...proofArgs(f) }); });
    };
  }
  /** Proof type + file for a receipt: required unless the organisation has switched the rule off. */
  function proofFields() {
    var needed = String(S.settings['proof.required.donation']) !== 'false';
    return '<div class="field-row">' + field(T.proofType, '<select id="fProofKind" name="proofKind">' + S.lookups.proofKinds.filter(function (k) { return k.is_active; }).map(function (k) { return '<option value="' + k.id + '">' + esc(k.name) + '</option>'; }).join('') + '</select>') +
      field(T.file, '<input id="fProofFile" name="proofFile" type="file" accept="image/*,application/pdf"' + (needed ? ' required' : '') + '>') + '</div>';
  }
  function proofArgs(root) {
    var fileEl = root.querySelector('[name=proofFile]'), kindEl = root.querySelector('[name=proofKind]');
    return { proofFile: fileEl && fileEl.files[0] || null, proofKindId: kindEl ? kindEl.value : null, maxBytes: Number(S.settings['proof.max_bytes']) || 0 };
  }
  function donationSheet() {
    var L = S.lookups, names = S.dn.map(function (d) { return d.name; }).filter(Boolean);
    openSheet(T.logDonation, '<div class="readonly-banner">' + esc(T.mergeNote) + '</div>' +
      field(T.donorName, '<div class="ac-wrap"><input id="fDonor" autocomplete="off" placeholder="' + esc(T.donorEg) + '"><div class="ac-list" id="fDonorAc"></div></div><div id="matchHint"></div>') +
      field(T.donorCategory, '<select id="fCat">' + opts(L.donorCategories) + '</select>') +
      '<div class="field-row">' + field('<span id="lCom">' + T.committed + '</span>', '<input id="fCom" inputmode="decimal" placeholder="0">') + field('<span id="lRec">' + T.received + '</span>', '<input id="fRec" inputmode="decimal" placeholder="0">') + '</div>' +
      '<div class="field-row">' + field(T.paymentDate, '<input id="fDate" type="date" value="' + today() + '">') + field(T.paymentMode, '<select id="fMode">' + opts(L.modes) + '</select>') + '</div>' +
      field(T.txnRef, '<input id="fRef">') + field(T.notesOpt, '<input id="fNotes">') + proofFields() + '<button class="primary" id="saveDon">' + T.logDonationBtn + '</button>');
    var input = $('#fDonor'); attachAuto(input, $('#fDonorAc'), names);
    var match = function () { var n = input.value.trim().toLowerCase(); return n ? S.dn.filter(function (d) { return d.name.trim().toLowerCase() === n; })[0] : null; };
    input.addEventListener('input', function () {
      var m = match(); $('#matchHint').innerHTML = m ? '<div class="readonly-banner" style="margin-top:8px">' + T.existingPledge.replace('{r}', whole(m.received)).replace('{c}', whole(m.committed)) + '</div>' : '';
      $('#lRec').textContent = m ? T.paymentNow : T.received; $('#lCom').textContent = m ? T.committedKeep : T.committed; if (m) $('#fCat').value = m.catId;
    });
    $('#saveDon').onclick = function () {
      var name = input.value.trim(); if (!name) return toast(T.needDonor, true);
      var rec = $('#fRec').value.trim() ? parseAmount($('#fRec').value) : '0', com = $('#fCom').value.trim() ? parseAmount($('#fCom').value) : null;
      if (!rec || ($('#fCom').value.trim() && !com)) return toast(T.invalidAmount, true);
      if (Number(rec) <= 0 && !(com && Number(com) > 0)) return toast(T.invalidAmount, true);
      if (Number(rec) > 0 && !$('#fDate').value) return toast(T.invalidDate, true);
      if (Number(rec) > 0 && String(S.settings['proof.required.donation']) !== 'false' && !proofArgs(document).proofFile) return toast(T.proofNeeded || T.file, true);
      var m = match(), catId = $('#fCat').value;
      act(async function () {
        var donorId = m ? m.donorId : await D.addDonor({ name: name, categoryId: catId });
        if (Number(rec) > 0) await D.recordDonation({ yearId: S.year, donorId: donorId, amount: rec, modeId: $('#fMode').value, date: $('#fDate').value, txnRef: $('#fRef').value.trim(), committed: com && (!m || Number(com) !== m.committed) ? com : null, categoryId: catId, notes: $('#fNotes').value.trim(), ...proofArgs(document) });
        else await D.setPledge(S.year, donorId, com, catId);
      }, m && Number(rec) > 0 ? T.addedTo.replace('{amount}', whole(rec)).replace('{name}', name) : T.saved);
    };
  }

  /* ============================================================ expenses */
  var EF = { q: '', win: '48h', c: 'all' };
  function expPaid(r) { return (r.expense_payments || []).filter(function (p) { return p.status === 'posted'; }).reduce(function (s, p) { return s + Number(p.amount); }, 0); }
  function expDirect(r) { var ids = {}; (S.lookups.fundedBy || []).forEach(function (f) { if (f.is_donor_funded) ids[f.id] = 1; }); return (r.expense_payments || []).some(function (p) { return ids[p.funded_by_id] && p.status === 'posted'; }); }
  function expDonor(r) { var p = (r.expense_payments || []).filter(function (x) { return x.donor_id; })[0]; var d = p && S.donorIndex ? S.donorIndex[p.donor_id] : null; return d ? d.full_name : ''; }
  async function expenses() {
    var res = await Promise.all([D.expenses(S.year), D.attachments(), D.donors()]);
    S.ex = res[0]; S.att = res[1]; S.donors = res[2]; S.donorIndex = {}; res[2].forEach(function (d) { S.donorIndex[d.id] = d; });
    return expHtml();
  }
  function expHtml() {
    var rows = S.ex, cats = {}; S.ex.forEach(function (r) { if (r.expense_categories) cats[r.category_id] = r.expense_categories.name; });
    if (EF.c !== 'all') rows = rows.filter(function (r) { return r.category_id === EF.c; });
    if (EF.q.trim()) { var q = EF.q.trim().toLowerCase(); rows = rows.filter(function (r) { return [r.vendors && r.vendors.name, r.expense_categories && r.expense_categories.name, r.description, expDonor(r)].join(' ').toLowerCase().indexOf(q) >= 0 || String(r.bill_amount).indexOf(q) >= 0; }); }
    var before = rows.length; rows = rows.filter(function (r) { return inWindow(r.bill_date, EF.win); }); var hidden = before - rows.length;
    rows = rows.slice().sort(function (a, b) { return String(b.bill_date || '').localeCompare(String(a.bill_date || '')); });
    var body;
    if (!rows.length && hidden) body = emptyState(T.outsideRange.replace('{n}', plural(hidden, T.expense, T.expenses1)));
    else if (!rows.length) body = emptyState(T.noExpensesHere);
    else body = (hidden ? '<div class="readonly-banner">' + esc(T.olderHidden.replace('{n}', plural(hidden, T.expense, T.expenses1))) + '</div>' : '') + rows.map(function (r) {
      var direct = expDirect(r), who = expDonor(r), cat = r.expense_categories ? r.expense_categories.name : '';
      var kind = r.status === 'paid' || r.status === 'approved' ? 'full' : (r.status === 'rejected' || r.status === 'cancelled' || r.status === 'void') ? 'pending' : 'partial';
      return '<div class="list-row rise" role="button" tabindex="0" data-exp="' + r.id + '"><div class="avatar">' + icon(direct ? 'hand' : 'card', 18) + '</div><div class="list-main"><div class="list-title">' + esc((r.vendors && r.vendors.name) || cat || r.description) + '</div><div class="list-sub">' + esc(cat) + ' · ' + esc(shortDate(r.bill_date)) + (direct ? ' · ' + T.via + ' ' + esc(who || T.donorWord) : '') + '</div></div><div class="list-right"><div class="list-amt">' + whole(r.bill_amount) + '</div>' + badge(kind, label(r.status)) + '</div></div>';
    }).join('');
    var cl = [{ k: 'all', l: T.all }].concat(Object.keys(cats).map(function (k) { return { k: k, l: cats[k] }; }));
    return searchBox('expQ', T.searchExpenses, EF.q) + chips('ewin', WIN.map(function (w) { return { k: w.key, l: w.label }; }), EF.win) + chips('ecat', cl, EF.c) + '<div id="expList">' + body + '</div>';
  }
  function redrawExp(focus) { var run = function () { app.innerHTML = expHtml(); bind('expenses'); stagger(); }; if (focus) keepFocus(focus, run); else run(); }
  function bindExp() {
    var q = $('#expQ'); if (q) q.oninput = function () { EF.q = q.value; redrawExp('expQ'); };
    app.querySelectorAll('[data-clear=expQ]').forEach(function (b) { b.onclick = function () { EF.q = ''; redrawExp(); }; });
    app.querySelectorAll('[data-ewin]').forEach(function (b) { b.onclick = function () { EF.win = b.dataset.ewin; redrawExp(); }; });
    app.querySelectorAll('[data-ecat]').forEach(function (b) { b.onclick = function () { EF.c = b.dataset.ecat; redrawExp(); }; });
    app.querySelectorAll('[data-exp]').forEach(function (b) { b.onclick = function () { expenseDetail(b.dataset.exp); }; b.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); expenseDetail(b.dataset.exp); } }; });
  }
  function expenseDetail(id) {
    var r = S.ex.filter(function (x) { return x.id === id; })[0]; if (!r) return; var uid = S.me.profile.id, L = S.lookups, paid = expPaid(r), acts = '';
    if (r.status === 'submitted' && can('expense.approve') && r.requested_by !== uid) acts += '<button data-a="eapprove" data-id="' + r.id + '">' + T.approve + '</button><button class="ghost" data-a="ereject" data-id="' + r.id + '">' + T.reject + '</button>';
    if (r.status === 'approved' && can('expense.pay')) acts += '<button data-a="epay" data-id="' + r.id + '" data-amt="' + (Number(r.bill_amount) - paid).toFixed(2) + '">' + T.pay + '</button>';
    if (['draft', 'submitted', 'approved'].indexOf(r.status) >= 0 && (r.requested_by === uid || can('expense.void'))) acts += '<button class="ghost" data-a="ecancel" data-id="' + r.id + '">' + T.cancelExpense + '</button>';
    acts += proofBtns('expense_id', r.id);
    var pays = (r.expense_payments || []).map(function (p) { return '<li><div><b>' + whole(p.amount) + '</b> <span class="pill ' + (p.status === 'posted' ? 'paid' : 'void') + '">' + esc(p.status) + '</span><br><small class="muted">' + esc(shortDate(p.paid_on)) + ' · ' + esc(byId(L.modes, p.mode_id)) + '</small></div></li>'; }).join('');
    openSheet((r.vendors && r.vendors.name) || r.description, '<div class="sheet-sub">' + esc(r.expense_categories ? r.expense_categories.name : '') + ' <span class="pill ' + esc(r.status) + '">' + esc(label(r.status)) + '</span></div>' +
      '<p style="margin-bottom:12px;font-size:13.5px">' + esc(r.description) + '</p><div class="d-duo" style="border:0;margin:0 0 14px;padding:0"><div><span class="d-k">' + T.billAmount + '</span><span class="d-v">' + whole(r.bill_amount) + '</span></div><div><span class="d-k d-pos">' + T.paid + '</span><span class="d-v d-pos">' + whole(paid) + '</span></div></div>' +
      '<p class="muted" style="font-size:12px;margin-bottom:10px">' + esc(r.doc_no || '') + ' · ' + esc(shortDate(r.bill_date)) + (r.auto_approved ? ' · ' + T.autoApproved : '') + '</p>' +
      (pays ? '<ul class="rows" style="margin-bottom:12px">' + pays + '</ul>' : '') + (acts ? '<div class="acts" style="justify-content:flex-start">' + acts + '</div>' : ''));
    sheetActs();
  }
  function expenseSheet() {
    var L = S.lookups, names = (L.vendors || []).map(function (v) { return v.name; });
    openSheet(T.logExpense, field(T.category, '<select id="eCat" required>' + opts(L.expenseCategories, null, T.selectCategory) + '</select>') +
      field(T.vendorPaidTo, '<div class="ac-wrap"><input id="eVendor" autocomplete="off" placeholder="' + esc(T.vendorEg) + '"><div class="ac-list" id="eVendorAc"></div></div>') +
      field(T.description, '<input id="eDesc" placeholder="' + esc(T.descHint) + '">') +
      '<div class="field-row">' + field(T.billAmount, '<input id="eAmt" inputmode="decimal" placeholder="0">') + field(T.date, '<input id="eDate" type="date" value="' + today() + '">') + '</div>' +
      field(T.invoice, '<input id="eInv">') + field(T.notesOpt, '<input id="eNotes">') + '<div class="readonly-banner" style="margin-top:6px">' + esc(T.payLater) + '</div><button class="primary" id="saveExp">' + T.logExpenseBtn + '</button>');
    attachAuto($('#eVendor'), $('#eVendorAc'), names);
    $('#saveExp').onclick = function () {
      var cat = $('#eCat').value, amt = parseAmount($('#eAmt').value), vtxt = $('#eVendor').value.trim();
      if (!cat) return toast(T.selectCategory, true); if (!amt) return toast(T.invalidAmount, true); if (!$('#eDate').value) return toast(T.invalidDate, true);
      var v = (L.vendors || []).filter(function (x) { return x.name.trim().toLowerCase() === vtxt.toLowerCase(); })[0];
      var desc = $('#eDesc').value.trim() || vtxt || byId(L.expenseCategories, cat);
      act(function () { return D.submitExpense({ yearId: S.year, categoryId: cat, vendorId: v ? v.id : '', description: desc, amount: amt, invoiceNo: $('#eInv').value.trim(), date: $('#eDate').value, notes: $('#eNotes').value.trim() }); });
    };
  }

  /* ============================================================ budget (the Books tab) */
  async function books() {
    var res = await Promise.all([D.totals(S.year), D.flags(S.year)]), t = res[0], flags = res[1], f = t.fund || {}, year = S.lookups.years.filter(function (y) { return y.id === S.year; })[0] || {};
    var budget = Number(f.budget_total) || 0, spent = Number(f.spent) || 0, remaining = Number(f.budget_remaining) || 0, used = budget > 0 ? Math.round(spent / budget * 100) : 0;
    var cell = function (dot, k, v, cls) { return '<div><span class="d-k' + (cls ? ' ' + cls : '') + '"><span class="d-dot" style="background:' + dot + '"></span>' + k + '</span><span class="d-v ' + (cls || '') + '">' + whole(v) + '</span></div>'; };
    var sorted = (t.budget || []).slice().sort(function (a, b) { return (Number(b.budget_amount) || 0) - (Number(a.budget_amount) || 0); });
    var grid = sorted.map(function (c) {
      var b = Number(c.budget_amount) || 0, sp = Number(c.spent) || 0, pc = b > 0 ? Math.round(sp / b * 100) : (sp > 0 ? 100 : 0), over = b > 0 && sp > b;
      return '<div class="budget-cell rise"><div class="bname" title="' + esc(c.category) + '">' + esc(c.category) + '</div><div class="bamt"><span class="spent-num">' + whole(sp) + '</span>' + (b ? ' / ' + whole(b) : '') + '</div><div style="display:flex;align-items:center;margin-top:7px"><div class="budget-track" style="flex:1"><div class="budget-fill' + (over ? ' over' : '') + '" style="width:' + Math.min(100, pc) + '%"></div></div><span class="budget-pct-tag' + (over ? ' over' : '') + '">' + pc + '%</span></div></div>';
    }).join('');
    var fl = flags.map(function (x) { return '<li><span>' + esc(x.flag) + ' · ' + esc(x.doc_no || '') + '</span><span class="muted">' + esc(x.detail || '') + '</span></li>'; }).join('');
    return '<div class="d-card" style="margin-top:2px"><div class="d-head"><h3>' + T.budget + ' · ' + esc(year.label || '') + '</h3><span class="d-pill ' + (remaining >= 0 ? 'pos' : 'neg') + '">' + used + '% ' + T.utilised + '</span></div><div class="d-bar"><i style="width:' + Math.min(100, used) + '%"></i></div>' +
      '<div class="d-trio">' + cell('var(--text)', T.approved, budget, '') + cell('var(--primary)', T.spent, spent, '') + cell('var(--danger)', T.remaining, remaining, 'd-neg') + '</div></div>' +
      (sorted.length ? '<div class="section-head"><h2>' + T.byCategoryBudget + '</h2><span>' + T.highestFirst + '</span></div><div class="chart-card"><div class="budget-grid">' + grid + '</div></div>' : emptyState(T.noBudget)) +
      (fl ? '<h3>' + T.flags + '</h3><ul class="rows">' + fl + '</ul>' : '');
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
    var invF = $('#invForm');
    if (tab === 'donations') bindDon(); if (tab === 'expenses') bindExp();
    stagger();
    if (invF) invF.onsubmit = function (ev) {
      ev.preventDefault(); act(function () { return D.inviteUser(invF.email.value.trim(), invF.name.value.trim(), invF.role.value); });
    };
    app.querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { rowAction(b.dataset.a, b.dataset.id, b); }; });
    app.querySelectorAll('.d-link[data-tab]').forEach(function (b) { b.onclick = function () { show(b.dataset.tab); }; });
    app.querySelectorAll('.t-head').forEach(function (h) {
      h.onclick = function () {
        var sec = h.parentNode, on = sec.dataset.open !== '1'; sec.dataset.open = on ? '1' : '0'; h.setAttribute('aria-expanded', on ? 'true' : 'false');
        var o = todayOpen(); o[sec.dataset.k] = on ? 1 : 0; saveTodayOpen(o);
      };
    });
  }
  async function rowAction(a, id, btn) {
    var r;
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
      if (S.me.profile.status !== 'active' || !S.perms.length || !firstTab()) { setAuthed(false); render('<div class="card auth"><p class="note">' + esc(T.notListed) + '</p><button id="out2">' + T.signOut + '</button></div>'); $('#out2').onclick = function () { D.signOut(); }; return; }
      S.lookups = await D.lookups();
      var open = (S.lookups.years || []).filter(function (y) { return y.status === 'open'; })[0] || S.lookups.years[0];
      S.year = S.year || (open && open.id);
      await show(firstTab().id);
    } catch (e) { setAuthed(false); render('<div class="card auth"><p class="note bad">' + esc(nice(e)) + '</p><button id="retry">' + T.retry + '</button></div>'); $('#retry').onclick = function () { enter(session); }; }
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
