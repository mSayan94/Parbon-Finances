\ir ../support/fixtures.sql

select t.as_user('00000000-0000-0000-0000-000000000011');
select t.ok(app.has_permission('donation.record'), 'volunteer may record donations');
select t.ok(not app.has_permission('donation.verify'), 'volunteer may not verify');
select t.ok(not app.has_permission('expense.pay'), 'volunteer may not pay');
select t.ok(public.my_permissions() @> array['totals.read'], 'volunteer sees totals');
select t.as_owner();

select t.as_user('00000000-0000-0000-0000-000000000021');
select t.ok(app.has_permission('donation.verify') and app.has_permission('expense.approve'), 'committee verifies and approves');
select t.ok(not app.has_permission('expense.pay') and not app.has_permission('donation.void'), 'committee cannot pay or void');
select t.as_owner();

select t.as_user('00000000-0000-0000-0000-000000000031');
select t.ok(app.has_permission('expense.pay') and app.has_permission('donation.void') and app.has_permission('audit.read'), 'treasurer pays, voids and reads the audit log');
select t.ok(not app.has_permission('users.manage'), 'treasurer cannot manage users');
select t.as_owner();

select t.as_user('00000000-0000-0000-0000-000000000041');
select t.ok(app.has_permission('money.read_all') and app.has_permission('audit.read'), 'auditor reads everything');
select t.ok(not app.has_permission('donation.record') and not app.has_permission('expense.pay') and not app.has_permission('donation.verify'), 'auditor cannot write');
select t.as_owner();

select t.as_user('00000000-0000-0000-0000-000000000051');
select t.ok(app.has_permission('users.manage') and app.has_permission('settings.manage'), 'admin manages users and settings');
select t.ok(not app.has_permission('donation.record') and not app.has_permission('expense.pay') and not app.has_permission('donation.verify'), 'admin is read-only on money');
select t.as_owner();

-- Revocation is instant, and not tied to any token.
select t.as_user('00000000-0000-0000-0000-000000000051');
select public.revoke_role('00000000-0000-0000-0000-000000000011', (select id from public.roles where name = 'volunteer'), 'left the committee');
select t.as_owner();
select t.as_user('00000000-0000-0000-0000-000000000011');
select t.ok(not app.has_permission('donation.record'), 'a revoked role stops working at once');
select t.as_owner();
select t.ok((select revoked_at is not null from public.user_roles where user_id = '00000000-0000-0000-0000-000000000011'), 'the grant is kept as history, with revoked_at');

-- A disabled user has no permissions.
select t.as_user('00000000-0000-0000-0000-000000000051');
select public.set_user_status('00000000-0000-0000-0000-000000000012', 'disabled', 'test');
select t.as_owner();
select t.as_user('00000000-0000-0000-0000-000000000012');
select t.ok(not app.has_permission('donation.record'), 'a disabled user has no permissions');
select t.as_owner();

-- Roles are granted by users.manage only.
select t.as_user('00000000-0000-0000-0000-000000000031');
select t.throws(format($$select public.grant_role('00000000-0000-0000-0000-000000000099', %L)$$, (select id from public.roles where name = 'volunteer')), 'permission denied', 'treasurer cannot grant roles');
select t.as_owner();

-- At least one admin always exists.
select t.as_user('00000000-0000-0000-0000-000000000051');
select t.throws(format($$select public.revoke_role('00000000-0000-0000-0000-000000000051', %L, 'x')$$, (select id from public.roles where name = 'admin')), 'your own admin role', 'an admin cannot remove their own admin role');
select public.revoke_role('00000000-0000-0000-0000-000000000052', (select id from public.roles where name = 'admin'), 'second admin leaves');
select t.as_owner();
select t.throws($$update public.user_roles set revoked_at = now() where user_id = '00000000-0000-0000-0000-000000000051' and revoked_at is null$$, 'last admin', 'the last admin cannot be revoked, even directly');
select t.throws($$update public.profiles set status = 'disabled' where id = '00000000-0000-0000-0000-000000000051'$$, 'last admin', 'the last admin cannot be disabled');
select t.as_user('00000000-0000-0000-0000-000000000051');
select t.throws(format($$delete from public.role_permissions where role_id = %L and permission_code = 'users.manage'$$, (select id from public.roles where name = 'admin')), 'users.manage', 'the admin role keeps users.manage');
select t.as_owner();

-- Own profile: name and phone only.
select t.as_user('00000000-0000-0000-0000-000000000021');
select t.lives($$update public.profiles set full_name = 'Renamed', phone = '999' where id = '00000000-0000-0000-0000-000000000021'$$, 'a user can edit their own name and phone');
select t.throws($$update public.profiles set status = 'disabled' where id = '00000000-0000-0000-0000-000000000021'$$, 'permission denied', 'a user cannot change their own status');
select t.is((select count(*)::int from public.profiles), 8, 'committee (money.read_all) sees every profile of the organisation, not people outside it');
select t.as_owner();
select t.as_user('00000000-0000-0000-0000-000000000011');
select t.is((select count(*)::int from public.profiles), 1, 'a volunteer sees only their own profile');
select t.as_owner();
rollback;
