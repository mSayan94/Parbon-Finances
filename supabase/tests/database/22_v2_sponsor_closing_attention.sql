-- v2.0: direct-to-vendor sponsorship, event closing, notification preferences, Action Centre, search, volunteer activity.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set vol2 '00000000-0000-0000-0000-000000000012'
\set tre  '00000000-0000-0000-0000-000000000031'
\set aud  '00000000-0000-0000-0000-000000000041'
\set adm  '00000000-0000-0000-0000-000000000051'

-- ---------------------------------------------------------------- direct-to-vendor sponsorship
select t.as_user(:'vol1');
insert into public.sponsors (name, contact_name) values ('Direct Sweets', 'D. Owner');
select t.as_owner();
select id as sp1 from public.sponsors where name = 'Direct Sweets' \gset
select t.as_owner();
insert into public.events (year_id, name) values (:'y', 'Test event 22');
select id as tev from public.events where name = 'Test event 22' \gset
select t.as_user(:'vol1');
select public.create_sponsorship(:'y', :'sp1', 10000, null, :'tev') as s1 \gset
select public.record_vendor_sponsorship(:'s1', 4000, date '2026-03-05', :'v1', null, 'TXN-1', 'paid the tent vendor') as svp1 \gset
select t.throws(format($$select public.record_vendor_sponsorship(%L, 100, date '2026-03-05', %L, null, null, null, gen_random_uuid())$$, :'s1', :'v1'), 'only the Treasurer', 'a volunteer cannot link an expense');
select t.as_owner();
select t.is((select received from public.v_sponsorship_status where sponsorship_id = :'s1'), 4000.00, 'a direct payment counts towards the commitment');
select t.is((select paid_to_vendors from public.v_sponsorship_status where sponsorship_id = :'s1'), 4000.00, 'and shows as paid to vendors');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 100000.00, 'but never touches the bank');
select t.is((select balance from public.v_account_balances where account_id = :'a_cash'), 0.00, 'or the cash box');
select t.throws(format($$update public.sponsor_vendor_payments set amount = 1 where id = %L$$, :'svp1'), 'cannot be edited', 'a confirmed direct payment cannot be edited');
select t.as_user(:'vol1');
select t.throws(format($$select public.void_vendor_sponsorship(%L, 'oops')$$, :'svp1'), 'permission denied', 'a volunteer cannot void');
select t.as_user(:'tre');
select t.throws(format($$select public.void_vendor_sponsorship(%L, '')$$, :'svp1'), 'reason', 'voiding needs a reason');
select public.void_vendor_sponsorship(:'svp1', 'entered twice');
select t.as_owner();
select t.is((select received from public.v_sponsorship_status where sponsorship_id = :'s1'), 0.00, 'a voided direct payment no longer counts');

-- ---------------------------------------------------------------- notification preferences
select t.as_user(:'vol1');
select public.set_notification_preference('digest', false);
select t.throws($$select public.set_notification_preference('approval_reminder', false)$$, 'cannot be switched off', 'a critical notification cannot be switched off');
select t.as_owner();
insert into public.notifications (user_id, kind, title) values (:'vol1', 'digest', 'switched off');
insert into public.notifications (user_id, kind, title) values (:'vol1', 'other', 'still on');
select t.is((select count(*)::int from public.notifications where user_id = :'vol1' and kind = 'digest'), 0, 'a switched-off notification is not written');
select t.is((select count(*)::int from public.notifications where user_id = :'vol1' and kind = 'other'), 1, 'others still arrive');

-- ---------------------------------------------------------------- Action Centre
select t.as_user(:'vol1');
select public.record_donation(:'y', :'d_asha', 700, :'m_upi', date '2026-03-06', 'UTR-AC', null, null, null, null) is not null;
select t.as_user(:'tre');
select t.ok((select count(*) from public.my_action_items(:'y') where kind = 'donation') >= 1, 'the treasurer sees donations waiting for validation');
select t.as_user(:'vol1');
select t.is((select count(*)::int from public.my_action_items(:'y') where kind = 'donation'), 0, 'the volunteer is not asked to validate their own');
select t.as_owner();

-- ---------------------------------------------------------------- search and volunteer activity
select t.as_user(:'vol1');
select t.ok((select count(*) from public.global_search('Asha')) >= 1, 'search finds a donor by name');
select t.is((select count(*)::int from public.global_search('A')), 0, 'one letter is too short to search');
select t.ok((select count(*) from public.volunteer_activity(:'y')) >= 1, 'a volunteer sees their own activity');
select t.is((select count(*)::int from public.volunteer_activity(:'y') where user_id <> :'vol1'), 0, 'and nobody else''s');
select t.as_user(:'tre');
select t.ok((select count(*) from public.volunteer_activity(:'y', :'vol1')) >= 1, 'the treasurer can see a volunteer''s activity');
select t.as_owner();

-- ---------------------------------------------------------------- event closing
select t.as_user(:'tre');
select public.save_event_v2(null, :'y', null, 'Closing Test Event', null, date '2026-10-01', date '2026-10-04') as ev \gset
select public.activate_event(:'ev');
select t.as_owner();
select t.ok((select count(*) from public.event_closing_summary(:'ev')) = 6, 'the closing summary lists every check');
select t.as_user(:'vol1');
select t.throws(format($$select public.finalise_event(%L)$$, :'ev'), 'permission denied', 'a volunteer cannot close an event');
select t.as_user(:'tre');
select public.finalise_event(:'ev', 'event over');
select t.as_owner();
select t.is((select status from public.events where id = :'ev'), 'completed', 'the event is closed');
select t.as_user(:'vol1');
select t.throws(format($$select public.create_commitment(%L, %L, 500, null, %L)$$, :'y', :'d_asha', :'ev'), 'closed', 'a closed event takes no new commitments');
select t.as_owner();
rollback;
