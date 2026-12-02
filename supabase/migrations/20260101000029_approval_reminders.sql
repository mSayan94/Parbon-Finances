-- Approval reminders. Whoever has something waiting for them gets a notification, repeated on an interval
-- (setting 'reminder.interval_hours', default 2) until the queue is empty. Notifications are rows; showing them in the app,
-- or sending them as email or push, is the job of whatever reads this table.
-- A scheduler calls app.send_approval_reminders() hourly; the function applies the interval per person.

create table public.notifications (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  user_id         uuid not null references public.profiles (id),
  kind            text not null check (btrim(kind) <> ''),
  title           text not null,
  body            text,
  counts          jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  read_at         timestamptz,
  dismissed_at    timestamptz            -- set when a newer reminder replaces this one
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_open_idx on public.notifications (user_id, kind) where read_at is null and dismissed_at is null;

-- ------------------------------------------------------------------ who holds a permission, for an explicit person and organisation
create function app.user_has_permission(p_user uuid, p_org uuid, p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id and r.is_active and r.organisation_id = p_org
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.profiles p on p.id = ur.user_id and p.status = 'active'
    join public.organisation_memberships m on m.user_id = ur.user_id and m.organisation_id = r.organisation_id and m.status = 'active'
    where ur.user_id = p_user and ur.revoked_at is null and rp.permission_code = p_code);
$$;

-- ------------------------------------------------------------------ what is waiting for whom
-- One row per (person, item): expenses awaiting a decision that this person could give, and donation or
-- sponsorship payments awaiting verification by someone other than the person who recorded them.
create function app.pending_work(p_org uuid) returns table (user_id uuid, kind text, subject_id uuid)
language sql stable security definer set search_path = '' as $$
  with members as (
    select m.user_id from public.organisation_memberships m
    join public.profiles p on p.id = m.user_id and p.status = 'active'
    where m.organisation_id = p_org and m.status = 'active'
  ), open_steps as (        -- expense, permission still needed (steps with a full count are done)
    select e.id as expense_id, e.requested_by, s.perm
    from public.expenses e
    left join public.expense_approval_plans pl on pl.expense_id = e.id and pl.is_current
    cross join lateral (
      select (st ->> 'permission') as perm
      from jsonb_array_elements(pl.steps) st
      where (select count(*) from public.expense_approvals a
              where a.expense_id = e.id and a.decision = 'approved' and a.step_no = (st ->> 'step')::int) < (st ->> 'count')::int
      union all
      select 'expense.approve' where pl.id is null
    ) s
    where e.organisation_id = p_org and e.status = 'submitted'
  )
  select distinct mb.user_id, 'expense'::text, o.expense_id
  from open_steps o
  join members mb on mb.user_id is distinct from o.requested_by
  where app.user_has_permission(mb.user_id, p_org, o.perm)
    and not exists (select 1 from public.expense_approvals a where a.expense_id = o.expense_id and a.approver_id = mb.user_id)
  union all
  select mb.user_id, 'donation', d.id
  from public.donation_payments d join members mb on mb.user_id is distinct from d.created_by
  where d.organisation_id = p_org and d.status = 'pending_verification' and app.user_has_permission(mb.user_id, p_org, 'donation.verify')
  union all
  select mb.user_id, 'sponsorship', sp.id
  from public.sponsorship_payments sp join members mb on mb.user_id is distinct from sp.created_by
  where sp.organisation_id = p_org and sp.status = 'pending_verification' and app.user_has_permission(mb.user_id, p_org, 'sponsorship.verify');
$$;

-- ------------------------------------------------------------------ the reminder run
-- Returns how many reminders were written. Safe to run as often as you like: a person is reminded again only after the interval.
create function app.send_approval_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare o record; w record; v_sent int := 0; v_hours numeric; v_title text; v_body text;
begin
  for o in select id from public.organisations where status = 'active' loop
    perform set_config('app.org_id', o.id::text, true);
    if not app.setting_bool('reminder.enabled', true) then continue; end if;
    v_hours := greatest(app.setting_num('reminder.interval_hours', 2), 0);
    for w in
      select pw.user_id,
             count(*) filter (where pw.kind = 'expense') as expenses,
             count(*) filter (where pw.kind = 'donation') as donations,
             count(*) filter (where pw.kind = 'sponsorship') as sponsorships
      from app.pending_work(o.id) pw group by pw.user_id
    loop
      -- 5 minutes of slack so an hourly scheduler lands on the 2-hour mark
      if exists (select 1 from public.notifications n where n.user_id = w.user_id and n.organisation_id = o.id and n.kind = 'approval_reminder'
                   and n.created_at > now() - make_interval(secs => v_hours * 3600 - 300)) then continue; end if;
      v_title := (w.expenses + w.donations + w.sponsorships) || ' item(s) waiting for you';
      v_body := concat_ws(', ', case when w.expenses > 0 then w.expenses || ' expense(s) to approve' end,
                                case when w.donations > 0 then w.donations || ' donation(s) to verify' end,
                                case when w.sponsorships > 0 then w.sponsorships || ' sponsorship payment(s) to verify' end);
      update public.notifications set dismissed_at = now()
       where user_id = w.user_id and organisation_id = o.id and kind = 'approval_reminder' and read_at is null and dismissed_at is null;
      insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
      values (o.id, w.user_id, 'approval_reminder', v_title, v_body,
              jsonb_build_object('expenses', w.expenses, 'donations', w.donations, 'sponsorships', w.sponsorships));
      v_sent := v_sent + 1;
    end loop;
  end loop;
  perform set_config('app.org_id', '', true);
  return v_sent;
end $$;

-- ------------------------------------------------------------------ what the signed-in person sees
create function public.my_pending_work() returns table (kind text, subject_id uuid)
language sql stable security definer set search_path = '' as $$
  select pw.kind, pw.subject_id from app.pending_work(app.active_org()) pw where pw.user_id = (select auth.uid());
$$;

create function public.mark_notifications_read(p_ids uuid[] default null) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.notifications set read_at = now()
   where user_id = (select auth.uid()) and organisation_id = app.active_org() and read_at is null
     and (p_ids is null or id = any (p_ids));
  get diagnostics n = row_count;
  return n;
end $$;

-- ------------------------------------------------------------------ security
alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;
create policy tenant_isolation on public.notifications as restrictive for all to authenticated
  using (organisation_id = app.active_org()) with check (organisation_id = app.active_org());
create policy notifications_read on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create trigger notifications_tenant before insert or update on public.notifications for each row execute function app.enforce_tenant();
create trigger notifications_same_org before insert or update on public.notifications for each row execute function app.check_same_org();

revoke all on function app.user_has_permission(uuid, uuid, text), app.pending_work(uuid), app.send_approval_reminders() from public, anon, authenticated;
revoke all on function public.my_pending_work(), public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.my_pending_work(), public.mark_notifications_read(uuid[]) to authenticated;

-- ------------------------------------------------------------------ scheduling
-- Where pg_cron exists (Supabase), run the reminder job hourly. Elsewhere (a scratch database) this is skipped.
do $$
begin
  if exists (select 1 from pg_available_extensions where name in ('pg_cron')) then
    create extension if not exists pg_cron;
    perform cron.schedule('nidhi-approval-reminders', '0 * * * *', 'select app.send_approval_reminders()');
  end if;
exception when others then
  raise notice 'pg_cron not scheduled: %', sqlerrm;
end $$;
