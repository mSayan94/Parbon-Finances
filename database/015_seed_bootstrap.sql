-- =============================================================================
-- Parbon v1 / 015_seed_bootstrap.sql
-- Seeds only fixed system values and provides the ONE-TIME first-Treasurer bootstrap.
-- bootstrap_first_treasurer is NOT granted to the application role: run it yourself
-- as the database owner, e.g.
--     select parbon.bootstrap_first_treasurer('<auth user id>', 'Full Name', 'name@example.org');
-- (auth_subject = the identity provider's user id, i.e. the JWT "sub".)
-- =============================================================================
begin;

-- Editable settings with their system defaults.
insert into parbon.app_settings (setting_key, setting_value) values
  ('reminder_hour_utc', '3')   -- daily unresolved-item reminder hour (UTC)
-- The Rs 2,000 approval threshold is a FIXED rule (parbon.approval_threshold_paise()), not a setting.
on conflict (setting_key) do nothing;

create function parbon.bootstrap_first_treasurer(p_auth_subject text, p_display_name text, p_email text default null) returns uuid
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_contact uuid; v_user uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('parbon.bootstrap', 0));
  if exists (select 1 from parbon.app_users) then
    raise exception 'Parbon has already been bootstrapped' using errcode = 'unique_violation';
  end if;
  insert into parbon.contacts(display_name, contact_kind, email) values (p_display_name, 'person', p_email)
  returning id into v_contact;
  insert into parbon.app_users(auth_subject, contact_id, role, is_main_treasurer)
  values (p_auth_subject, v_contact, 'treasurer_admin', true) returning id into v_user;
  return v_user;
end $$;

revoke all on function parbon.bootstrap_first_treasurer(text, text, text) from public;

commit;
