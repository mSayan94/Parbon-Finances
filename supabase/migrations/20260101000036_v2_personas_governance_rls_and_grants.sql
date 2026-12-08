-- v2.0 Phase 1: Personas vs Roles, Admin/Treasurer Governance (max 3 admins, Primary Treasurer),
-- Committee History, Open Registration / Access Requests, and v2.0 Permissions Catalogue.

-- ------------------------------------------------------------------ 1. v2.0 permissions catalogue
insert into public.permissions (code, description) values
  ('obo.submit',              'Submit transactions on behalf of another person'),
  ('volunteer.activity_read', 'View volunteer activity summaries'),
  ('finance.detail_read',     'View additional financial details and breakdowns'),
  ('donor.info_read',         'View sensitive donor details'),
  ('category.manage',         'Manage expense and activity categories'),
  ('donation.verify',         'Verify or reject non-cash volunteer donations'),
  ('event.close',             'Close completed events and confirm carry-forward'),
  ('report.download',         'Download financial reports in PDF format'),
  ('expense.verify_d2v',      'Verify, return, or reject volunteer-recorded direct vendor payments'),
  ('expense.disburse',        'Mark approved reimbursement requests as paid')
on conflict (code) do nothing;

-- ------------------------------------------------------------------ 2. Explicit persona + Primary Treasurer on memberships
alter table public.organisation_memberships
  add column if not exists persona text not null default 'volunteer'
    check (persona in ('admin_treasurer', 'volunteer', 'member_auditor')),
  add column if not exists is_primary_treasurer boolean not null default false,
  add column if not exists designation text;

create unique index if not exists organisation_memberships_primary_uq
  on public.organisation_memberships (organisation_id)
  where status = 'active' and is_primary_treasurer;

-- Backfill persona and primary treasurer for existing active memberships.
do $$
declare
  o record;
  v_first uuid;
begin
  update public.organisation_memberships m
     set persona = case
       when exists (
         select 1 from public.user_roles ur
         join public.roles r on r.id = ur.role_id and r.is_active
         left join public.role_permissions rp on rp.role_id = r.id
         where ur.user_id = m.user_id and ur.organisation_id = m.organisation_id and ur.revoked_at is null
           and (r.is_system_admin or rp.permission_code in ('expense.approve', 'expense.pay'))
       ) then 'admin_treasurer'
       when exists (
         select 1 from public.user_roles ur
         join public.roles r on r.id = ur.role_id and r.is_active
         join public.role_permissions rp on rp.role_id = r.id
         where ur.user_id = m.user_id and ur.organisation_id = m.organisation_id and ur.revoked_at is null
           and rp.permission_code in ('expense.submit', 'donation.record', 'sponsorship.record')
       ) then 'volunteer'
       else 'member_auditor'
     end;

  for o in select distinct organisation_id from public.organisation_memberships where status = 'active' loop
    if not exists (
      select 1 from public.organisation_memberships
      where organisation_id = o.organisation_id and status = 'active' and is_primary_treasurer
    ) then
      select m.id into v_first
      from public.organisation_memberships m
      where m.organisation_id = o.organisation_id and m.status = 'active' and m.persona = 'admin_treasurer'
      order by m.joined_at, m.id limit 1;
      if v_first is not null then
        update public.organisation_memberships set is_primary_treasurer = true where id = v_first;
      end if;
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------------ 3. Governance guards: max 3 active admins, >= 1 Primary Treasurer
create function app.guard_membership_governance() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_admin_cnt int;
  v_other_primary boolean;
  v_transfer boolean := coalesce(current_setting('app.primary_transfer', true), '') = 'on';
begin
  if new.is_primary_treasurer and new.persona <> 'admin_treasurer' then
    raise exception 'Primary Treasurer must hold the Admin / Treasurer persona' using errcode = '23514';
  end if;

  if new.status = 'active' and new.persona = 'admin_treasurer' then
    select count(*) into v_admin_cnt
    from public.organisation_memberships m
    where m.organisation_id = new.organisation_id
      and m.status = 'active'
      and m.persona = 'admin_treasurer'
      and m.id <> new.id;
    if v_admin_cnt >= 3 then
      raise exception 'an organisation can have a maximum of 3 active Admins/Treasurers' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'UPDATE' and not v_transfer
     and old.status = 'active' and old.is_primary_treasurer
     and (not new.is_primary_treasurer or new.status <> 'active' or new.persona <> 'admin_treasurer') then
    select exists (
      select 1 from public.organisation_memberships m
      where m.organisation_id = old.organisation_id
        and m.status = 'active'
        and m.is_primary_treasurer
        and m.id <> old.id
    ) into v_other_primary;
    if not v_other_primary then
      raise exception 'cannot remove or deactivate the Primary Treasurer without transferring the designation first' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

create trigger organisation_memberships_governance
  before insert or update on public.organisation_memberships
  for each row execute function app.guard_membership_governance();

-- Auto-assign persona when ensure_membership fires (for invites/fixtures/direct role grants).
create or replace function app.ensure_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_persona text;
  v_has_primary boolean;
  v_is_admin boolean;
begin
  select r.is_system_admin into v_is_admin from public.roles r where r.id = new.role_id;
  if v_is_admin or exists (
    select 1 from public.role_permissions rp
    where rp.role_id = new.role_id and rp.permission_code in ('expense.approve', 'expense.pay')
  ) then
    v_persona := 'admin_treasurer';
  elsif exists (
    select 1 from public.role_permissions rp
    where rp.role_id = new.role_id and rp.permission_code in ('expense.submit', 'donation.record', 'sponsorship.record')
  ) then
    v_persona := 'volunteer';
  else
    v_persona := 'member_auditor';
  end if;

  select exists (
    select 1 from public.organisation_memberships
    where organisation_id = new.organisation_id and status = 'active' and is_primary_treasurer
  ) into v_has_primary;

  insert into public.organisation_memberships (organisation_id, user_id, status, persona, is_primary_treasurer, created_by)
  values (new.organisation_id, new.user_id, 'active', v_persona,
          (v_persona = 'admin_treasurer' and not v_has_primary), auth.uid())
  on conflict (organisation_id, user_id) do update
    set status = 'active',
        ended_at = null,
        updated_at = now(),
        persona = case
          when organisation_memberships.persona = 'admin_treasurer' or excluded.persona = 'admin_treasurer' then 'admin_treasurer'
          when organisation_memberships.persona = 'volunteer' or excluded.persona = 'volunteer' then 'volunteer'
          else 'member_auditor'
        end;
  return new;
end $$;

-- ------------------------------------------------------------------ 4. Persona helpers & read-only enforcement
create function app.active_persona() returns text
language sql stable security definer set search_path = '' as $$
  select m.persona
  from public.organisation_memberships m
  join public.profiles p on p.id = m.user_id and p.status = 'active'
  where m.organisation_id = app.active_org()
    and m.user_id = (select auth.uid())
    and m.status = 'active';
$$;

create function app.is_read_only_persona() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.active_persona() = 'member_auditor', false);
$$;

create function app.is_read_only_permission(p_code text) returns boolean
language sql immutable set search_path = '' as $$
  select p_code in (
    'donor.read', 'donor.info_read', 'money.read_all', 'totals.read',
    'audit.read', 'integrity.read', 'report.read', 'report.download',
    'volunteer.activity_read', 'finance.detail_read'
  );
$$;

create or replace function app.has_permission(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id and r.is_active and r.organisation_id = app.active_org()
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.profiles p on p.id = ur.user_id and p.status = 'active'
    join public.organisation_memberships m on m.user_id = ur.user_id and m.organisation_id = r.organisation_id and m.status = 'active'
    where ur.user_id = (select auth.uid())
      and ur.revoked_at is null
      and rp.permission_code = p_code
      and (m.persona <> 'member_auditor' or app.is_read_only_permission(rp.permission_code))
  );
$$;

create or replace function public.my_permissions() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct rp.permission_code order by rp.permission_code), '{}')
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id and r.is_active and r.organisation_id = app.active_org()
  join public.role_permissions rp on rp.role_id = ur.role_id
  join public.profiles p on p.id = ur.user_id and p.status = 'active'
  join public.organisation_memberships m on m.user_id = ur.user_id and m.organisation_id = r.organisation_id and m.status = 'active'
  where ur.user_id = (select auth.uid())
    and ur.revoked_at is null
    and (m.persona <> 'member_auditor' or app.is_read_only_permission(rp.permission_code));
$$;

create function public.my_persona() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object(
       'persona', m.persona,
       'is_primary_treasurer', m.is_primary_treasurer,
       'designation', m.designation
     )
     from public.organisation_memberships m
     join public.profiles p on p.id = m.user_id and p.status = 'active'
     where m.organisation_id = app.active_org()
       and m.user_id = (select auth.uid())
       and m.status = 'active'),
    'null'::jsonb
  );
$$;

-- ------------------------------------------------------------------ 5. Committee history
create table public.committee_history (
  id                   uuid primary key default gen_random_uuid(),
  organisation_id      uuid not null default app.active_org() references public.organisations (id),
  user_id              uuid not null references public.profiles (id),
  person_name          text not null,
  designation          text not null,
  persona              text not null check (persona in ('admin_treasurer', 'volunteer', 'member_auditor')),
  is_primary_treasurer boolean not null default false,
  started_on           date not null default app.local_today(),
  ended_on             date,
  change_note          text,
  changed_by           uuid default auth.uid(),
  created_at           timestamptz not null default now()
);
create index committee_history_org_idx on public.committee_history (organisation_id, started_on desc, created_at desc);

create trigger committee_history_tenant before insert or update on public.committee_history
  for each row execute function app.enforce_tenant();
create trigger committee_history_audit after insert or update or delete on public.committee_history
  for each row execute function app.audit_trigger();
create trigger committee_history_no_delete before delete on public.committee_history
  for each row execute function app.forbid_change();

create function public.transfer_primary_treasurer(p_to_user_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := app.active_org();
  v_from public.organisation_memberships;
  v_to public.organisation_memberships;
  v_from_name text;
  v_to_name text;
  v_today date := app.local_today();
begin
  if v_org is null then raise exception 'no active organisation' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is required to transfer Primary Treasurer' using errcode = '22004';
  end if;
  select * into v_from from public.organisation_memberships
   where organisation_id = v_org and user_id = v_uid and status = 'active' for update;
  if not found or not v_from.is_primary_treasurer then
    raise exception 'only the current Primary Treasurer can transfer this designation' using errcode = '42501';
  end if;
  if p_to_user_id = v_uid then
    raise exception 'choose another Admin/Treasurer to transfer to' using errcode = '22023';
  end if;
  select * into v_to from public.organisation_memberships
   where organisation_id = v_org and user_id = p_to_user_id and status = 'active' and persona = 'admin_treasurer' for update;
  if not found then
    raise exception 'target user must be an active Admin/Treasurer in this organisation' using errcode = '22023';
  end if;

  select full_name into v_from_name from public.profiles where id = v_uid;
  select full_name into v_to_name from public.profiles where id = p_to_user_id;

  perform app.audit_ctx('transfer_primary_treasurer', p_reason);
  perform set_config('app.primary_transfer', 'on', true);

  update public.organisation_memberships set is_primary_treasurer = false, updated_at = now() where id = v_from.id;
  update public.organisation_memberships set is_primary_treasurer = true, updated_at = now() where id = v_to.id;

  update public.committee_history set ended_on = v_today
   where organisation_id = v_org and user_id = v_uid and is_primary_treasurer and ended_on is null;

  insert into public.committee_history (organisation_id, user_id, person_name, designation, persona, is_primary_treasurer, started_on, change_note, changed_by)
  values (v_org, p_to_user_id, coalesce(nullif(v_to_name, ''), 'Primary Treasurer'),
          coalesce(nullif(v_to.designation, ''), 'Primary Treasurer'), 'admin_treasurer', true, v_today,
          'Primary Treasurer transferred from ' || coalesce(nullif(v_from_name, ''), v_uid::text) || ': ' || btrim(p_reason), v_uid);

  perform set_config('app.primary_transfer', '', true);
  perform app.audit_ctx(null, null);
end $$;

create function public.set_member_persona(
  p_user_id uuid, p_persona text, p_designation text default null, p_reason text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := app.active_org();
  v_m public.organisation_memberships;
  v_name text;
  v_today date := app.local_today();
begin
  perform app.require_permission('users.manage');
  if p_persona not in ('admin_treasurer', 'volunteer', 'member_auditor') then
    raise exception 'invalid persona %', p_persona using errcode = '22023';
  end if;
  select * into v_m from public.organisation_memberships
   where organisation_id = v_org and user_id = p_user_id for update;
  if not found then raise exception 'member not found in this organisation'; end if;

  perform app.audit_ctx('set_member_persona', coalesce(p_reason, 'persona update'));
  update public.organisation_memberships
     set persona = p_persona,
         designation = coalesce(nullif(btrim(coalesce(p_designation, '')), ''), designation),
         updated_at = now()
   where id = v_m.id;

  select full_name into v_name from public.profiles where id = p_user_id;
  if v_m.persona is distinct from p_persona or nullif(btrim(coalesce(p_designation, '')), '') is not null then
    update public.committee_history set ended_on = v_today
     where organisation_id = v_org and user_id = p_user_id and ended_on is null and not is_primary_treasurer;
    insert into public.committee_history (organisation_id, user_id, person_name, designation, persona, is_primary_treasurer, started_on, change_note, changed_by)
    values (v_org, p_user_id, coalesce(nullif(v_name, ''), 'Member'),
            coalesce(nullif(btrim(coalesce(p_designation, '')), ''), v_m.designation, p_persona),
            p_persona, v_m.is_primary_treasurer, v_today, nullif(btrim(coalesce(p_reason, '')), ''), auth.uid());
  end if;
  perform app.audit_ctx(null, null);
end $$;

-- Per-organisation member activation/deactivation (preserves historical data and other orgs).
create function public.set_member_status(p_user_id uuid, p_status text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.active_org(); v_today date := app.local_today();
begin
  perform app.require_permission('users.manage');
  if p_status not in ('active', 'inactive') then
    raise exception 'status must be active or inactive' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is required' using errcode = '22004';
  end if;
  if p_user_id = auth.uid() and p_status = 'inactive' then
    raise exception 'you cannot deactivate yourself' using errcode = '23514';
  end if;
  perform app.audit_ctx('set_member_status', p_reason);
  update public.organisation_memberships
     set status = p_status,
         ended_at = case when p_status = 'inactive' then now() else null end,
         updated_at = now()
   where organisation_id = v_org and user_id = p_user_id;
  if not found then raise exception 'member not found in this organisation'; end if;
  if p_status = 'inactive' then
    update public.committee_history set ended_on = v_today, change_note = coalesce(change_note || '; ', '') || btrim(p_reason)
     where organisation_id = v_org and user_id = p_user_id and ended_on is null;
  end if;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ 6. Open Registration & Access Requests
alter table public.user_invites
  add column if not exists persona text not null default 'volunteer'
    check (persona in ('admin_treasurer', 'volunteer', 'member_auditor'));

create table public.access_requests (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null references public.organisations (id),
  user_id          uuid references public.profiles (id),
  email            text not null,
  full_name        text not null check (btrim(full_name) <> ''),
  note             text,
  status           text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  assigned_persona text check (assigned_persona in ('admin_treasurer', 'volunteer', 'member_auditor')),
  decision_reason  text,
  decided_by       uuid references public.profiles (id),
  decided_at       timestamptz,
  created_at       timestamptz not null default now()
);
create unique index access_requests_pending_uq on public.access_requests (organisation_id, lower(email)) where status = 'pending';

create trigger access_requests_audit after insert or update or delete on public.access_requests
  for each row execute function app.audit_trigger();
create trigger access_requests_no_delete before delete on public.access_requests
  for each row execute function app.forbid_change();

-- Allow newly signed-up users (without active membership yet) to see active orgs to request access.
create function public.list_joinable_organisations()
returns table (id uuid, name text, slug text)
language sql stable security definer set search_path = '' as $$
  select o.id, o.name, o.slug from public.organisations o where o.status = 'active' order by o.name;
$$;

create function public.my_access_requests()
returns table (id uuid, organisation_id uuid, org_name text, status text, decision_reason text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select ar.id, ar.organisation_id, o.name, ar.status, ar.decision_reason, ar.created_at
  from public.access_requests ar
  join public.organisations o on o.id = ar.organisation_id
  where ar.user_id = (select auth.uid())
  order by ar.created_at desc;
$$;

create function public.request_organisation_access(p_org_id uuid, p_full_name text, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_id uuid;
  v_admin record;
begin
  if v_uid is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_full_name, '')), '') is null then
    raise exception 'your name is required' using errcode = '22004';
  end if;
  if not exists (select 1 from public.organisations where id = p_org_id and status = 'active') then
    raise exception 'organisation not found';
  end if;
  if exists (select 1 from public.organisation_memberships where organisation_id = p_org_id and user_id = v_uid and status = 'active') then
    raise exception 'you are already an active member of this organisation' using errcode = '23505';
  end if;

  select lower(email) into v_email from public.profiles where id = v_uid;
  if v_email is null then
    select lower(email) into v_email from auth.users where id = v_uid;
  end if;

  update public.profiles set full_name = btrim(p_full_name), updated_at = now()
   where id = v_uid and nullif(btrim(full_name), '') is null;

  perform set_config('app.tenant_bypass', 'on', true);
  perform app.audit_ctx('request_organisation_access', p_note);
  insert into public.access_requests (organisation_id, user_id, email, full_name, note)
  values (p_org_id, v_uid, coalesce(v_email, ''), btrim(p_full_name), nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;

  -- Notify all active Admin/Treasurers of this organisation.
  for v_admin in
    select m.user_id from public.organisation_memberships m
    where m.organisation_id = p_org_id and m.status = 'active' and m.persona = 'admin_treasurer'
  loop
    insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
    values (p_org_id, v_admin.user_id, 'access_request',
            'New access request: ' || btrim(p_full_name),
            coalesce(v_email, '') || case when nullif(btrim(coalesce(p_note, '')), '') is not null then ' — ' || btrim(p_note) else '' end,
            jsonb_build_object('request_id', v_id));
  end loop;
  perform app.audit_ctx(null, null);
  perform set_config('app.tenant_bypass', '', true);
  return v_id;
end $$;

create function public.decide_access_request(
  p_request_id uuid, p_approve boolean, p_persona text default 'volunteer',
  p_role_ids uuid[] default '{}', p_designation text default null, p_reason text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := app.active_org();
  v_uid uuid := auth.uid();
  r public.access_requests;
  v_rid uuid;
  v_today date := app.local_today();
  v_admin record;
begin
  perform app.require_permission('users.manage');
  select * into r from public.access_requests where id = p_request_id and organisation_id = v_org for update;
  if not found then raise exception 'access request not found'; end if;
  if r.status <> 'pending' then raise exception 'request is already %', r.status; end if;

  if p_approve then
    if p_persona not in ('admin_treasurer', 'volunteer', 'member_auditor') then
      raise exception 'invalid persona' using errcode = '22023';
    end if;
    if coalesce(array_length(p_role_ids, 1), 0) = 0 then
      raise exception 'assign at least one role before approving access' using errcode = '22004';
    end if;
    perform app.audit_ctx('approve_access_request', p_reason);
    update public.profiles set status = 'active', full_name = coalesce(nullif(full_name, ''), r.full_name), updated_at = now()
     where id = r.user_id;

    insert into public.organisation_memberships (organisation_id, user_id, status, persona, designation, created_by)
    values (v_org, r.user_id, 'active', p_persona, nullif(btrim(coalesce(p_designation, '')), ''), v_uid)
    on conflict (organisation_id, user_id) do update
      set status = 'active', persona = p_persona,
          designation = coalesce(nullif(btrim(coalesce(p_designation, '')), ''), organisation_memberships.designation),
          ended_at = null, updated_at = now();

    foreach v_rid in array p_role_ids loop
      if not exists (select 1 from public.roles where id = v_rid and organisation_id = v_org and is_active) then
        raise exception 'unknown or inactive role';
      end if;
      insert into public.user_roles (user_id, role_id, granted_by)
      values (r.user_id, v_rid, v_uid)
      on conflict do nothing;
    end loop;

    insert into public.committee_history (organisation_id, user_id, person_name, designation, persona, is_primary_treasurer, started_on, change_note, changed_by)
    values (v_org, r.user_id, r.full_name, coalesce(nullif(btrim(coalesce(p_designation, '')), ''), p_persona),
            p_persona, false, v_today, 'Approved access request', v_uid);

    update public.access_requests
       set status = 'approved', assigned_persona = p_persona, decision_reason = nullif(btrim(coalesce(p_reason, '')), ''),
           decided_by = v_uid, decided_at = now()
     where id = r.id;

    for v_admin in
      select m.user_id from public.organisation_memberships m
      where m.organisation_id = v_org and m.status = 'active' and m.persona = 'admin_treasurer'
    loop
      insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
      values (v_org, v_admin.user_id, 'access_approved', 'User access approved: ' || r.full_name,
              'Assigned persona: ' || p_persona, jsonb_build_object('user_id', r.user_id));
    end loop;
  else
    if nullif(btrim(coalesce(p_reason, '')), '') is null then
      raise exception 'a reason is required when rejecting an access request' using errcode = '22004';
    end if;
    perform app.audit_ctx('reject_access_request', p_reason);
    update public.access_requests
       set status = 'rejected', decision_reason = btrim(p_reason), decided_by = v_uid, decided_at = now()
     where id = r.id;
    for v_admin in
      select m.user_id from public.organisation_memberships m
      where m.organisation_id = v_org and m.status = 'active' and m.persona = 'admin_treasurer'
    loop
      insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
      values (v_org, v_admin.user_id, 'access_rejected', 'User access rejected: ' || r.full_name,
              btrim(p_reason), jsonb_build_object('request_id', r.id));
    end loop;
  end if;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ 7. RLS and Grants
alter table public.committee_history enable row level security;
alter table public.access_requests enable row level security;
revoke all on public.committee_history, public.access_requests from public, anon, authenticated;
grant select on public.committee_history, public.access_requests to authenticated;

create policy tenant_isolation on public.committee_history as restrictive for all to authenticated
  using (organisation_id = app.active_org()) with check (organisation_id = app.active_org());
create policy committee_history_read on public.committee_history for select to authenticated
  using (app.is_active_user());

create policy tenant_isolation on public.access_requests as restrictive for all to authenticated
  using (organisation_id = app.active_org() or user_id = (select auth.uid()))
  with check (organisation_id = app.active_org());
create policy access_requests_read on public.access_requests for select to authenticated
  using (user_id = (select auth.uid()) or app.has_permission('users.manage'));

-- Allow any active org member to see fellow member names/personas (for OBO, Solicitor, Handover pickers),
-- while keeping email/contact restricted to users.manage / money.read_all / self.
drop policy if exists memberships_read on public.organisation_memberships;
create policy memberships_read on public.organisation_memberships for select to authenticated
  using (user_id = (select auth.uid())
         or (organisation_id = app.active_org() and app.is_active_user()));

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid())
         or ((app.has_permission('users.manage') or app.has_permission('money.read_all')
              or app.has_permission('volunteer.activity_read'))
             and exists (select 1 from public.organisation_memberships m
                         where m.user_id = profiles.id and m.organisation_id = app.active_org())));

-- Safe member directory for pickers (OBO Created For, Solicitor, Cash Handover) without exposing email/phone.
create function public.org_members_directory()
returns table (user_id uuid, full_name text, persona text, is_primary_treasurer boolean, designation text, status text)
language sql stable security definer set search_path = '' as $$
  select m.user_id, coalesce(nullif(p.full_name, ''), 'Member') as full_name,
         m.persona, m.is_primary_treasurer, m.designation, m.status
  from public.organisation_memberships m
  join public.profiles p on p.id = m.user_id
  where m.organisation_id = app.active_org()
    and app.is_active_user()
  order by full_name;
$$;

revoke all on function
  public.my_persona(),
  public.org_members_directory(),
  public.transfer_primary_treasurer(uuid, text),
  public.set_member_persona(uuid, text, text, text),
  public.set_member_status(uuid, text, text),
  public.list_joinable_organisations(),
  public.my_access_requests(),
  public.request_organisation_access(uuid, text, text),
  public.decide_access_request(uuid, boolean, text, uuid[], text, text)
from public, anon;

grant execute on function
  public.my_persona(),
  public.org_members_directory(),
  public.transfer_primary_treasurer(uuid, text),
  public.set_member_persona(uuid, text, text, text),
  public.set_member_status(uuid, text, text),
  public.list_joinable_organisations(),
  public.my_access_requests(),
  public.request_organisation_access(uuid, text, text),
  public.decide_access_request(uuid, boolean, text, uuid[], text, text)
to authenticated;
