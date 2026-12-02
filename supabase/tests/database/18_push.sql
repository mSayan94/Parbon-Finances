-- Push notifications: phones only; the sender sees unsent reminders of people with a registered phone.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set adm2 '00000000-0000-0000-0000-000000000052'

select t.as_user(:'adm2');
select t.throws($$select public.register_push_subscription('desktop', 'https://push/x', 'k', 'a')$$, 'only sent to phones', 'a desktop browser cannot register');
select t.throws($$select public.register_push_subscription('android', 'https://push/x', '', 'a')$$, 'incomplete', 'an incomplete subscription is refused');
select public.register_push_subscription('android', 'https://push/x', 'k', 'a', 'Pixel') as sub \gset
select public.register_push_subscription('android', 'https://push/x', 'k2', 'a2', 'Pixel') as sub_again \gset
select t.is(:'sub_again'::uuid, :'sub'::uuid, 're-registering the same phone updates it');
select t.is((select count(*)::int from public.push_subscriptions), 1, 'one phone, one row');
select t.as_user(:'vol1');
select t.is((select count(*)::int from public.push_subscriptions), 0, 'nobody sees another person''s phone');
select t.throws($$select public.push_outbox()$$, 'permission denied', 'only the sender can read the outbox');
select t.as_owner();

-- A pending expense makes a reminder; the sender picks it up for the phone.
select t.as_user(:'vol1');
select public.submit_expense(:'y', :'c_idol', :'v1', 'Waiting', 4000, null, date '2026-03-03') as e1 \gset
select t.as_owner();
select set_config('request.jwt.claims', '', true);
select app.send_approval_reminders();
select t.is((select count(*)::int from public.push_outbox() where endpoint = 'https://push/x'), 1, 'the reminder is queued for the registered phone');
select t.is((select count(*)::int from public.push_outbox() where endpoint <> 'https://push/x'), 0, 'and only for registered phones');
select public.mark_push_sent(array(select notification_id from public.push_outbox()));
select t.is((select count(*)::int from public.push_outbox()), 0, 'once sent it is not sent again');

-- A dead phone is dropped; removing it stops pushes.
select public.drop_push_subscriptions(array[:'sub'::uuid]);
select t.is((select count(*)::int from public.push_subscriptions where revoked_at is null), 0, 'a subscription the push service rejects is retired');
rollback;
