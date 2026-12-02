-- DEV ONLY. One test user per role, for trying each role's screens by signing in as them.
-- Never run this against production: it creates real sign-in accounts.
-- The password is not in the repository. Pass it on the command line:
--   psql "$DATABASE_URL" -v pw="'choose-a-password'" -f supabase/dev/test-users.sql
-- Safe to run again: existing test users are left as they are.
-- Users: test.<role>@example.test with the role's name (admin, treasurer, committee, auditor, volunteer, ...), read from the roles table.

select set_config('nidhi.test_pw', :pw, false);   -- psql variables are not expanded inside a DO block

do $$
declare r record; v_email text; v_uid uuid;
begin
  for r in select ro.id, ro.name, ro.organisation_id from public.roles ro where ro.is_active order by ro.name loop
    v_email := 'test.' || lower(regexp_replace(r.name, '[^a-zA-Z0-9]+', '-', 'g')) || '@example.test';
    if exists (select 1 from auth.users where email = v_email) then continue; end if;
    -- an invite is how a role is granted; the sign-up trigger claims it once the email is confirmed
    insert into public.user_invites (email, full_name, role_id) values (v_email, 'Test ' || initcap(r.name), r.id)
      on conflict do nothing;
    v_uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                            created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
    values ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', v_email, crypt(current_setting('nidhi.test_pw'), gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', 'Test ' || initcap(r.name)), now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_uid, 'email', v_uid::text, jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true), now(), now(), now());
  end loop;
end $$;

select p.email, p.full_name, p.status, r.name as role
  from public.profiles p
  left join public.user_roles ur on ur.user_id = p.id and ur.revoked_at is null
  left join public.roles r on r.id = ur.role_id
 where p.email like 'test.%@example.test' order by r.name;
