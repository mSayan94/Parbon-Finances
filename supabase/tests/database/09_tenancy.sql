-- Multi-tenancy: a second organisation must never see, change or point at the first one's data.
\ir ../support/fixtures.sql
\set uA   '00000000-0000-0000-0000-000000000031'
\set uB   '00000000-0000-0000-0000-0000000000b1'
\set uBoth '00000000-0000-0000-0000-0000000000b2'

select set_config('request.jwt.claims', '', true);
select id as orga from public.organisations limit 1 \gset
insert into public.organisations (name, slug) values ('Second Org', 'second-org') returning id as orgb \gset

-- Organisation B, built the way a tool would: pinned with app.org_id, no signed-in user.
select set_config('app.org_id', :'orgb', true);
insert into auth.users (id, email) values (:'uB', 'b@test'), (:'uBoth', 'both@test');
update public.profiles set status = 'active';
insert into public.roles (name, is_system_admin) values ('treasurer', false), ('admin', true);
insert into public.role_permissions (role_id, permission_code)
select r.id, p.code from public.roles r cross join public.permissions p where r.organisation_id = :'orgb';
insert into public.user_roles (user_id, role_id) select :'uB', id from public.roles where organisation_id = :'orgb' and name = 'treasurer';
insert into public.user_roles (user_id, role_id) select :'uBoth', id from public.roles where organisation_id = :'orgb' and name = 'treasurer';
insert into public.accounts (name, type) values ('B bank', 'bank');
insert into public.donor_categories (name) values ('B cat');
insert into public.payment_modes (name, default_account_id) select 'B cash', id from public.accounts where organisation_id = :'orgb';
insert into public.puja_years (label, start_date, end_date) values ('B-2030', date '2030-01-01', date '2030-12-31');
insert into public.donors (full_name, donor_category_id) select 'B donor', id from public.donor_categories where organisation_id = :'orgb';
insert into public.pledges (year_id, donor_id, donor_category_id, committed_amount)
select y.id, d.id, d.donor_category_id, 500 from public.puja_years y, public.donors d where y.organisation_id = :'orgb' and d.organisation_id = :'orgb';
insert into public.donation_payments (doc_no, year_id, pledge_id, amount, mode_id, received_on)
select 'B-1', p.year_id, p.id, 100, (select id from public.payment_modes where organisation_id = :'orgb'), date '2030-02-01'
from public.pledges p where p.organisation_id = :'orgb' returning id as bpay \gset
update public.donation_payments set status = 'verified' where id = :'bpay';
insert into public.user_roles (user_id, role_id) select :'uBoth', id from public.roles where organisation_id = :'orga' and name = 'volunteer';
select set_config('app.org_id', '', true);

-- Every existing row stayed in organisation A.
select t.is((select count(*)::int from public.donors where organisation_id = :'orga'), 3, 'organisation A kept its donors');
select t.is((select count(*)::int from public.donors where organisation_id = :'orgb'), 1, 'organisation B has its own donor');
select t.is((select count(*)::int from public.organisation_memberships where organisation_id = :'orga' and user_id = :'uA'), 1, 'holding a role created the membership');
select t.ok(not exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id where r.organisation_id <> ur.organisation_id), 'a role grant always carries the role''s organisation');

-- Resolving the active organisation.
select set_config('request.headers', '', true);
select t.as_user(:'uA');
select t.is(app.active_org(), :'orga'::uuid, 'a one-organisation user needs no header');
select set_config('request.headers', json_build_object('x-organisation-id', :'orgb')::text, true);
select t.is(app.active_org(), null::uuid, 'a header naming an organisation you do not belong to is refused');
select set_config('request.headers', 'not json', true);
select t.is(app.active_org(), null::uuid, 'a malformed header is refused');
select t.as_owner();

select t.as_user(:'uBoth');
select set_config('request.headers', '', true);
select t.is(app.active_org(), null::uuid, 'a user in two organisations must choose one');
select set_config('request.headers', json_build_object('x-organisation-id', :'orgb')::text, true);
select t.is(app.active_org(), :'orgb'::uuid, 'the header picks a member organisation');
select t.is((select count(*)::int from public.donors), 1, 'and only that organisation''s donors are visible');
select t.as_owner();

-- Permissions are per organisation: the treasurer of A has nothing in B.
select t.as_user(:'uA');
select set_config('request.headers', '', true);
select t.ok(app.has_permission('expense.pay'), 'treasurer of A can pay in A');
select t.is((select count(*)::int from public.donors where organisation_id = :'orgb'), 0, 'A cannot read B''s donors');
select t.is((select count(*)::int from public.donation_payments where organisation_id = :'orgb'), 0, 'A cannot read B''s payments');
select t.throws(format($$select public.void_donation(%L, 'x')$$, :'bpay'), 'organisation', 'A cannot void B''s payment even by id');
update public.donors set full_name = 'hacked' where organisation_id = :'orgb';
select t.as_owner();
select t.is((select full_name from public.donors where organisation_id = :'orgb'), 'B donor', 'A cannot update B''s donors (the row is invisible to A)');
select t.as_user(:'uA');
select t.as_owner();

select t.as_user(:'uA');
select t.throws(format($$select public.dashboard_totals((select id from public.puja_years where organisation_id = %L))$$, :'orgb'), 'unknown year', 'dashboard totals refuse another organisation''s year');
select t.is(jsonb_array_length(public.dashboard_totals(:'y') -> 'accounts_all_time'), 3, 'dashboard accounts list only this organisation''s accounts');
select t.as_owner();

-- Writing across organisations is blocked at the database.
select t.as_user(:'uA');
select t.throws(format($$select public.set_pledge(%L, (select id from public.donors where organisation_id = %L), 100, null)$$, :'y', :'orgb'), 'donor', 'a pledge cannot point at another organisation''s donor');
select t.as_owner();
select set_config('app.org_id', :'orga', true);
select t.throws(format($$insert into public.pledges (year_id, donor_id, donor_category_id) select (select id from public.puja_years where organisation_id = %L), d.id, d.donor_category_id from public.donors d where d.organisation_id = %L$$, :'orga', :'orgb'), 'does not belong', 'a pledge in A cannot point at B''s donor (database foreign-organisation check)');
select set_config('app.org_id', '', true);

-- B's user sees nothing of A.
select t.as_user(:'uB');
select set_config('request.headers', '', true);
select t.is(app.active_org(), :'orgb'::uuid, 'B''s user resolves to B');
select t.is((select count(*)::int from public.donation_payments), 1, 'B sees only its own payments');
select t.is((select count(*)::int from public.profiles), 2, 'B sees only its own members'' profiles');
select t.is((select count(*)::int from public.audit_log where organisation_id = :'orga'), 0, 'B cannot read A''s audit trail');
select t.as_owner();

-- Public pages: nothing is public until an organisation switches it on.
select t.as_anon();
select t.is((select count(*)::int from public.organisations), 0, 'anonymous visitors see no organisations by default');
select t.as_owner();
update public.organisations set is_public = true where id = :'orgb';
select t.as_anon();
select t.is((select count(*)::int from public.organisations), 1, 'a public organisation page is visible');
select t.as_owner();

-- Document numbers are per organisation.
select set_config('request.jwt.claims', '', true);
select set_config('app.org_id', :'orgb', true);
select t.is(app.next_doc_no('donation', (select id from public.puja_years where organisation_id = :'orgb')), 'DON-B-2030-0001', 'organisation B starts its own numbering');
select set_config('app.org_id', '', true);

rollback;
