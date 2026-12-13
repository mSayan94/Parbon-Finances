-- Seed data: the starting point, all of it editable in the app afterwards.
-- Literals (names, labels, the currency symbol) are allowed here and nowhere else.

insert into public.accounts (name, type, sort_order) values
  ('Bank', 'bank', 10), ('Cash box', 'cash', 20), ('Donor-paid pass-through', 'pass_through', 90);

insert into public.payment_modes (name, default_account_id, requires_proof, requires_txn_ref, sort_order) values
  ('Cash',          (select id from public.accounts where name = 'Cash box'), false, false, 10),
  ('UPI',           (select id from public.accounts where name = 'Bank'),     true,  true,  20),
  ('Bank Transfer', (select id from public.accounts where name = 'Bank'),     true,  true,  30),
  ('Cheque',        (select id from public.accounts where name = 'Bank'),     true,  false, 40);

insert into public.payment_stages (name, sort_order) values
  ('Advance', 10), ('Partial Payment', 20), ('Final Payment', 30), ('Full Payment', 40);
insert into public.funded_by_types (name, is_donor_funded, sort_order) values
  ('Bank Account', false, 10), ('Direct Donor Payment', true, 20);
insert into public.donor_categories (name, sort_order) values
  ('Internal Volunteer', 10), ('External Devotee', 20), ('Sponsorship', 30);
insert into public.proof_kinds (name, sort_order) values
  ('Receipt', 10), ('Bill', 20), ('Screenshot', 30), ('Acknowledgement', 40);
insert into public.document_kinds (kind, prefix, padding, reset_per_year) values
  ('donation', 'DON', 4, true), ('expense', 'EXP', 4, true);

insert into public.roles (name, description, is_system_admin) values
  ('volunteer', 'Records donations and submits expenses; sees totals and their own entries', false),
  ('committee', 'Volunteer, plus read access to all money', false),
  ('treasurer', 'Approves (never their own), pays and posts; voids with a reason; reads the audit log', false),
  ('auditor',   'Read-only on everything, including the audit log', false),
  ('admin',     'Manages users, roles, lists and settings; approves expenses (never their own); otherwise read-only on money', true);

-- role -> permissions
insert into public.role_permissions (role_id, permission_code)
select r.id, p.code from (values
  ('volunteer', 'donor.read'), ('volunteer', 'donor.write'), ('volunteer', 'vendor.write'),
  ('volunteer', 'donation.record'), ('volunteer', 'expense.submit'), ('volunteer', 'proof.upload'), ('volunteer', 'totals.read'),

  ('committee', 'donor.read'), ('committee', 'donor.write'), ('committee', 'vendor.write'),
  ('committee', 'donation.record'), ('committee', 'expense.submit'), ('committee', 'proof.upload'), ('committee', 'totals.read'),
  ('committee', 'budget.approve'), ('committee', 'money.read_all'),

  ('treasurer', 'donor.read'), ('treasurer', 'donor.write'), ('treasurer', 'vendor.write'),
  ('treasurer', 'donation.record'), ('treasurer', 'expense.submit'), ('treasurer', 'proof.upload'), ('treasurer', 'totals.read'),
  ('treasurer', 'expense.approve'), ('treasurer', 'budget.approve'), ('treasurer', 'money.read_all'),
  ('treasurer', 'expense.pay'), ('treasurer', 'donation.void'), ('treasurer', 'expense.void'), ('treasurer', 'budget.manage'),
  ('treasurer', 'audit.read'), ('treasurer', 'integrity.read'), ('treasurer', 'year.close'),

  ('auditor', 'donor.read'), ('auditor', 'money.read_all'), ('auditor', 'totals.read'), ('auditor', 'audit.read'), ('auditor', 'integrity.read'),

  ('admin', 'donor.read'), ('admin', 'money.read_all'), ('admin', 'totals.read'), ('admin', 'audit.read'), ('admin', 'integrity.read'),
  ('admin', 'users.manage'), ('admin', 'settings.manage'), ('admin', 'lookups.manage'), ('admin', 'year.manage'), ('admin', 'year.reopen'),

  -- Nidhi (Releases 1-3)
  ('volunteer', 'sponsorship.record'),
  ('committee', 'sponsorship.record'), ('committee', 'report.read'),
  ('treasurer', 'sponsorship.record'), ('treasurer', 'sponsorship.void'), ('treasurer', 'event.manage'),
  ('treasurer', 'fund.manage'), ('treasurer', 'journal.post'), ('treasurer', 'account.transfer'), ('treasurer', 'advance.manage'),
  ('treasurer', 'reconcile.manage'), ('treasurer', 'report.read'),
  ('auditor', 'report.read'),
  ('admin', 'expense.approve'), ('admin', 'expense.approve_high'), ('admin', 'org.manage'), ('admin', 'event.manage'), ('admin', 'policy.manage'), ('admin', 'report.read'), ('admin', 'report.publish'),

  -- Nidhi v2.0: Admin/Treasurer powers
  ('treasurer', 'donation.verify'), ('treasurer', 'expense.verify_d2v'), ('treasurer', 'expense.disburse'), ('treasurer', 'event.close'),
  ('treasurer', 'category.manage'), ('treasurer', 'report.download'), ('treasurer', 'obo.submit'), ('treasurer', 'donor.info_read'),
  ('treasurer', 'volunteer.activity_read'), ('treasurer', 'finance.detail_read'),
  ('admin', 'donation.verify'), ('admin', 'expense.verify_d2v'), ('admin', 'expense.disburse'), ('admin', 'event.close'),
  ('admin', 'category.manage'), ('admin', 'report.download'), ('admin', 'obo.submit'), ('admin', 'donor.info_read'),
  ('admin', 'volunteer.activity_read'), ('admin', 'finance.detail_read'),
  ('auditor', 'donor.info_read'), ('auditor', 'report.download'), ('auditor', 'finance.detail_read'), ('auditor', 'volunteer.activity_read')
) as v(role_name, code)
join public.roles r on r.name = v.role_name
join public.permissions p on p.code = v.code;

-- Nidhi v2.0 role catalogue (final). A person holds one persona and any number of these roles; roles are bundles of permissions.
-- A viewing role never carries an editing, approval or deletion permission. Approval and verification stay with Administrator / Treasurer.
insert into public.roles (name, description, is_system_admin) values
  ('Administrator',                    'Full access to configuration, users, financial records, approvals, budgets, reports and events', true),
  ('Donation Manager',                 'Create and manage donation commitments and collection entries', false),
  ('Sponsorship Manager',              'Create and manage sponsorship commitments, fulfilments and direct vendor sponsorship records', false),
  ('Expense Manager',                  'Submit and manage expense and reimbursement requests', false),
  ('Direct Vendor Payment Submitter',  'Record vendor payments made directly, with supporting evidence', false),
  ('OBO Submitter',                    'Create transactions on behalf of another person (Created By / Created For)', false),
  ('Financial Overview Viewer',        'View the overall financial position, event-wise collections and expenditure', false),
  ('Transaction Viewer',               'View donation, sponsorship and expense transaction details', false),
  ('Donor Information Viewer',         'View donor names, contact information and contribution details', false),
  ('Supporting Documents Viewer',      'View uploaded bills, receipts and payment proofs', false),
  ('Volunteer Activity Viewer',        'View volunteer-wise activities and submissions', false);
-- The Auditor bundle is the existing read-only role above, renamed and completed here (the database tests use it by this name).
update public.roles set name = 'Auditor', description = 'Read-only bundle: detailed records, reports, supporting documents and audit history' where name = 'auditor';
insert into public.role_permissions (role_id, permission_code)
select r.id, p.code from public.roles r cross join public.permissions p where r.name = 'Administrator';
insert into public.role_permissions (role_id, permission_code)
select r.id, v.code from (values
  ('Donation Manager', 'donation.record'), ('Donation Manager', 'donor.read'), ('Donation Manager', 'donor.write'), ('Donation Manager', 'proof.upload'),
  ('Sponsorship Manager', 'sponsorship.record'), ('Sponsorship Manager', 'proof.upload'),
  ('Expense Manager', 'expense.submit'), ('Expense Manager', 'vendor.write'), ('Expense Manager', 'proof.upload'),
  ('Direct Vendor Payment Submitter', 'expense.d2v_submit'), ('Direct Vendor Payment Submitter', 'proof.upload'),
  ('OBO Submitter', 'obo.submit'),
  ('Financial Overview Viewer', 'totals.read'), ('Financial Overview Viewer', 'report.read'),
  ('Transaction Viewer', 'money.read_all'),
  ('Donor Information Viewer', 'donor.read'), ('Donor Information Viewer', 'donor.info_read'),
  ('Supporting Documents Viewer', 'document.read'),
  ('Volunteer Activity Viewer', 'volunteer.activity_read')
) as v(role_name, code)
join public.roles r on r.name = v.role_name;

-- The five older bundles used by the database tests also get the two new permissions, so their behaviour is unchanged.
insert into public.role_permissions (role_id, permission_code)
select r.id, v.code from (values
  ('volunteer', 'expense.d2v_submit'), ('committee', 'expense.d2v_submit'), ('treasurer', 'expense.d2v_submit'), ('admin', 'expense.d2v_submit'),
  ('treasurer', 'document.read'), ('admin', 'document.read'), ('Auditor', 'document.read')
) as v(role_name, code)
join public.roles r on r.name = v.role_name;

insert into public.settings (key, value, description, is_public) values
  ('org.name',        '"Parbon Sanskritik Samity"', 'Organisation name', true),
  ('org.short_name',  '"Parbon"',                   'Short name', true),
  ('org.tagline',     '"Durga Puja Fund Tracker"',  'Tagline', true),
  ('org.logo_url',    '"./icons/parbon-logo.svg"',     'Logo path', true),
  ('event.label',     '"Durga Puja"',               'Event label', true),
  ('period.label',    '"Puja Year"',                'What a period is called', true),
  ('currency.code',   '"INR"',                      'Currency code', true),
  ('currency.symbol', '"₹"',                        'Currency symbol', true),
  ('locale',          '"en-IN"',                    'Number and date locale', true),
  ('timezone',        '"Asia/Kolkata"',             'Time zone for "today" and display', true),
  ('number.grouping', '"en-IN"',                    'Digit grouping', true),
  ('approval.threshold',      '2000',  'Expenses above this amount need approval', false),
  ('approval.required_count', '1',     'Approvers needed above the threshold', false),
  ('budget.misc_name', '"Miscellaneous"', 'Name of the standalone line every event budget has for what no group covers', false),
  ('d2v.volunteer_needs_verification', '0', 'A volunteer''s payment from committee funds waits for verification (1) or is posted at once (0)', false),
  ('amount.min',      '1',        'Smallest amount accepted', false),
  ('amount.max',      '10000000', 'Largest amount accepted', false),
  ('date.window_enforced',        'true', 'Business dates must fall inside the year', false),
  ('date.future_allowance_days',  '0',    'How many days ahead a date may be', false),
  ('expense.allow_unbudgeted',    'false','Allow an expense in a category with no budget line (it is flagged)', false),
  ('budget.requires_approval',    'false','Budget lines need a second person to approve', false),
  ('proof.required.donation',    'true', 'A receipt or screenshot is required before a donation is verified', false),
  ('proof.required.sponsorship',  'true', 'A receipt or screenshot is required before a sponsorship payment is verified', false),
  ('proof.required.expense',      'true', 'A bill is required before an expense is approved and again before it is paid', false),
  ('alert.budget_pct', '85', 'Warn when a budget category or the whole budget reaches this percentage', false),
  ('quicklog.step', '500', 'Amount added or taken off by the - and + buttons in Quick Log', false),
  ('quicklog.chips', '[500,2000,5000,15000]', 'Quick amounts offered in Quick Log', false),
  ('reminder.enabled',        'true', 'Remind people who have approvals or verifications waiting', false),
  ('reminder.interval_hours', '24',   'Hours between reminders to the same person', false),
  ('notifications.critical', '["approval_reminder","returned"]', 'Notification types a person cannot switch off', false),
  ('proof.max_bytes',  '1048576', 'Largest proof file, bytes', false),
  ('proof.allowed_mime', '["image/webp","image/jpeg","image/png","application/pdf"]', 'Accepted proof file types', false),
  ('labels.status', '{"pending_verification":"Pending verification","verified":"Verified","rejected":"Rejected","void":"Void","submitted":"Submitted","approved":"Approved","paid":"Paid","cancelled":"Cancelled","draft":"Draft"}', 'Display labels for statuses', true);

insert into public.puja_years (label, start_date, end_date) values ('2026', '2025-11-01', '2026-12-31');
