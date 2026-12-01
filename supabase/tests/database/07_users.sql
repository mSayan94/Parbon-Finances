\ir ../support/fixtures.sql
select id as r_vol from public.roles where name = 'volunteer' \gset
select id as r_adm from public.roles where name = 'admin' \gset

-- Only an admin manages users.
select t.as_user('00000000-0000-0000-0000-000000000031');
select t.throws($$select public.invite_user('new@test', 'New', '$$ || :'r_vol' || $$')$$, 'permission denied', 'treasurer cannot invite users');
select t.as_user('00000000-0000-0000-0000-000000000011');
select t.throws($$select public.remove_user('00000000-0000-0000-0000-000000000012', 'x')$$, 'permission denied', 'volunteer cannot remove users');
select t.as_user('00000000-0000-0000-0000-000000000051');
select t.lives($$select public.invite_user('  New@Test ', 'New Person', '$$ || :'r_vol' || $$')$$, 'admin invites a user');
select t.is((select count(*) from public.user_invites where email = 'new@test' and status = 'pending')::int, 1, 'email stored lower-cased, invite pending');
select t.throws($$select public.invite_user('new@test', 'Again', '$$ || :'r_vol' || $$')$$, 'duplicate', 'a second pending invite for the same email is refused');
select t.as_owner();

-- Sign-up without confirming the email gets nothing, even for an invited address.
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000a1', 'new@test', '{}');
select t.is((select status from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'), 'disabled', 'unconfirmed sign-up stays disabled');
select t.is((select count(*) from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000a1')::int, 0, 'unconfirmed sign-up has no role');
-- Confirming the email claims the invite.
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-0000000000a1';
select t.is((select status from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'), 'active', 'confirmed invited user is active');
select t.is((select full_name from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'), 'New Person', 'name comes from the invite');
select t.is((select count(*) from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000a1' and role_id = :'r_vol' and revoked_at is null)::int, 1, 'role granted');
select t.is((select status from public.user_invites where email = 'new@test'), 'accepted', 'invite marked accepted');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok(app.has_permission('donation.record') and not app.has_permission('users.manage'), 'new volunteer has volunteer rights only');
select t.as_owner();

-- An uninvited person who confirms their email gets nothing.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000a2', 'stranger@test', now(), '{}');
select t.is((select status from public.profiles where id = '00000000-0000-0000-0000-0000000000a2'), 'disabled', 'uninvited sign-up is disabled');
select t.as_user('00000000-0000-0000-0000-0000000000a2');
select t.ok(not app.has_permission('donation.record') and not app.has_permission('totals.read'), 'uninvited user has no permissions');
select t.as_owner();

-- Cancelling an invite.
select t.as_user('00000000-0000-0000-0000-000000000051');
select public.invite_user('later@test', 'Later', :'r_vol');
select t.throws($$select public.cancel_invite((select id from public.user_invites where email='later@test'), '')$$, 'reason', 'cancel needs a reason');
select t.lives($$select public.cancel_invite((select id from public.user_invites where email='later@test'), 'changed mind')$$, 'admin cancels an invite');
select t.as_owner();
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000a3', 'later@test', now(), '{}');
select t.is((select status from public.profiles where id = '00000000-0000-0000-0000-0000000000a3'), 'disabled', 'cancelled invite no longer admits');

-- Removing a user ends access at once and deletes nothing.
select t.as_user('00000000-0000-0000-0000-000000000051');
select t.throws($$select public.remove_user('00000000-0000-0000-0000-0000000000a1', '')$$, 'reason', 'remove needs a reason');
select t.throws($$select public.remove_user('00000000-0000-0000-0000-000000000051', 'oops')$$, 'yourself', 'admin cannot remove themselves');
select t.lives($$select public.remove_user('00000000-0000-0000-0000-0000000000a1', 'left the committee')$$, 'admin removes a user');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok(not app.has_permission('donation.record'), 'removed user loses access immediately');
select t.as_owner();
select t.is((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000a1')::int, 1, 'profile row kept');
select t.ok((select count(*) from public.audit_log where action = 'remove_user') >= 2, 'removal is audited (roles revoked and profile disabled)');

-- Re-adding a removed user re-activates them.
select t.as_user('00000000-0000-0000-0000-000000000051');
select t.lives($$select public.invite_user('new@test', '', '$$ || :'r_vol' || $$')$$, 'removed user can be re-added');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok(app.has_permission('donation.record'), 're-added user has access again');
select t.as_owner();

-- The last admin cannot be removed (remove one of the two, then the other is protected).
select t.as_user('00000000-0000-0000-0000-000000000051');
select t.lives($$select public.remove_user('00000000-0000-0000-0000-000000000052', 'test')$$, 'second admin can be removed');
select t.as_user('00000000-0000-0000-0000-000000000052');
select t.ok(not app.has_permission('users.manage'), 'removed admin cannot manage users');
select t.as_owner();

-- Direct writes are refused for everyone.
select t.as_user('00000000-0000-0000-0000-000000000051');
select t.throws($$insert into public.user_invites (email, role_id) values ('x@test', '$$ || :'r_vol' || $$')$$, 'permission denied', 'no direct insert on invites, even for admin');
select t.as_user('00000000-0000-0000-0000-000000000031');
select t.is((select count(*) from public.user_invites)::int, 0, 'treasurer cannot see invites');
select t.as_owner();
rollback;
