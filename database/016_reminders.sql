-- =============================================================================
-- Parbon v1 / 016_reminders.sql
-- Daily unresolved-item reminders. The database only DECIDES who should be
-- reminded; a trusted service (e.g. a scheduled Edge Function / cron job running
-- once a day at setting reminder_hour_utc) sends the web-push messages and calls
-- parbon.disable_device() for endpoints the push service reports as gone.
-- Both functions are service-only (not granted to the application role).
-- =============================================================================
begin;

create function parbon.reminders_due()
returns table (device_id uuid, user_id uuid, endpoint text, public_key text, auth_secret text,
               item_count integer, message text)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  with treasurer_items as (
    select (select count(*) from parbon.reimbursement_requests where status = 'submitted')
         + (select count(*) from parbon.donation_payments where status = 'pending')
         + (select count(*) from parbon.sponsorship_payments where status = 'pending')
         + (select count(*) from parbon.paid_expenses where status = 'pending') as n
  ), per_user as (
    select u.id as user_id,
           case when u.role = 'treasurer_admin' then (select n from treasurer_items)
                else (select count(*) from parbon.reimbursement_requests r
                      where r.submitted_by_user_id = u.id and r.status = 'returned') end as n,
           u.role
    from parbon.app_users u where u.is_active
  )
  select d.id, d.user_id, d.endpoint, d.public_key, d.auth_secret, p.n::integer,
         case when p.role = 'treasurer_admin' then p.n || ' item(s) waiting for your action'
              else p.n || ' returned claim(s) need your attention' end
  from per_user p
  join parbon.notification_devices d on d.user_id = p.user_id and d.disabled_at is null
  where p.n > 0
$$;

create function parbon.disable_device(p_endpoint text) returns void
language sql security definer set search_path = pg_catalog, pg_temp as $$
  update parbon.notification_devices set disabled_at = now() where endpoint = p_endpoint and disabled_at is null
$$;

revoke all on function parbon.reminders_due() from public;
revoke all on function parbon.disable_device(text) from public;
grant execute on function parbon.reminders_due(), parbon.disable_device(text) to parbon_service;

commit;
