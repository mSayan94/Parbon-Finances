-- Release 1: creating organisations, events and the permission catalogue Nidhi needs.

-- ------------------------------------------------------------------ permissions for Releases 1-3
insert into public.permissions (code, description) values
  ('org.manage',          'Edit the organisation profile and public page settings'),
  ('event.manage',        'Create and edit events and their members'),
  ('fund.manage',         'Create funds and allocate them to events'),
  ('sponsorship.record',  'Record sponsors, commitments and payments'),
  ('sponsorship.verify',  'Verify or reject a sponsorship payment (not your own)'),
  ('sponsorship.void',    'Void a verified sponsorship payment'),
  ('journal.post',        'Post and reverse manual journal entries'),
  ('account.transfer',    'Transfer money between accounts'),
  ('advance.manage',      'Issue and settle volunteer advances'),
  ('reconcile.manage',    'Import bank statements and reconcile'),
  ('policy.manage',       'Edit approval policies'),
  ('report.read',         'Read financial statements'),
  ('report.publish',      'Publish a report snapshot to the public page')
on conflict (code) do nothing;

-- ------------------------------------------------------------------ trusted bypass for platform functions
-- A SECURITY DEFINER function that must write into an organisation the caller is not (yet) a member of
-- (onboarding) sets app.tenant_bypass for its own transaction. API clients cannot set it.
create or replace function app.enforce_tenant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  if auth.uid() is null or coalesce(current_setting('app.tenant_bypass', true), '') = 'on' then return new; end if;
  v_org := app.active_org();
  if v_org is null then raise exception 'no active organisation' using errcode = '42501'; end if;
  if tg_op = 'INSERT' then
    if new.organisation_id is distinct from v_org then
      raise exception 'row belongs to another organisation' using errcode = '42501';
    end if;
  else
    if old.organisation_id is distinct from v_org or new.organisation_id is distinct from old.organisation_id then
      raise exception 'row belongs to another organisation' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- Audit rows take the organisation of the row they describe (falling back to the caller's).
create or replace function app.write_audit(
  p_action text, p_table text, p_record text, p_old jsonb, p_new jsonb, p_changed text[], p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_id bigint; v_at timestamptz := clock_timestamp(); v_uid uuid := auth.uid();
  v_roles text[]; v_hdr jsonb; v_req text; v_ip text; v_ua text; v_org uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('audit_log.chain', 0));
  select row_hash into v_prev from public.audit_log order by id desc limit 1;
  v_prev := coalesce(v_prev, 'GENESIS');
  v_id := nextval('public.audit_log_id_seq');
  begin
    v_org := coalesce(nullif(p_new ->> 'organisation_id', '')::uuid, nullif(p_old ->> 'organisation_id', '')::uuid, app.active_org());
  exception when others then v_org := app.active_org();
  end;

  select array_agg(r.name order by r.name) into v_roles
  from public.user_roles ur join public.roles r on r.id = ur.role_id
  where ur.user_id = v_uid and ur.revoked_at is null;

  begin
    v_hdr := nullif(current_setting('request.headers', true), '')::jsonb;
    v_req := v_hdr ->> 'x-request-id';
    v_ip  := btrim(split_part(coalesce(v_hdr ->> 'x-forwarded-for', ''), ',', 1));
    v_ua  := v_hdr ->> 'user-agent';
  exception when others then null;
  end;

  insert into public.audit_log
    (id, occurred_at, actor_user_id, actor_roles, action, table_name, record_id, old_data, new_data,
     changed_fields, reason, request_id, ip, user_agent, prev_hash, row_hash, organisation_id)
  values
    (v_id, v_at, v_uid, v_roles, p_action, p_table, p_record, p_old, p_new, p_changed,
     nullif(p_reason, ''), v_req, nullif(v_ip, ''), v_ua, v_prev,
     app.audit_row_hash(v_prev, v_id, v_at, v_uid, v_roles, p_action, p_table, p_record, p_old, p_new, p_changed, nullif(p_reason, '')),
     v_org);
end $$;

-- ------------------------------------------------------------------ events
create table public.event_types (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  name            text not null check (btrim(name) <> ''),
  sort_order      int not null default 100,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);
create unique index event_types_name_uq on public.event_types (organisation_id, lower(name));

create table public.events (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  year_id         uuid not null references public.puja_years (id),
  event_type_id   uuid references public.event_types (id),
  name            text not null check (btrim(name) <> ''),
  description     text,
  starts_on       date,
  ends_on         date,
  coordinator_id  uuid references public.profiles (id),
  status          text not null default 'planned' check (status in ('planned', 'active', 'completed', 'cancelled')),
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_by      uuid,
  updated_at      timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create unique index events_name_uq on public.events (organisation_id, year_id, lower(name));
create index events_year_idx on public.events (year_id);

create table public.event_members (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  event_id        uuid not null references public.events (id),
  user_id         uuid not null references public.profiles (id),
  role_label      text,
  created_at      timestamptz not null default now(),
  unique (event_id, user_id)
);

do $$
declare t text;
begin
  foreach t in array array['event_types', 'events', 'event_members'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (organisation_id = app.active_org()) with check (organisation_id = app.active_org())', t);
    execute format('create policy %I on public.%I for select to authenticated using (app.is_active_user())', t || '_read', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (app.has_permission(''event.manage''))', t || '_ins', t);
    execute format('create policy %I on public.%I for update to authenticated using (app.has_permission(''event.manage'')) with check (app.has_permission(''event.manage''))', t || '_upd', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function app.enforce_tenant()', t || '_tenant', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_trigger()', t || '_audit', t);
  end loop;
end $$;
revoke update on public.event_members from authenticated;
create trigger events_same_org before insert or update on public.events for each row execute function app.check_same_org('year_id:puja_years', 'event_type_id:event_types');
create trigger event_members_same_org before insert or update on public.event_members for each row execute function app.check_same_org('event_id:events');
create function app.touch_event() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
create trigger events_touch before update on public.events for each row execute function app.touch_event();
-- Events are never deleted: they carry money history.
create trigger events_no_delete before delete on public.events for each row execute function app.forbid_change();

-- ------------------------------------------------------------------ creating an organisation
-- Platform-admin only. Copies roles, permissions, settings and lookups (never data) from a template
-- organisation, then invites the first admin by email. Platform admins get no access to the new
-- organisation's money: they hold no membership there.
create function public.create_organisation(p_name text, p_slug text, p_admin_email text, p_template uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_tpl uuid := p_template; v_email text := lower(btrim(coalesce(p_admin_email, '')));
  v_admin_role uuid;
begin
  if not app.is_platform_admin() then raise exception 'permission denied: platform admin only' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_name, '')), '') is null then raise exception 'a name is required'; end if;
  if position('@' in v_email) < 2 then raise exception 'a valid admin email is required'; end if;
  if v_tpl is null then select id into v_tpl from public.organisations order by created_at limit 1; end if;
  if not exists (select 1 from public.organisations where id = v_tpl) then raise exception 'unknown template organisation'; end if;

  perform set_config('app.tenant_bypass', 'on', true);
  perform app.audit_ctx('create_organisation', null);

  insert into public.organisations (name, slug, timezone, currency_code, created_by)
  select btrim(p_name), lower(btrim(p_slug)), timezone, currency_code, auth.uid() from public.organisations where id = v_tpl
  returning id into v_org;

  -- settings (the organisation's own name replaces the template's)
  insert into public.settings (organisation_id, key, value, description, is_public)
  select v_org, key, value, description, is_public from public.settings
   where organisation_id = v_tpl and key not like 'org.%';
  insert into public.settings (organisation_id, key, value, description, is_public)
  values (v_org, 'org.name', to_jsonb(btrim(p_name)), 'Organisation name', true);

  -- roles and their permissions
  create temporary table _role_map (old_id uuid, new_id uuid) on commit drop;
  with ins as (
    insert into public.roles (organisation_id, name, description, is_system_admin, is_active)
    select v_org, name, description, is_system_admin, is_active from public.roles where organisation_id = v_tpl
    returning id, name)
  insert into _role_map select r.id, i.id from public.roles r join ins i on lower(i.name) = lower(r.name) where r.organisation_id = v_tpl;
  insert into public.role_permissions (role_id, permission_code)
  select m.new_id, rp.permission_code from public.role_permissions rp join _role_map m on m.old_id = rp.role_id;

  -- lookups (accounts first: payment modes point at them)
  create temporary table _acct_map (old_id uuid, new_id uuid) on commit drop;
  with ins as (
    insert into public.accounts (organisation_id, name, type, is_active, sort_order)
    select v_org, name, type, is_active, sort_order from public.accounts where organisation_id = v_tpl returning id, name)
  insert into _acct_map select a.id, i.id from public.accounts a join ins i on lower(i.name) = lower(a.name) where a.organisation_id = v_tpl;
  insert into public.payment_modes (organisation_id, name, default_account_id, requires_proof, requires_txn_ref, sort_order, is_active)
  select v_org, pm.name, am.new_id, pm.requires_proof, pm.requires_txn_ref, pm.sort_order, pm.is_active
  from public.payment_modes pm left join _acct_map am on am.old_id = pm.default_account_id where pm.organisation_id = v_tpl;
  insert into public.donor_categories (organisation_id, name, color, sort_order, is_active)
  select v_org, name, color, sort_order, is_active from public.donor_categories where organisation_id = v_tpl;
  insert into public.payment_stages (organisation_id, name, sort_order, is_active)
  select v_org, name, sort_order, is_active from public.payment_stages where organisation_id = v_tpl;
  insert into public.funded_by_types (organisation_id, name, is_donor_funded, sort_order, is_active)
  select v_org, name, is_donor_funded, sort_order, is_active from public.funded_by_types where organisation_id = v_tpl;
  insert into public.expense_categories (organisation_id, name, sort_order, is_active)
  select v_org, name, sort_order, is_active from public.expense_categories where organisation_id = v_tpl;
  insert into public.proof_kinds (organisation_id, name, sort_order, is_active)
  select v_org, name, sort_order, is_active from public.proof_kinds where organisation_id = v_tpl;
  insert into public.event_types (organisation_id, name, sort_order, is_active)
  select v_org, name, sort_order, is_active from public.event_types where organisation_id = v_tpl;

  -- the first admin signs up with this email and is activated automatically
  select id into v_admin_role from public.roles where organisation_id = v_org and is_system_admin and is_active order by name limit 1;
  if v_admin_role is null then raise exception 'the template organisation has no admin role to copy'; end if;
  insert into public.user_invites (organisation_id, email, role_id, invited_by) values (v_org, v_email, v_admin_role, auth.uid());

  perform set_config('app.tenant_bypass', 'off', true);
  perform app.audit_ctx(null, null);
  return v_org;
end $$;

-- A user who already has an account is added straight away when their email matches.
create function public.add_platform_admin(p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'permission denied: platform admin only' using errcode = '42501'; end if;
  insert into public.platform_admins (user_id, granted_by) values (p_user_id, auth.uid()) on conflict do nothing;
end $$;

revoke all on function public.create_organisation(text, text, text, uuid), public.add_platform_admin(uuid) from public, anon;
grant execute on function public.create_organisation(text, text, text, uuid), public.add_platform_admin(uuid) to authenticated;
