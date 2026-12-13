import type { Page, Route } from '@playwright/test';

const REF = 'cgcwadfwdlrhzckuxnqc';
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const USER_ID = 'u1';
const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER_ID, email: 'tester@example.test', role: 'authenticated', exp: 4102444800 })}.sig`;
const user = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'tester@example.test', app_metadata: {}, user_metadata: {}, created_at: '2030-01-01T00:00:00Z' };

export interface Call { fn: string; body: Record<string, unknown> }
/** Test fixtures: invented organisation, lookups and money. Real values come from the database. */
export const FIXTURE: Record<string, unknown> = {
  organisation_memberships: [{ organisations: { id: 'o1', name: 'Test Org', slug: 'test-org' } }],
  puja_years: [{ id: 'y1', label: 'Year A', start_date: '2030-01-01', end_date: '2030-12-31', status: 'open' }],
  settings: [{ key: 'currency.code', value: 'USD' }, { key: 'number.grouping', value: 'en-US' }, { key: 'org.name', value: 'Test Org' }, { key: 'timezone', value: 'UTC' },
    { key: 'ui.role_preview', value: 1 }, { key: 'ui.role_preview_user', value: USER_ID }, { key: 'org.logo_url', value: './icons/parbon-logo.svg' }, { key: 'quicklog.step', value: 500 }, { key: 'quicklog.chips', value: [500, 2000] }, { key: 'approval.threshold', value: 2000 }, { key: 'proof.max_bytes', value: 1048576 }, { key: 'proof.allowed_mime', value: ['image/png', 'application/pdf'] }, { key: 'labels.status', value: { submitted: 'Submitted', paid: 'Paid', verified: 'Recorded' } }],
  payment_modes: [{ id: 'm1', name: 'Mode One', is_active: true, sort_order: 1, default_account_id: 'a1', requires_proof: true, requires_txn_ref: false }, { id: 'm2', name: 'Cash box', is_active: true, sort_order: 2, default_account_id: 'a1', requires_proof: false, requires_txn_ref: false }],
  accounts: [{ id: 'a1', name: 'Account One', type: 'bank', is_active: true, sort_order: 1 }],
  donors: [{ id: 'd1', full_name: 'Donor One', block: 'B', flat: '1', phone: null, email: null, donor_category_id: null, is_active: true }],
  donor_categories: [], proof_kinds: [{ id: 'k1', name: 'Screenshot', is_active: true, sort_order: 1 }],
  expense_categories: [{ id: 'c1', name: 'Category One', is_active: true, sort_order: 1, event_id: null, parent_id: null, is_misc: false }, { id: 'g1', name: 'Decor', is_active: true, sort_order: 10, event_id: 'ev1', parent_id: null, is_misc: false }, { id: 'c2', name: 'Flowers', is_active: true, sort_order: 11, event_id: 'ev1', parent_id: 'g1', is_misc: false }, { id: 'c3', name: 'Miscellaneous', is_active: true, sort_order: 99, event_id: 'ev1', parent_id: null, is_misc: true }], vendors: [{ id: 'v1', name: 'Vendor One', phone: null, is_active: true }],
  events: [{ id: 'ev1', year_id: 'y1', name: 'Event One', description: null, starts_on: '2030-03-01', ends_on: '2030-03-02', status: 'active' }], funds: [], sponsors: [{ id: 'sn1', name: 'Sponsor One', contact_name: null, phone: null, email: null, notes: null, is_active: true }], payment_stages: [{ id: 's1', name: 'Stage One', is_active: true, sort_order: 1 }], funded_by_types: [{ id: 'f1', name: 'Fund One', is_donor_funded: false, is_active: true, sort_order: 1 }],
  profiles: [{ id: USER_ID, full_name: 'Tester', email: 'tester@example.test', status: 'active' }, { id: 'u2', full_name: 'Other Person', email: 'o@example.test', status: 'active' }],
  v_sponsorship_status: [{ sponsorship_id: 'ss1', year_id: 'y1', sponsor_id: 'sn1', event_id: 'ev1', committed_amount: 10000, received: 4000, paid_to_us: 4000, paid_to_vendors: 0, outstanding: 6000, status: 'partial' }],
  v_pledge_status: [{ pledge_id: 'p1', year_id: 'y1', donor_id: 'd1', committed_amount: 1000, via_accounts: 400, via_donor_payment: 0, received: 400, balance_due: 600, status: 'part_paid' }],
  donation_payments: [{ id: 'dp1', doc_no: 'DON-1', amount: 400, received_on: '2030-02-01', status: 'verified', txn_ref: null, notes: null, mode_id: 'm1', pledge_id: 'p1', void_reason: null, pledges: { donor_id: 'd1' } }],
  expenses: [
    { id: 'e1', doc_no: 'EXP-1', year_id: 'y1', category_id: 'c1', vendor_id: 'v1', description: 'Own expense', bill_amount: 5000, invoice_no: 'I1', bill_date: '2030-03-01', status: 'submitted', approvals_required: 1, auto_approved: false, unbudgeted: false, requested_by: USER_ID, requested_at: '2030-03-01T00:00:00Z', decision_reason: null },
    { id: 'e2', doc_no: 'EXP-2', year_id: 'y1', category_id: 'c1', vendor_id: 'v1', description: 'Someone else expense', bill_amount: 3000, invoice_no: 'I2', bill_date: '2030-03-02', status: 'submitted', approvals_required: 1, auto_approved: false, unbudgeted: true, requested_by: 'u2', requested_at: '2030-03-02T00:00:00Z', decision_reason: null }],
  v_payables: [{ expense_id: 'e1', paid: 0, due: 5000 }, { expense_id: 'e2', paid: 0, due: 3000 }], v_flags: [],
  attachments: [
    { id: 'at1', kind_id: 'k1', storage_path: 'u1/bill.png', file_name: 'bill.png', mime: 'image/png', size_bytes: 20480, uploaded_at: '2030-03-01T10:00:00Z', uploaded_by: 'u1', expense_id: 'e1', expense_payment_id: null, donation_payment_id: null, sponsorship_payment_id: null,
      expenses: { doc_no: 'EXP-1', description: 'Own expense' }, donation_payments: null, sponsorship_payments: null, expense_payments: null },
    { id: 'at2', kind_id: 'k1', storage_path: 'u1/don.pdf', file_name: 'don.pdf', mime: 'application/pdf', size_bytes: 2048000, uploaded_at: '2030-02-01T10:00:00Z', uploaded_by: 'u2', expense_id: null, expense_payment_id: null, donation_payment_id: 'dp1', sponsorship_payment_id: null,
      expenses: null, donation_payments: { doc_no: 'DON-1', amount: 400 }, sponsorship_payments: null, expense_payments: null }],
  v_account_balances: [{ account_id: 'a1', name: 'Account One', type: 'bank', balance: 900, is_active: true, sort_order: 1 }],
  account_transfers: [], v_advance_status: [], v_reconciliation_status: [], journal_entries: [], v_event_budget: [{ group_id: 'g1', group_name: 'Decor', group_sort: 10, category_id: 'c2', category: 'Flowers', is_misc: false, is_active: true, sort_order: 11, planned: 10000, paid: 4000, committed: 1000, pending: 2000, available: 5000 }, { group_id: 'c3', group_name: 'Miscellaneous', group_sort: 99, category_id: 'c3', category: 'Miscellaneous', is_misc: true, is_active: true, sort_order: 99, planned: 500, paid: 0, committed: 0, pending: 0, available: 500 }], v_budget_position: [{ category_id: 'c1', category: 'Category One', approved_budget: 10000, actual: 2000, committed: 3000, available: 5000, utilisation: 0.5 }],
  activities: [{ id: 'ac1', name: 'Activity One', is_active: true, sort_order: 1 }], event_activity_budgets: [],
  v_unhanded_cash_donations: [{ donation_payment_id: 'dp1', doc_no: 'DON-1', received_on: '2030-02-01', amount: 400, donor_id: 'd1', collector_id: 'u1' }], cash_handovers: [], expense_reimbursements: [{ id: 'r1', expense_id: 'e1', amount: 250, paid_to_vendor_on: '2030-03-01', status: 'pending_approval', created_for: 'u2', returned_reason: null, decision_reason: null, expenses: { doc_no: 'EXP-1', description: 'Own expense', bill_amount: 5000 } }],
  committee_history: [{ id: 'ch1', person_name: 'Other Person', designation: 'Treasurer', persona: 'admin_treasurer', is_primary_treasurer: true, started_on: '2030-01-01', ended_on: null, change_note: null }], access_requests: [{ id: 'ar1', email: 'new@example.test', full_name: 'New Person', note: null, status: 'pending', created_at: '2030-01-02T00:00:00Z' }], notification_preferences: [],
  budget_lines: [], v_event_summary: [], v_restricted_funds: [], fund_allocations: [], platform_admins: [], roles: [], user_roles: [{ user_id: 'u2', roles: { name: 'Role Two', role_permissions: [{ permission_code: 'donation.record' }, { permission_code: 'donor.read' }] } }], user_invites: [], notifications: [],
};
export const RPC: Record<string, unknown> = {
  my_pending_work: [{ kind: 'expense', subject_id: 'e1' }, { kind: 'expense', subject_id: 'e2' }],
  dashboard_totals: { fund: { opening: 100, committed: 1000, collected: 600, pending: 400, budget_total: 800, spent: 200, budget_remaining: 600, closing: 500 }, accounts_all_time: [{ account_id: 'a1', name: 'Account One', type: 'bank', balance: 500 }], accounts_year: [], by_category: [{ category_id: 'c1', name: 'Category One', color: null, committed: 500, received: 300 }], budget: [] },
  cash_flow: [{ month: '2030-01-01', received: 300, paid: 100, net: 200, closing: 300 }, { month: '2030-02-01', received: 300, paid: 100, net: 200, closing: 500 }],
  my_action_items: [{ kind: 'expense', subject_id: 'e2', doc_no: 'EXP-2', title: 'Someone else expense', amount: 3000, since: '2030-03-02T00:00:00Z', priority: 1, flag: 'over_budget' }],
  my_persona: { persona: 'admin_treasurer', is_primary_treasurer: true, designation: 'Treasurer' }, global_search: [{ kind: 'donor', id: 'd1', label: 'Donor One', detail: null, amount: null }],
  volunteer_activity: [{ user_id: 'u1', donations: 2, donations_amount: 800, validated: 1, pending: 1, expenses: 1, expenses_amount: 5000 }], verify_donation: null, verify_donations: 1, org_members_directory: [{ user_id: 'u1', full_name: 'Tester', persona: 'admin_treasurer', is_primary_treasurer: false, designation: null, status: 'active' }, { user_id: 'u2', full_name: 'Other Person', persona: 'volunteer', is_primary_treasurer: false, designation: null, status: 'active' }],
  budget_reclassify_preview: [{ expense_id: 'x1', doc_no: 'EXP-1', description: 'Marigolds', bill_amount: 1500, bill_date: '2030-03-01', old_category: 'Category One', has_event: false, suggested_category_id: 'c2', suggested_group: 'Decor', suggested_category: 'Flowers', score: 80, confidence: 'high' }], budget_reclassify_expenses: 1, category_budget_summary: { budget: 10000, paid: 4000, committed: 0, pending: 2000 }, find_duplicate_expenses: [], submit_expense: 'new-expense', set_pledge: 'new-pledge', record_donation: 'new-id', approve_expense: null, income_expenditure: [{ code: '4000', name: 'Donations', type: 'income', amount: 700 }, { code: '5000', name: 'Printing', type: 'expense', amount: 200 }],
  year_on_year: [{ year_id: 'y1', year_label: 'Year A', start_date: '2030-01-01', donations: 700, sponsorships: 0, income: 700, expenses: 200, surplus: 500 }],
};

/** Sign in with a fake session and answer every Supabase call from the fixtures. `perms` is what the person may do. */
export interface MockOptions { readDelayMs?: number; fail?: string[]; expenseKind?: string; finalisedBudget?: boolean }
export async function mock(page: Page, perms: string[], calls: Call[] = [], uploads: string[] = [], opts: MockOptions = {}) {
  await page.addInitScript(([ref, token, u]) => {
    localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify({ access_token: token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: u }));
  }, [REF, jwt, user] as const);
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/storage/v1/**', (route) => {
    const u = route.request().url(); uploads.push(u);
    return json(route, u.includes('/object/sign/') ? { signedURL: '/object/sign/proofs/x?token=t' } : { Key: 'proofs/x' });
  });
  const WRITES = new Set(['record_donation', 'approve_expense', 'reject_expense', 'void_donation', 'set_pledge', 'create_commitment', 'receive_from_sponsor', 'record_sponsor_paid_expense', 'set_expense_payment_mode']);
  await page.route('**/rest/v1/**', async (route) => {
    const url = new URL(route.request().url()); const name = url.pathname.split('/rest/v1/')[1] ?? '';
    if (opts.fail?.includes(name)) return json(route, { message: 'Test: the server is unreachable' }, 500);
    if (opts.readDelayMs && !WRITES.has(name.replace('rpc/', ''))) await new Promise((r) => setTimeout(r, opts.readDelayMs));
    if (name.startsWith('rpc/')) {
      const fn = name.slice(4); let body: Record<string, unknown> = {}; try { body = route.request().postDataJSON() ?? {}; } catch { /* no body */ }
      calls.push({ fn, body });
      if (fn === 'my_permissions') return json(route, perms);
      return json(route, RPC[fn] ?? null);
    }
    const accept = route.request().headers()['accept'] ?? ''; const rows = (FIXTURE[name] as unknown[]) ?? [];
    if (route.request().method() !== 'GET') return json(route, accept.includes('vnd.pgrst.object') ? { id: `new-${name}` } : null, 201);
    if (name === 'events' && opts.finalisedBudget) return json(route, rows.map((r) => ({ ...(r as object), budget_finalised_at: '2030-01-01T00:00:00Z' })));
    if (name === 'v_event_budget') return json(route, rows.map((r) => ({ ...(r as object), finalised: !!opts.finalisedBudget, ...(opts.finalisedBudget ? {} : { paid: null, committed: null, pending: null, available: null }) })));
    if (name === 'expenses' && opts.expenseKind) return json(route, accept.includes('vnd.pgrst.object') ? { ...(rows[0] as object), expense_kind: opts.expenseKind } : rows);
    return json(route, accept.includes('vnd.pgrst.object') ? (rows[0] ?? null) : rows);
  });
}
