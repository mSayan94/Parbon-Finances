/**
 * The ONLY module that talks to Supabase. The UI calls PF.data.* and nothing else.
 * Swapping the backend later means replacing this file. All writes go through database
 * functions (SECURITY DEFINER); the client never writes money tables.
 */
(function () {
  'use strict';
  var CFG = self.PF_CONFIG;
  var sb = self.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  function ok(r) { if (r.error) { var e = new Error(r.error.message); e.code = r.error.code; throw e; } return r.data; }
  function rpc(fn, args) { return sb.rpc(fn, args || {}).then(ok); }
  function table(name, q) { return q(sb.from(name)).then(ok); }

  var D = {
    /* ---------------- session */
    session: function () { return sb.auth.getSession().then(function (r) { return r.data.session; }); },
    onAuth: function (cb) { return sb.auth.onAuthStateChange(function (_e, s) { cb(s); }); },
    signIn: function (email, password) { return sb.auth.signInWithPassword({ email: email, password: password }).then(ok); },
    signUp: function (email, password, fullName) {
      return sb.auth.signUp({ email: email, password: password,
        options: { data: { full_name: fullName || '' }, emailRedirectTo: location.origin + location.pathname } }).then(ok);
    },
    resetPassword: function (email) { return sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }).then(ok); },
    setPassword: function (password) { return sb.auth.updateUser({ password: password }).then(ok); },
    signOut: function () { return sb.auth.signOut(); },

    /* ---------------- reads */
    publicSettings: function () {
      return table('settings', function (t) { return t.select('key,value'); }).then(toMap);
    },
    settings: function () { return table('settings', function (t) { return t.select('key,value'); }).then(toMap); },
    me: function () {
      return Promise.all([
        rpc('my_permissions'),
        sb.auth.getUser().then(ok),
      ]).then(function (a) {
        var uid = a[1].user.id;
        return table('profiles', function (t) { return t.select('id,full_name,email,status').eq('id', uid).single(); })
          .then(function (p) { return { profile: p, permissions: a[0] || [] }; });
      });
    },
    lookups: function () {
      var q = function (n, cols) { return table(n, function (t) { return t.select(cols || '*').order('sort_order', { ascending: true }).order('name'); }); };
      return Promise.all([
        table('puja_years', function (t) { return t.select('*').order('start_date', { ascending: false }); }),
        q('donor_categories'), q('payment_modes'), q('payment_stages'), q('funded_by_types'), q('expense_categories'),
        table('vendors', function (t) { return t.select('*').eq('is_active', true).order('name'); }),
        table('roles', function (t) { return t.select('id,name,description,is_system_admin,is_active').eq('is_active', true).order('name'); }),
        q('proof_kinds'),
      ]).then(function (a) {
        return { years: a[0], donorCategories: a[1], modes: a[2], stages: a[3], fundedBy: a[4], expenseCategories: a[5], vendors: a[6], roles: a[7], proofKinds: a[8] };
      });
    },
    donors: function () { return table('donors', function (t) { return t.select('id,full_name,block,flat,donor_category_id').eq('is_active', true).order('full_name'); }); },
    totals: function (yearId) { return rpc('dashboard_totals', { p_year_id: yearId }); },
    today: function (date) { return rpc('get_today', { p_date: date }); },
    pledges: function (yearId) { return table('v_pledge_status', function (t) { return t.select('*').eq('year_id', yearId); }); },
    donations: function (yearId) {
      return table('donation_payments', function (t) {
        return t.select('*,pledges(donors(full_name))').eq('year_id', yearId).order('created_at', { ascending: false }).limit(300);
      });
    },
    expenses: function (yearId) {
      return table('expenses', function (t) {
        return t.select('*,vendors(name),expense_categories(name),expense_payments(id,amount,status,paid_on,mode_id,stage_id,funded_by_id,donor_id)')
          .eq('year_id', yearId).order('requested_at', { ascending: false }).limit(300);
      });
    },
    budget: function (yearId) { return table('v_budget_vs_actual', function (t) { return t.select('*').eq('year_id', yearId); }); },
    flags: function (yearId) { return table('v_flags', function (t) { return t.select('*').eq('year_id', yearId); }); },
    users: function () {
      return Promise.all([
        table('profiles', function (t) { return t.select('id,full_name,email,status,created_at').order('created_at'); }),
        table('user_roles', function (t) { return t.select('user_id,role_id,granted_at').is('revoked_at', null); }),
        table('user_invites', function (t) { return t.select('*').order('created_at', { ascending: false }); }),
      ]).then(function (a) { return { profiles: a[0], userRoles: a[1], invites: a[2] }; });
    },

    /* ---------------- workflow writes (database functions only) */
    addDonor: function (d) {
      return table('donors', function (t) {
        return t.insert({ full_name: d.name, donor_category_id: d.categoryId, block: d.block || null, flat: d.flat || null }).select('id').single();
      }).then(function (r) { return r.id; });
    },
    recordDonation: async function (a) {
      var proof = a.proofFile ? await storeProof(a.proofFile, a.proofKindId, a.maxBytes) : null;
      return rpc('record_donation', { p_year_id: a.yearId, p_donor_id: a.donorId, p_amount: a.amount, p_mode_id: a.modeId,
        p_received_on: a.date, p_txn_ref: a.txnRef || null, p_committed: a.committed || null, p_category_id: a.categoryId || null, p_notes: a.notes || null,
        p_proof: proof });
    },
    setPledge: function (yearId, donorId, committed, categoryId) { return rpc('set_pledge', { p_year_id: yearId, p_donor_id: donorId, p_committed: committed, p_category_id: categoryId || null }); },
    voidDonation: function (id, reason) { return rpc('void_donation', { p_payment_id: id, p_reason: reason }); },
    submitExpense: function (a) {
      return rpc('submit_expense', { p_year_id: a.yearId, p_category_id: a.categoryId, p_vendor_id: a.vendorId || null,
        p_description: a.description, p_bill_amount: a.amount, p_invoice_no: a.invoiceNo || null, p_bill_date: a.date, p_notes: a.notes || null });
    },
    approveExpense: function (id, comment) { return rpc('approve_expense', { p_expense_id: id, p_comment: comment || null }); },
    rejectExpense: function (id, reason) { return rpc('reject_expense', { p_expense_id: id, p_reason: reason }); },
    cancelExpense: function (id, reason) { return rpc('cancel_expense', { p_expense_id: id, p_reason: reason }); },
    payExpense: function (a) {
      return rpc('pay_expense', { p_expense_id: a.expenseId, p_amount: a.amount, p_mode_id: a.modeId, p_stage_id: a.stageId,
        p_funded_by_id: a.fundedById, p_paid_on: a.date, p_donor_id: a.donorId || null, p_txn_ref: a.txnRef || null, p_no_bill_reason: a.noBillReason || null });
    },
    voidExpensePayment: function (id, reason) { return rpc('void_expense_payment', { p_payment_id: id, p_reason: reason }); },

    /* ---------------- proofs (files in private storage, registered through attach_proof) */
    attachments: function () {
      return table('attachments', function (t) {
        return t.select('id,kind_id,file_name,storage_path,donation_payment_id,expense_id,expense_payment_id').is('removed_at', null).is('superseded_by', null);
      });
    },
    uploadProof: async function (file, kindId, parent, maxBytes) {
      var pr = await storeProof(file, kindId, maxBytes);
      return rpc('attach_proof', { p_kind_id: pr.kind_id, p_storage_path: pr.storage_path, p_file_name: pr.file_name, p_mime: pr.mime,
        p_size_bytes: pr.size_bytes, p_sha256: pr.sha256, p_donation_payment_id: parent.donationPaymentId || null, p_expense_id: parent.expenseId || null,
        p_expense_payment_id: parent.expensePaymentId || null, p_supersedes: null });
    },
    proofUrl: function (path) { return sb.storage.from('proofs').createSignedUrl(path, 120).then(ok).then(function (r) { return r.signedUrl; }); },

    /* ---------------- admin */
    inviteUser: function (email, name, roleId) { return rpc('invite_user', { p_email: email, p_full_name: name || '', p_role_id: roleId }); },
    cancelInvite: function (id, reason) { return rpc('cancel_invite', { p_invite_id: id, p_reason: reason }); },
    removeUser: function (id, reason) { return rpc('remove_user', { p_user_id: id, p_reason: reason }); },
    grantRole: function (uid, rid) { return rpc('grant_role', { p_user_id: uid, p_role_id: rid }); },
    revokeRole: function (uid, rid, reason) { return rpc('revoke_role', { p_user_id: uid, p_role_id: rid, p_reason: reason }); },
    /** Report a denied attempt (it rolls back with its own transaction, so the client logs it). */
    logEvent: function (type, detail) { return rpc('log_event', { p_type: type, p_detail: detail || {} }).catch(function () {}); },
  };

  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  /** Photos are shrunk to WebP so a phone picture fits the size limit; PDFs pass through untouched. */
  /** Uploads a proof file to private storage and returns the details the database needs to register it. */
  async function storeProof(file, kindId, maxBytes) {
    var p = await prepare(file, maxBytes);
    var sha = hex(await crypto.subtle.digest('SHA-256', await p.blob.arrayBuffer()));
    var uid = (await sb.auth.getUser().then(ok)).user.id;
    var path = uid + '/' + sha.slice(0, 16) + '-' + Date.now() + '.' + p.ext;
    var up = await sb.storage.from('proofs').upload(path, p.blob, { contentType: p.mime, upsert: false });
    if (up.error) throw new Error(up.error.message);
    return { kind_id: kindId, storage_path: path, file_name: file.name || ('proof.' + p.ext), mime: p.mime, size_bytes: p.blob.size, sha256: sha };
  }
  async function prepare(file, maxBytes) {
    if (!/^image\//.test(file.type) || file.type === 'image/webp' && (!maxBytes || file.size <= maxBytes)) {
      return { blob: file, mime: file.type, ext: (file.type.split('/')[1] || 'bin').replace('jpeg', 'jpg') };
    }
    var bmp = await createImageBitmap(file), scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    var c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    var blob = null;
    for (var q = 0.82; q >= 0.4; q -= 0.14) {
      blob = await new Promise(function (r) { c.toBlob(r, 'image/webp', q); });
      if (!maxBytes || (blob && blob.size <= maxBytes)) break;
    }
    if (!blob) throw new Error('This browser could not prepare the image.');
    return { blob: blob, mime: 'image/webp', ext: 'webp' };
  }
  function toMap(rows) { var m = {}; (rows || []).forEach(function (r) { m[r.key] = r.value; }); return m; }

  self.PF = self.PF || {};
  self.PF.data = D;
})();
