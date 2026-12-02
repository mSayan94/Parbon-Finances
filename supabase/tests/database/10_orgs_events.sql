-- Release 1: organisation onboarding and events.
\ir ../support/fixtures.sql
\set adm '00000000-0000-0000-0000-000000000051'
\set tre '00000000-0000-0000-0000-000000000031'
\set pa  '00000000-0000-0000-0000-0000000000c1'
select set_config('request.jwt.claims', '', true);
select id as orga from public.organisations limit 1 \gset
insert into auth.users (id, email) values (:'pa', 'platform@test');
update public.profiles set status = 'active' where id = :'pa';
insert into public.platform_admins (user_id) values (:'pa');

-- Only a platform admin can onboard an organisation.
select t.as_user(:'adm');
select t.throws($$select public.create_organisation('Nope', 'nope', 'x@test')$$, 'platform admin only', 'an organisation admin cannot create organisations');
select t.as_owner();
select set_config('request.jwt.claims', '', true);

select t.as_user(:'pa');
select public.create_organisation('Third Org', 'third-org', 'First.Admin@Test') as orgc \gset
select t.as_owner();
select set_config('request.jwt.claims', '', true);
select t.is((select count(*)::int from public.roles where organisation_id = :'orgc'), (select count(*)::int from public.roles where organisation_id = :'orga'), 'roles were copied');
select t.is((select count(*)::int from public.role_permissions rp join public.roles r on r.id = rp.role_id where r.organisation_id = :'orgc'),
            (select count(*)::int from public.role_permissions rp join public.roles r on r.id = rp.role_id where r.organisation_id = :'orga'), 'role permissions were copied');
select t.is((select count(*)::int from public.payment_modes where organisation_id = :'orgc' and default_account_id is not null),
            (select count(*)::int from public.payment_modes where organisation_id = :'orga' and default_account_id is not null), 'payment modes point at the new organisation''s accounts');
select t.is((select count(*)::int from public.payment_modes pm join public.accounts a on a.id = pm.default_account_id where pm.organisation_id = :'orgc' and a.organisation_id <> :'orgc'), 0, 'no copied mode points at the template''s account');
select t.is((select count(*)::int from public.donors where organisation_id = :'orgc'), 0, 'no donor data is copied');
select t.is((select value #>> '{}' from public.settings where organisation_id = :'orgc' and key = 'org.name'), 'Third Org', 'the new organisation has its own name');
select t.is((select count(*)::int from public.user_invites where organisation_id = :'orgc' and email = 'first.admin@test' and status = 'pending'), 1, 'the first admin was invited');
select t.is((select count(*)::int from public.organisation_memberships where organisation_id = :'orgc'), 0, 'the platform admin has no membership in the new organisation');

-- The invited admin signs up, is activated and becomes a member with the admin role.
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000000c2', 'first.admin@test', now());
select t.is((select count(*)::int from public.organisation_memberships where organisation_id = :'orgc' and user_id = '00000000-0000-0000-0000-0000000000c2'), 1, 'accepting the invite creates the membership');

-- Events.
select t.as_user(:'tre');
insert into public.event_types (name) values ('Main festival');
insert into public.events (year_id, event_type_id, name, starts_on, ends_on) select :'y', id, 'Opening ceremony', date '2026-10-01', date '2026-10-02' from public.event_types;
select t.is((select count(*)::int from public.events), 1, 'a treasurer creates an event');
select t.throws($$insert into public.events (year_id, name, starts_on, ends_on) values ((select id from public.puja_years limit 1), 'Bad dates', date '2026-10-05', date '2026-10-01')$$, 'check', 'an event cannot end before it starts');
select t.as_owner();
select t.as_user('00000000-0000-0000-0000-000000000011');
select t.is((select count(*)::int from public.events), 1, 'a volunteer can see events');
select t.throws($$insert into public.events (year_id, name) values ((select id from public.puja_years limit 1), 'Sneaky')$$, 'row-level security', 'a volunteer cannot create events');
select t.as_owner();
select t.throws($$delete from public.events$$, 'append-only', 'events are never deleted');

-- Events of one organisation are invisible to another.
select t.as_user('00000000-0000-0000-0000-0000000000c2');
select t.is((select count(*)::int from public.events), 0, 'the other organisation sees none of these events');
select t.as_owner();
rollback;
