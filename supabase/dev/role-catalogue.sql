-- DEV: bring an existing organisation up to the final role catalogue (12 roles). Safe to run again.
-- Run AFTER migration 041 (it adds the two permissions the catalogue needs).
--   psql "$DATABASE_URL" -v org="'<organisation uuid>'" -f supabase/dev/role-catalogue.sql
-- It adds missing roles and permission links only. It never removes a role, a permission or anyone's assignment:
-- the older Admin / Treasurer, Volunteer and Member / Auditor roles stay until the committee moves people across.
select set_config('app.org_id', :org, false);

-- Report card (2026-12-08): the read-only bundle is called Auditor (renamed first, so nobody is left on a duplicate),
-- and OBO submission is off for the MVP. OBO Submitter is switched off, not deleted; the Treasurer still reimburses
-- a volunteer through the Administrator role.
update public.roles set name = 'Auditor' where organisation_id = :org::uuid and name = 'Reader'
  and not exists (select 1 from public.roles x where x.organisation_id = :org::uuid and x.name = 'Auditor');
update public.roles set is_active = false where organisation_id = :org::uuid and name = 'OBO Submitter';

-- The existing system administrator role (called "Admin / Treasurer" in dev) gains the two new permissions.
insert into public.role_permissions (role_id, permission_code)
select r.id, p.code from public.roles r join public.permissions p on p.code in ('expense.d2v_submit', 'document.read')
where r.is_system_admin and r.is_active and r.organisation_id = :org::uuid
on conflict do nothing;

insert into public.roles (name, description, is_system_admin, organisation_id)
select v.name, v.descr, false, :org::uuid from (values
  ('Donation Manager',                'Create and manage donation commitments and collection entries'),
  ('Sponsorship Manager',             'Create and manage sponsorship commitments, fulfilments and direct vendor sponsorship records'),
  ('Expense Manager',                 'Submit and manage expense and reimbursement requests'),
  ('Direct Vendor Payment Submitter', 'Record vendor payments made directly, with supporting evidence'),
  ('OBO Submitter',                   'Create transactions on behalf of another person (Created By / Created For)'),
  ('Financial Overview Viewer',       'View the overall financial position, event-wise collections and expenditure'),
  ('Transaction Viewer',              'View donation, sponsorship and expense transaction details'),
  ('Donor Information Viewer',        'View donor names, contact information and contribution details'),
  ('Supporting Documents Viewer',     'View uploaded bills, receipts and payment proofs'),
  ('Volunteer Activity Viewer',       'View volunteer-wise activities and submissions'),
  ('Auditor',                          'Read-only bundle: detailed records, reports, supporting documents and audit history')
) as v(name, descr)
where not exists (select 1 from public.roles r where r.organisation_id = :org::uuid and lower(r.name) = lower(v.name));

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
  ('Volunteer Activity Viewer', 'volunteer.activity_read'),
  ('Auditor', 'totals.read'), ('Auditor', 'report.read'), ('Auditor', 'report.download'), ('Auditor', 'money.read_all'), ('Auditor', 'donor.read'),
  ('Auditor', 'donor.info_read'), ('Auditor', 'finance.detail_read'), ('Auditor', 'volunteer.activity_read'), ('Auditor', 'document.read'),
  ('Auditor', 'audit.read'), ('Auditor', 'integrity.read')
) as v(role_name, code)
join public.roles r on r.organisation_id = :org::uuid and r.name = v.role_name
on conflict do nothing;

select r.name, r.is_active, count(rp.permission_code) as permissions
from public.roles r left join public.role_permissions rp on rp.role_id = r.id
where r.organisation_id = :org::uuid group by r.name, r.is_active order by r.is_active desc, r.name;

-- Entry roles no longer carry totals.read: fund totals are seen only by Financial Overview Viewer, Auditor and Administrator.
delete from public.role_permissions rp using public.roles r
where rp.role_id = r.id and r.organisation_id = :org::uuid and rp.permission_code = 'totals.read'
  and r.name in ('Donation Manager', 'Sponsorship Manager', 'Expense Manager', 'Direct Vendor Payment Submitter');
