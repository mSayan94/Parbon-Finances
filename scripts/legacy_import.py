#!/usr/bin/env python3
"""
One-off import of the legacy workbook into the v2 database. Contains NO data: the workbook path is an
argument and the generated SQL goes to import-data/ (gitignored). Usage:

  python3 scripts/legacy_import.py WORKBOOK.xlsx --year-label 2026 [--commit]

Without --commit the whole import runs in a transaction that is ROLLED BACK (dry run) and prints the
reconciliation. Rules (docs/decisions.md): A5 opening balance -> bank; A7 duplicate donors merged into
one donor and one pledge (committed amounts added); A8 expenses with no mode get an inactive
"unknown" mode and are flagged. Everything imported is source='import', status already final
(verified / paid), because these are historical facts, not new submissions to approve.
"""
import argparse, datetime, os, re, subprocess, sys, uuid, collections
import openpyxl

ap = argparse.ArgumentParser()
ap.add_argument('workbook'); ap.add_argument('--year-label', required=True)
ap.add_argument('--commit', action='store_true')
ap.add_argument('--unknown-mode-name', default='Unknown (legacy)')
args = ap.parse_args()

def norm(s): return re.sub(r'\s+', ' ', str(s or '').strip()).lower()
def q(s): return "'" + str(s).replace("'", "''") + "'" if s is not None else 'null'
def dec(v): return '%.2f' % float(v or 0)
def day(v):
    if isinstance(v, (datetime.datetime, datetime.date)): return v.strftime('%Y-%m-%d')
    m = re.match(r'(\d{4}-\d{2}-\d{2})', str(v or ''))
    return m.group(1) if m else None
def uid(): return str(uuid.uuid4())

wb = openpyxl.load_workbook(args.workbook, data_only=True)
dws, ews, pws, bws = wb['Donations'], wb['Expenses'], wb['Payments Log'], wb['Bank Ledger']
don = [r for r in dws.iter_rows(min_row=2, values_only=True) if r[3] and r[1]]
exp = [r for r in ews.iter_rows(min_row=2, values_only=True) if r[0] and r[5] and isinstance(r[0], datetime.datetime)]
log = [r for r in pws.iter_rows(min_row=2, values_only=True) if r[0]]
opening = next((r for r in bws.iter_rows(min_row=2, max_row=3, values_only=True) if r[2] == 'Opening Balance'), None)

out, flags = [], []
def sql(s): out.append(s)

# ---- lookups by name (these are data rows, resolved here, never in a migration)
sql("create temp table _l (kind text, name text, id uuid);")
for kind, tbl in [('cat', 'donor_categories'), ('mode', 'payment_modes'), ('stage', 'payment_stages'), ('fund', 'funded_by_types'), ('acct', 'accounts')]:
    sql(f"insert into _l select '{kind}', name, id from public.{tbl};")
sql(f"select id as y from public.puja_years where label = {q(args.year_label)} \\gset")
sql("select app.audit_ctx('legacy_import', 'Imported from the legacy workbook') \\g /dev/null")
def L(kind, name): return f"(select id from _l where kind='{kind}' and name={q(name)})"

# ---- unknown mode (A8): inactive, so nobody can pick it for new entries; posts to the bank account
need_unknown = any(not r[6] for r in exp)
if need_unknown:
    sql(f"insert into public.payment_modes (name, default_account_id, requires_proof, requires_txn_ref, sort_order, is_active) "
        f"values ({q(args.unknown_mode_name)}, {L('acct', 'Bank')}, false, false, 900, false);")
    sql(f"insert into _l select 'mode', name, id from public.payment_modes where name={q(args.unknown_mode_name)};")

# ---- opening balance (A5: carried forward into the bank account)
if opening:
    sql(f"select app.post_ledger(:'y', {L('acct', 'Bank')}, {q(day(opening[0]))}, 'in', {dec(opening[5])}, 'opening', null, 'Opening balance carried forward (legacy)');")

# ---- donors and pledges (A7 merge on normalised name)
donors = collections.OrderedDict()   # norm -> dict
for r in don:
    k = norm(r[3]); d = donors.setdefault(k, dict(id=uid(), name=str(r[3]).strip(), cat=r[2], block=None, flat=None, committed=0.0, rows=[], pid=uid()))
    d['block'] = d['block'] or (str(r[4]).strip() if r[4] else None); d['flat'] = d['flat'] or (str(r[5]).strip() if r[5] else None)
    d['committed'] += float(r[6] or 0); d['rows'].append(r)
for k, d in donors.items():
    sql(f"insert into public.donors (id, full_name, donor_category_id, block, flat, source) values ('{d['id']}', {q(d['name'])}, {L('cat', d['cat'])}, {q(d['block'])}, {q(d['flat'])}, 'import');")
    sql(f"insert into public.pledges (id, year_id, donor_id, donor_category_id, committed_amount, source) values ('{d['pid']}', :'y', '{d['id']}', {L('cat', d['cat'])}, {dec(d['committed'])}, 'import');")

# ---- donation payments: the Payments Log gives real per-payment history; the rest of each donor's
# typed "received via bank/cash" total is imported as one legacy payment per sheet row.
logs = collections.defaultdict(list)
for r in log: logs[norm(r[3])].append(dict(date=r[1], amount=float(r[5]), mode=r[6], kind=r[7], note=r[9], rec=r[8]))
unmatched_log = [k for k in logs if k not in donors]
payments = []   # (donor, date, mode, amount, note, review)
for k, d in donors.items():
    rows = [dict(date=r[9], mode=r[10], cap=float(r[7] or 0)) for r in d['rows'] if float(r[7] or 0) > 0]
    for lp in sorted(logs.get(k, []), key=lambda x: str(x['date'])):
        amt = lp['amount']; target = next((x for x in rows if x['cap'] >= amt - 0.005 and x['mode'] == lp['mode']), None) or next((x for x in rows if x['cap'] >= amt - 0.005), None)
        review = False
        if target: target['cap'] -= amt
        else: review = True; flags.append(f"payment log exceeds received total for a donor (₹{amt:.2f})")
        when = lp['date']
        if not day(when):   # undated log row: take the donor's own payment date, and flag it
            when = (target or {}).get('date') or lp['rec']; review = True
            flags.append('a payment log row has no date; dated from the donor row')
        payments.append((d, when, lp['mode'], amt, f"Legacy payment log {lp['kind']}" + (' (date inferred)' if review and day(lp['date']) is None else ''), review))
    for x in rows:
        if x['cap'] > 0.005: payments.append((d, x['date'], x['mode'], x['cap'], 'Legacy balance (no per-payment history)', False))
payments.sort(key=lambda p: (str(p[1]), p[0]['name']))
for d, dt, mode, amt, note, review in payments:
    pid = uid()
    sql(f"insert into public.donation_payments (id, doc_no, year_id, pledge_id, amount, mode_id, account_id, received_on, notes, status, verified_at, source, needs_review) "
        f"values ('{pid}', app.next_doc_no('donation', :'y'), :'y', '{d['pid']}', {dec(amt)}, {L('mode', mode)}, "
        f"(select default_account_id from public.payment_modes where id = {L('mode', mode)}), {q(day(dt))}, {q(note)}, 'verified', now(), 'import', {str(review).lower()});")
    sql(f"select app.post_ledger(:'y', (select default_account_id from public.payment_modes where id = {L('mode', mode)}), {q(day(dt))}, 'in', {dec(amt)}, 'donation_payment', '{pid}', "
        f"(select doc_no from public.donation_payments where id='{pid}'));")

# ---- expenses and their single payment
cats, vendors = {}, {}
for r in exp:
    cats.setdefault(r[2], uid()); vendors.setdefault(r[3], uid()) if r[3] else None
for name, i in cats.items(): sql(f"insert into public.expense_categories (id, name) values ('{i}', {q(name)});")
for name, i in vendors.items(): sql(f"insert into public.vendors (id, name) values ('{i}', {q(name)});")
for r in sorted(exp, key=lambda r: (r[0], str(r[2]))):
    date, _, cat, vendor, stage, amt, mode, ref, fund, donor, note = r[:11]
    eid, pid = uid(), uid(); review = not mode; mode = mode or args.unknown_mode_name
    donor_id = None
    if fund and 'donor' in str(fund).lower():
        dd = donors.get(norm(donor)); donor_id = dd['id'] if dd else None
        if not dd: flags.append('direct donor payment names a donor with no donation row')
    desc = (str(cat) + (' — ' + str(vendor) if vendor else '') + (' (' + str(note).strip() + ')' if note else ''))[:200]
    sql(f"insert into public.expenses (id, doc_no, year_id, category_id, vendor_id, description, bill_amount, invoice_no, bill_date, status, approvals_required, requested_at, source) "
        f"values ('{eid}', app.next_doc_no('expense', :'y'), :'y', '{cats[cat]}', {q(vendors.get(vendor))}, {q(desc)}, {dec(amt)}, {q(ref)}, {q(day(date))}, 'paid', 0, {q(day(date))}, 'import');")
    f_id = L('fund', fund or 'Bank Account')
    acct = f"(select id from public.accounts where type='pass_through' and is_active order by sort_order limit 1)" if donor_id else f"(select default_account_id from public.payment_modes where id = {L('mode', mode)})"
    sql(f"insert into public.expense_payments (id, expense_id, year_id, stage_id, amount, mode_id, funded_by_id, donor_id, account_id, paid_on, txn_ref, no_bill_reason, source, needs_review) "
        f"values ('{pid}', '{eid}', :'y', {L('stage', stage) if stage else 'null'}, {dec(amt)}, {L('mode', mode)}, {f_id}, {q(donor_id)}, {acct}, {q(day(date))}, {q(ref)}, 'legacy import: no bill on file', 'import', {str(review).lower()});")
    doc = f"(select doc_no from public.expenses where id='{eid}')"
    if donor_id:
        sql(f"select app.post_ledger(:'y', {acct}, {q(day(date))}, 'in', {dec(amt)}, 'donor_funded_in', '{pid}', {doc});")
        sql(f"select app.post_ledger(:'y', {acct}, {q(day(date))}, 'out', {dec(amt)}, 'donor_funded_out', '{pid}', {doc});")
    else:
        sql(f"select app.post_ledger(:'y', {acct}, {q(day(date))}, 'out', {dec(amt)}, 'expense_payment', '{pid}', {doc});")
sql("select app.audit_ctx(null, null);")

# ---- expected figures straight from the workbook rows (not from cached totals)
exp_total = sum(float(r[5]) for r in exp); direct = sum(float(r[5]) for r in exp if r[8] and 'donor' in str(r[8]).lower())
rec_total = sum(float(r[7] or 0) for r in don); log_total = sum(float(r[5]) for r in log)
cash_rec = sum(float(r[7] or 0) for r in don if r[10] == 'Cash'); cash_exp = sum(float(r[5]) for r in exp if r[6] == 'Cash' and not (r[8] and 'donor' in str(r[8]).lower()))
op = float(opening[5]) if opening else 0.0
exp_figs = dict(donors=len(donors), donor_rows=len(don), pledges_committed=sum(float(r[6] or 0) for r in don), received=rec_total,
                payments=len(payments), expenses=len(exp), expenses_total=exp_total, direct_donor=direct,
                cash_balance=cash_rec - cash_exp, bank_balance=op + (rec_total - cash_rec) - (exp_total - direct - cash_exp),
                opening=op, log_total=log_total, unmatched_log_donors=len(unmatched_log))
checks = f"""
select 'donors' k, count(*)::numeric v from public.donors
union all select 'pledges_committed', coalesce(sum(committed_amount),0) from public.pledges
union all select 'received (verified payments)', coalesce(sum(amount),0) from public.donation_payments where status='verified'
union all select 'payments', count(*) from public.donation_payments
union all select 'expenses', count(*) from public.expenses
union all select 'expenses_total', coalesce(sum(bill_amount),0) from public.expenses
union all select 'paid_total', coalesce(sum(amount),0) from public.expense_payments where status='posted'
union all select 'direct_donor', coalesce(sum(amount),0) from public.expense_payments where status='posted' and donor_id is not null
union all select 'bank_balance', coalesce(sum(case direction when 'in' then amount else -amount end),0) from public.ledger_entries where account_id={L('acct','Bank')}
union all select 'cash_balance', coalesce(sum(case direction when 'in' then amount else -amount end),0) from public.ledger_entries where account_id={L('acct','Cash box')}
union all select 'pass_through_net', coalesce(sum(case direction when 'in' then amount else -amount end),0) from public.ledger_entries where account_id=(select id from public.accounts where type='pass_through')
union all select 'flagged_for_review', (select count(*) from public.donation_payments where needs_review) + (select count(*) from public.expense_payments where needs_review)
union all select 'overpaid_pledges', count(*) from public.v_pledge_status where year_id=:'y' and status='overpaid';
"""
body = "\n".join(out)
final = ("begin;\n" + body + "\n\\echo === RECONCILIATION (database) ===\n" + checks.replace('union all', 'union all') +
         "\n" + ("commit;" if args.commit else "rollback;") + "\n")
os.makedirs('import-data', exist_ok=True)
path = 'import-data/legacy_import.sql'; open(path, 'w').write(final)
print('EXPECTED from workbook:'); [print(f'  {k:24} {v:,.2f}' if isinstance(v, float) else f'  {k:24} {v}') for k, v in exp_figs.items()]
print('flags while preparing:', len(flags), sorted(set(flags)))
print('mode:', 'COMMIT' if args.commit else 'DRY RUN (rolled back)')
env = dict(os.environ)
url = [l.split('=', 1)[1].strip().strip('"') for l in open('.env') if l.startswith('DATABASE_URL=')][0]
r = subprocess.run(['psql', url, '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-F', ' | ', '-f', path], capture_output=True, text=True)
print(r.stdout[-2500:]); print(r.stderr[-1500:]); sys.exit(r.returncode)
