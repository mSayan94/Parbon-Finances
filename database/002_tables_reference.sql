-- =============================================================================
-- Parbon v1 / 002_tables_reference.sql
-- Tables 1-8: settings, users, years, contacts, events, devices, budget categories.
-- Money = integer paise (bigint). Business dates = date. Instants = timestamptz (UTC).
-- =============================================================================
begin;

-- 1. app_settings ------------------------------------------------------------
create table parbon.app_settings (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  setting_key   text not null,
  setting_value text not null,
  constraint app_settings_key_uq unique (setting_key)
);

-- 4. contacts (created before app_users; created_by FK added below) ---------
create table parbon.contacts (
  id                 uuid primary key default gen_random_uuid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  created_by_user_id uuid,
  display_name       text not null check (btrim(display_name) <> ''),
  contact_kind       parbon.contact_kind not null default 'person',
  email              text,
  phone              text,
  is_active          boolean not null default true
);

-- 2. app_users ----------------------------------------------------------------
create table parbon.app_users (
  id                 uuid primary key default gen_random_uuid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  created_by_user_id uuid references parbon.app_users (id) on delete restrict,
  auth_subject       text not null check (btrim(auth_subject) <> ''),
  contact_id         uuid not null references parbon.contacts (id) on delete restrict,
  role               parbon.user_role not null,
  is_main_treasurer  boolean not null default false,
  is_active          boolean not null default true,
  constraint app_users_auth_subject_uq unique (auth_subject),
  constraint app_users_contact_uq      unique (contact_id),
  constraint app_users_main_is_active_treasurer
    check (not is_main_treasurer or (role = 'treasurer_admin' and is_active))
);

alter table parbon.contacts
  add constraint contacts_created_by_fk
  foreign key (created_by_user_id) references parbon.app_users (id) on delete restrict;

-- 3. financial_years ------------------------------------------------------------
create table parbon.financial_years (
  id                 uuid primary key default gen_random_uuid(),
  created_at         timestamptz not null default now(),
  created_by_user_id uuid references parbon.app_users (id) on delete restrict,
  year_number        integer not null check (year_number between 2000 and 2999),
  starts_on          date generated always as (make_date(year_number, 1, 1))  stored,
  ends_on            date generated always as (make_date(year_number, 12, 31)) stored,
  constraint financial_years_year_uq unique (year_number)
);

-- 5. events -----------------------------------------------------------------------
create table parbon.events (
  id                    uuid primary key default gen_random_uuid(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by_user_id    uuid references parbon.app_users (id) on delete restrict,
  financial_year_id     uuid not null references parbon.financial_years (id) on delete restrict,
  name                  text not null check (btrim(name) <> ''),
  name_normalized       text generated always as (parbon.norm(name)) stored,
  status                parbon.event_status not null default 'draft',
  starts_on             date,
  activated_at          timestamptz,
  closed_at             timestamptz,
  closed_by_user_id     uuid references parbon.app_users (id) on delete restrict,
  copied_from_event_id  uuid references parbon.events (id) on delete restrict,
  constraint events_name_per_year_uq unique (financial_year_id, name_normalized),
  constraint events_lifecycle_ck check (
    (status = 'draft'  and activated_at is null and closed_at is null and closed_by_user_id is null) or
    (status = 'active' and activated_at is not null and closed_at is null and closed_by_user_id is null) or
    (status = 'closed' and activated_at is not null and closed_at is not null and closed_by_user_id is not null)
  )
);
-- Only one active event at a time.
create unique index events_one_active_uq on parbon.events ((true)) where status = 'active';

-- 6. notification_devices (service-only access) -------------------------------------
create table parbon.notification_devices (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  user_id      uuid not null references parbon.app_users (id) on delete restrict,
  endpoint     text not null check (btrim(endpoint) <> ''),
  public_key   text not null,
  auth_secret  text not null,
  last_seen_at timestamptz,
  disabled_at  timestamptz,
  constraint notification_devices_endpoint_uq unique (endpoint)
);

-- 7. budget_parent_categories ---------------------------------------------------------
create table parbon.budget_parent_categories (
  id                 uuid primary key default gen_random_uuid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  created_by_user_id uuid references parbon.app_users (id) on delete restrict,
  event_id           uuid not null references parbon.events (id) on delete restrict,
  name               text not null check (btrim(name) <> ''),
  name_normalized    text generated always as (parbon.norm(name)) stored,
  constraint budget_parent_name_uq unique (event_id, name_normalized)
);

-- 8. budget_child_categories (parent supplies the event) ------------------------------
-- planned_amount_paise: NULL = no allocation, 0 = explicit zero.
create table parbon.budget_child_categories (
  id                  uuid primary key default gen_random_uuid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by_user_id  uuid references parbon.app_users (id) on delete restrict,
  parent_category_id  uuid not null references parbon.budget_parent_categories (id) on delete restrict,
  name                text not null check (btrim(name) <> ''),
  name_normalized     text generated always as (parbon.norm(name)) stored,
  planned_amount_paise bigint check (planned_amount_paise is null or planned_amount_paise >= 0),
  constraint budget_child_name_uq unique (parent_category_id, name_normalized)
);

commit;
