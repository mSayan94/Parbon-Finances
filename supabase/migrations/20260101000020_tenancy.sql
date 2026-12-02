-- Release 1: multi-tenancy (Nidhi). Retrofit of the single-organisation schema.
--
-- Model: organisations -> organisation_memberships -> (org-scoped) roles -> permissions.
-- The caller picks the organisation with the `x-organisation-id` request header. The database
-- never trusts it on its own: app.active_org() accepts it only when the signed-in user has an
-- ACTIVE membership of that organisation. With no header, a user who belongs to exactly one
-- organisation gets that one. Anything else resolves to NULL, which matches no rows (deny).
--
-- Every tenant table gets organisation_id. A RESTRICTIVE row-level policy (ANDed with the
-- existing permission policies) and a guard trigger enforce it, including inside the
-- SECURITY DEFINER workflow functions, which bypass RLS.

-- ------------------------------------------------------------------ organisations
create table public.organisations (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (btrim(name) <> ''),
  slug           text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description    text,
  address        text,
  city           text,
  state          text,
  country        text,
  contact_email  text,
  contact_phone  text,
  website        text,
  logo_path      text,
  branding       jsonb not null default '{}'::jsonb,
  timezone       text,
  currency_code  text,
  status         text not null default 'active' check (status in ('active', 'suspended', 'archived')),
  is_public      boolean not null default false,   -- public transparency page switched on
  created_at     timestamptz not null default now(),
  created_by     uuid,
  updated_at     timestamptz not null default now(),
  updated_by     uuid
);
create unique index organisations_slug_uq on public.organisations (lower(slug));

create table public.organisation_memberships (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id),
  user_id         uuid not null references public.profiles (id),
  status          text not null default 'active' check (status in ('active', 'inactive')),
  joined_at       timestamptz not null default now(),
  ended_at        timestamptz,
  created_by      uuid,
  updated_at      timestamptz not null default now(),
  unique (organisation_id, user_id)
);
create index organisation_memberships_user_idx on public.organisation_memberships (user_id) where status = 'active';

-- Platform-level administrators (organisation onboarding). They get NO automatic access to any
-- organisation's money: they hold no membership unless an organisation invites them.
create table public.platform_admins (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null unique references public.profiles (id),
  granted_at timestamptz not null default now(),
  granted_by uuid
);

-- The organisation that already exists in this database (the one the data was imported for).
-- Its name comes from the existing setting, not from a literal here.
do $$
declare v_name text; v_slug text; v_id uuid;
begin
  select coalesce(nullif(btrim(value #>> '{}'), ''), 'organisation') into v_name from public.settings where key = 'org.name';
  v_name := coalesce(v_name, 'organisation');
  v_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  if v_slug = '' then v_slug := 'organisation'; end if;
  insert into public.organisations (name, slug, timezone, currency_code)
  values (v_name, v_slug,
          (select value #>> '{}' from public.settings where key = 'timezone'),
          (select value #>> '{}' from public.settings where key = 'currency.code'))
  returning id into v_id;
  perform set_config('app.default_org', v_id::text, false);
end $$;

-- ------------------------------------------------------------------ resolving the active organisation
create function app.active_org() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_hdr text; v_org uuid; v_n int;
begin
  begin
    v_hdr := nullif(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-organisation-id', '');
    if v_hdr is not null then v_org := v_hdr::uuid; end if;
  exception when others then
    return null;                                   -- malformed header: deny
  end;

  if v_uid is null then
    -- Anonymous or tooling. Tooling (psql, imports) may pin an organisation with the app.org_id setting;
    -- API clients cannot set that. Otherwise the header, otherwise the only active organisation.
    begin v_org := coalesce(nullif(current_setting('app.org_id', true), '')::uuid, v_org); exception when others then null; end;
    if v_org is not null then
      return (select id from public.organisations where id = v_org and status = 'active');
    end if;
    select count(*) into v_n from public.organisations where status = 'active';
    if v_n = 1 then return (select id from public.organisations where status = 'active'); end if;
    return null;
  end if;

  if v_org is not null then
    return (select m.organisation_id from public.organisation_memberships m
            join public.organisations o on o.id = m.organisation_id and o.status = 'active'
            where m.user_id = v_uid and m.organisation_id = v_org and m.status = 'active');
  end if;
  select count(*) into v_n from public.organisation_memberships m
    join public.organisations o on o.id = m.organisation_id and o.status = 'active'
   where m.user_id = v_uid and m.status = 'active';
  if v_n = 1 then
    return (select m.organisation_id from public.organisation_memberships m
            join public.organisations o on o.id = m.organisation_id and o.status = 'active'
            where m.user_id = v_uid and m.status = 'active');
  end if;
  return null;
end $$;

create function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins pa join public.profiles p on p.id = pa.user_id and p.status = 'active'
                 where pa.user_id = (select auth.uid()));
$$;

-- ------------------------------------------------------------------ add organisation_id everywhere
do $$
declare t text; v_org uuid := current_setting('app.default_org')::uuid;
begin
  foreach t in array array[
    'roles', 'user_roles', 'user_invites', 'settings', 'accounts', 'puja_years', 'donor_categories', 'payment_modes',
    'payment_stages', 'funded_by_types', 'expense_categories', 'proof_kinds', 'donors', 'vendors', 'budget_lines',
    'pledges', 'donation_payments', 'expenses', 'expense_approvals', 'expense_payments', 'attachments',
    'ledger_entries', 'document_sequences', 'audit_log']
  loop
    -- A constant default back-fills existing rows without firing any trigger (the audit chain stays intact).
    execute format('alter table public.%I add column organisation_id uuid not null default %L references public.organisations (id)', t, v_org);
    execute format('create index %I on public.%I (organisation_id)', t || '_org_idx', t);
  end loop;
end $$;

-- New rows take the caller's organisation. (user_roles/user_invites take it from the role instead.)
do $$
declare t text;
begin
  foreach t in array array[
    'roles', 'settings', 'accounts', 'puja_years', 'donor_categories', 'payment_modes', 'payment_stages',
    'funded_by_types', 'expense_categories', 'proof_kinds', 'donors', 'vendors', 'budget_lines', 'pledges',
    'donation_payments', 'expenses', 'expense_approvals', 'expense_payments', 'attachments', 'ledger_entries',
    'document_sequences']
  loop
    execute format('alter table public.%I alter column organisation_id set default app.active_org()', t);
  end loop;
end $$;
alter table public.user_roles    alter column organisation_id drop default;
alter table public.user_invites  alter column organisation_id drop default;
-- Platform-level audit events (organisation onboarding) have no organisation.
alter table public.audit_log alter column organisation_id drop not null;
alter table public.audit_log alter column organisation_id set default app.active_org();

-- Members: everyone who already holds a role becomes a member of the existing organisation.
insert into public.organisation_memberships (organisation_id, user_id, status)
select distinct organisation_id, user_id, 'active' from public.user_roles where revoked_at is null
on conflict do nothing;

-- ------------------------------------------------------------------ uniqueness is per organisation now
drop index public.roles_name_uq;               create unique index roles_name_uq on public.roles (organisation_id, lower(name));
drop index public.accounts_name_uq;            create unique index accounts_name_uq on public.accounts (organisation_id, lower(name));
drop index public.puja_years_label_uq;         create unique index puja_years_label_uq on public.puja_years (organisation_id, lower(label));
drop index public.donor_categories_name_uq;    create unique index donor_categories_name_uq on public.donor_categories (organisation_id, lower(name));
drop index public.payment_modes_name_uq;       create unique index payment_modes_name_uq on public.payment_modes (organisation_id, lower(name));
drop index public.payment_stages_name_uq;      create unique index payment_stages_name_uq on public.payment_stages (organisation_id, lower(name));
drop index public.funded_by_types_name_uq;     create unique index funded_by_types_name_uq on public.funded_by_types (organisation_id, lower(name));
drop index public.expense_categories_name_uq;  create unique index expense_categories_name_uq on public.expense_categories (organisation_id, lower(name));
drop index public.proof_kinds_name_uq;         create unique index proof_kinds_name_uq on public.proof_kinds (organisation_id, lower(name));
drop index public.vendors_name_uq;             create unique index vendors_name_uq on public.vendors (organisation_id, lower(btrim(name)));
drop index public.donors_identity_uq;
create unique index donors_identity_uq on public.donors
  (organisation_id, name_norm, (lower(btrim(coalesce(block, '')))), (lower(btrim(coalesce(flat, '')))));
drop index public.user_invites_pending_uq;     create unique index user_invites_pending_uq on public.user_invites (organisation_id, email) where status = 'pending';

alter table public.settings drop constraint settings_pkey;
alter table public.settings add primary key (organisation_id, key);
alter table public.donation_payments drop constraint donation_payments_doc_no_key;
alter table public.donation_payments add constraint donation_payments_doc_no_key unique (organisation_id, doc_no);
alter table public.expenses drop constraint expenses_doc_no_key;
alter table public.expenses add constraint expenses_doc_no_key unique (organisation_id, doc_no);
alter table public.document_sequences drop constraint document_sequences_pkey;
alter table public.document_sequences add primary key (organisation_id, kind, scope_key);

-- ------------------------------------------------------------------ helpers that read per-organisation data
create or replace function app.setting(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select value from public.settings where key = p_key and organisation_id = app.active_org();
$$;
create or replace function app.setting_num(p_key text, p_default numeric default null) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::numeric from public.settings where key = p_key and organisation_id = app.active_org()), p_default);
$$;
create or replace function app.setting_bool(p_key text, p_default boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::boolean from public.settings where key = p_key and organisation_id = app.active_org()), p_default);
$$;
create or replace function app.setting_text(p_key text, p_default text default null) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select value #>> '{}' from public.settings where key = p_key and organisation_id = app.active_org()), p_default);
$$;
create or replace function app.local_today() returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select value #>> '{}' from public.settings where key = 'timezone' and organisation_id = app.active_org()), 'UTC'))::date;
$$;

create or replace function app.next_doc_no(p_kind text, p_year_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare k public.document_kinds; v_label text; v_n bigint; v_org uuid := app.active_org();
begin
  select * into k from public.document_kinds where kind = p_kind;
  if not found then raise exception 'unknown document kind %', p_kind; end if;
  select label into v_label from public.puja_years where id = p_year_id and organisation_id = v_org;
  insert into public.document_sequences as ds (organisation_id, kind, scope_key, last_value)
  values (v_org, p_kind, case when k.reset_per_year then p_year_id else '00000000-0000-0000-0000-000000000000'::uuid end, 1)
  on conflict (organisation_id, kind, scope_key) do update set last_value = ds.last_value + 1
  returning last_value into v_n;
  return k.prefix || '-' || case when k.reset_per_year then v_label || '-' else '' end || lpad(v_n::text, k.padding, '0');
end $$;

-- ------------------------------------------------------------------ permissions are per organisation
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
  where ur.user_id = (select auth.uid()) and ur.revoked_at is null;
$$;

-- "At least one admin" is now a per-organisation rule.
drop function app.admin_count(uuid, uuid) cascade;
create function app.admin_count(p_excluding_grant uuid, p_excluding_user uuid, p_org uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(distinct ur.user_id)::int
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id and r.is_system_admin and r.is_active and r.organisation_id = p_org
  join public.profiles p on p.id = ur.user_id and p.status = 'active'
  where ur.revoked_at is null
    and (p_excluding_grant is null or ur.id <> p_excluding_grant)
    and (p_excluding_user is null or ur.user_id <> p_excluding_user);
$$;

create or replace function app.guard_admin_grant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_admin boolean; v_org uuid;
begin
  select is_system_admin, organisation_id into v_admin, v_org from public.roles where id = old.role_id;
  if v_admin and old.revoked_at is null and new.revoked_at is not null
     and app.admin_count(old.id, null, v_org) < 1 then
    raise exception 'cannot revoke the last admin' using errcode = '23514';
  end if;
  return new;
end $$;

create or replace function app.guard_admin_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'active' and new.status <> 'active'
     and exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id and r.is_system_admin
                 where ur.user_id = old.id and ur.revoked_at is null
                   and app.admin_count(null, old.id, r.organisation_id) < 1) then
    raise exception 'cannot disable the last admin' using errcode = '23514';
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ guard triggers
-- A signed-in caller may only insert into, or change, rows of the active organisation. This matters
-- most for the SECURITY DEFINER workflow functions, which bypass RLS and look rows up by id.
create function app.enforce_tenant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  if auth.uid() is null then return new; end if;     -- tooling and system jobs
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

-- A row may only point at rows of its own organisation. Arguments are 'column:table' pairs.
create function app.check_same_org() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a text; v_col text; v_tbl text; v_ref uuid; v_org uuid; v_row jsonb := to_jsonb(new); i int;
begin
  for i in 0 .. tg_nargs - 1 loop
    a := tg_argv[i]; v_col := split_part(a, ':', 1); v_tbl := split_part(a, ':', 2);
    v_ref := nullif(v_row ->> v_col, '')::uuid;
    if v_ref is not null then
      execute format('select organisation_id from public.%I where id = $1', v_tbl) into v_org using v_ref;
      if v_org is distinct from new.organisation_id then
        raise exception '% does not belong to this organisation', v_col using errcode = '23514';
      end if;
    end if;
  end loop;
  return new;
end $$;

-- user_roles and user_invites take their organisation from the role.
create function app.org_from_role() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select organisation_id into new.organisation_id from public.roles where id = new.role_id;
  if new.organisation_id is null then raise exception 'unknown role'; end if;
  return new;
end $$;
create trigger user_roles_org   before insert on public.user_roles   for each row execute function app.org_from_role();
create trigger user_invites_org before insert on public.user_invites for each row execute function app.org_from_role();

-- Holding a role makes you a member.
create function app.ensure_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.organisation_memberships (organisation_id, user_id, status, created_by)
  values (new.organisation_id, new.user_id, 'active', auth.uid())
  on conflict (organisation_id, user_id) do update set status = 'active', ended_at = null, updated_at = now();
  return new;
end $$;
create trigger user_roles_membership after insert on public.user_roles for each row execute function app.ensure_membership();

do $$
declare t text;
begin
  foreach t in array array[
    'roles', 'settings', 'accounts', 'puja_years', 'donor_categories', 'payment_modes', 'payment_stages',
    'funded_by_types', 'expense_categories', 'proof_kinds', 'donors', 'vendors', 'budget_lines', 'pledges',
    'donation_payments', 'expenses', 'expense_approvals', 'expense_payments', 'attachments', 'ledger_entries',
    'user_roles', 'user_invites']
  loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function app.enforce_tenant()', t || '_tenant', t);
  end loop;
end $$;

create trigger payment_modes_same_org before insert or update on public.payment_modes for each row execute function app.check_same_org('default_account_id:accounts');
create trigger donors_same_org before insert or update on public.donors for each row execute function app.check_same_org('donor_category_id:donor_categories');
create trigger budget_lines_same_org before insert or update on public.budget_lines for each row execute function app.check_same_org('year_id:puja_years', 'category_id:expense_categories');
create trigger pledges_same_org before insert or update on public.pledges for each row execute function app.check_same_org('year_id:puja_years', 'donor_id:donors', 'donor_category_id:donor_categories');
create trigger donation_payments_same_org before insert or update on public.donation_payments for each row execute function app.check_same_org('year_id:puja_years', 'pledge_id:pledges', 'mode_id:payment_modes', 'account_id:accounts');
create trigger expenses_same_org before insert or update on public.expenses for each row execute function app.check_same_org('year_id:puja_years', 'category_id:expense_categories', 'vendor_id:vendors');
create trigger expense_approvals_same_org before insert or update on public.expense_approvals for each row execute function app.check_same_org('expense_id:expenses');
create trigger expense_payments_same_org before insert or update on public.expense_payments for each row execute function app.check_same_org('expense_id:expenses', 'year_id:puja_years', 'stage_id:payment_stages', 'mode_id:payment_modes', 'funded_by_id:funded_by_types', 'donor_id:donors', 'account_id:accounts');
create trigger ledger_entries_same_org before insert or update on public.ledger_entries for each row execute function app.check_same_org('year_id:puja_years', 'account_id:accounts');
create trigger attachments_same_org before insert or update on public.attachments for each row execute function app.check_same_org('donation_payment_id:donation_payments', 'expense_id:expenses', 'expense_payment_id:expense_payments', 'kind_id:proof_kinds');
create trigger user_roles_same_org before insert or update on public.user_roles for each row execute function app.check_same_org('role_id:roles');

-- Membership and organisation changes are audited like everything else.
create trigger organisations_audit after insert or update or delete on public.organisations for each row execute function app.audit_trigger();
create trigger organisation_memberships_audit after insert or update or delete on public.organisation_memberships for each row execute function app.audit_trigger();
create trigger platform_admins_audit after insert or update or delete on public.platform_admins for each row execute function app.audit_trigger();

-- ------------------------------------------------------------------ row-level security
alter table public.organisations enable row level security;
alter table public.organisation_memberships enable row level security;
alter table public.platform_admins enable row level security;

-- The restrictive policy is ANDed with every permissive policy already defined.
do $$
declare t text;
begin
  foreach t in array array[
    'roles', 'user_roles', 'user_invites', 'accounts', 'puja_years', 'donor_categories', 'payment_modes',
    'payment_stages', 'funded_by_types', 'expense_categories', 'proof_kinds', 'donors', 'vendors', 'budget_lines',
    'pledges', 'donation_payments', 'expenses', 'expense_approvals', 'expense_payments', 'attachments',
    'ledger_entries', 'audit_log']
  loop
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (organisation_id = app.active_org()) with check (organisation_id = app.active_org())', t);
  end loop;
end $$;
-- Public settings (branding) are readable before sign-in, for the organisation the page names.
create policy tenant_isolation on public.settings as restrictive for all to anon, authenticated
  using (organisation_id = app.active_org()) with check (organisation_id = app.active_org());
create policy tenant_isolation on public.role_permissions as restrictive for all to authenticated
  using (exists (select 1 from public.roles r where r.id = role_id and r.organisation_id = app.active_org()))
  with check (exists (select 1 from public.roles r where r.id = role_id and r.organisation_id = app.active_org()));

-- Organisations: you see the ones you belong to.
create policy organisations_read on public.organisations for select to authenticated
  using (exists (select 1 from public.organisation_memberships m
                 where m.organisation_id = organisations.id and m.user_id = (select auth.uid()) and m.status = 'active'));
create policy organisations_public_read on public.organisations for select to anon using (status = 'active' and is_public);
create policy memberships_read on public.organisation_memberships for select to authenticated
  using (user_id = (select auth.uid())
         or (organisation_id = app.active_org() and (app.has_permission('users.manage') or app.has_permission('money.read_all'))));
create policy platform_admins_read on public.platform_admins for select to authenticated using (user_id = (select auth.uid()));

-- Profiles are global people, but you only see the people of your organisation.
drop policy profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid())
         or ((app.has_permission('users.manage') or app.has_permission('money.read_all'))
             and exists (select 1 from public.organisation_memberships m where m.user_id = profiles.id and m.organisation_id = app.active_org())));

revoke all on public.organisations, public.organisation_memberships, public.platform_admins from public, anon, authenticated;
grant select on public.organisations, public.organisation_memberships, public.platform_admins to authenticated;
grant select on public.organisations to anon;
grant update (name, description, address, city, state, country, contact_email, contact_phone, website, branding, timezone, currency_code, is_public)
  on public.organisations to authenticated;
create policy organisations_update on public.organisations for update to authenticated
  using (id = app.active_org() and app.has_permission('settings.manage'))
  with check (id = app.active_org() and app.has_permission('settings.manage'));

grant usage on schema app to anon;
revoke execute on function app.active_org() from public;
grant execute on function app.active_org(), app.is_platform_admin() to anon, authenticated;
