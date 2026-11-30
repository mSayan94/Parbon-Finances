-- Access: permissions catalogue (fixed, in code), roles + role_permissions (data),
-- profiles, user_roles (history) and settings.

create table public.permissions (
  code        text primary key,
  description text not null
);

-- The catalogue is fixed in code: functions and policies check these codes.
insert into public.permissions (code, description) values
  ('donor.read',      'See the donor list'),
  ('donor.write',     'Add or edit donors'),
  ('vendor.write',    'Add or edit vendors'),
  ('donation.record', 'Record a donation payment (pending verification)'),
  ('donation.verify', 'Verify or reject a donation payment (not your own)'),
  ('donation.void',   'Void a verified donation payment'),
  ('expense.submit',  'Submit an expense'),
  ('expense.approve', 'Approve or reject an expense (not your own)'),
  ('expense.pay',     'Pay / post an expense'),
  ('expense.void',    'Void an expense payment or cancel any expense'),
  ('proof.upload',    'Attach receipts and screenshots'),
  ('budget.manage',   'Set budget lines'),
  ('budget.approve',  'Approve budget lines (not your own)'),
  ('money.read_all',  'See every donation, expense and ledger entry'),
  ('totals.read',     'See dashboard totals'),
  ('audit.read',      'Read the audit log'),
  ('integrity.read',  'Read integrity checks'),
  ('users.manage',    'Invite users, grant and revoke roles, edit role permissions'),
  ('settings.manage', 'Change settings'),
  ('lookups.manage',  'Change lookup lists (modes, categories, accounts, ...)'),
  ('year.manage',     'Open a year, set opening balances'),
  ('year.close',      'Close a year'),
  ('year.reopen',     'Reopen a closed year');

create table public.roles (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  description     text,
  is_system_admin boolean not null default false,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);
create unique index roles_name_uq on public.roles (lower(name));

create table public.role_permissions (
  role_id         uuid not null references public.roles (id),
  permission_code text not null references public.permissions (code),
  primary key (role_id, permission_code)
);

create table public.profiles (
  id         uuid primary key references auth.users (id),
  full_name  text not null default '',
  phone      text,
  status     text not null default 'active' check (status in ('active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_roles (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id),
  role_id       uuid not null references public.roles (id),
  granted_by    uuid references public.profiles (id),
  granted_at    timestamptz not null default now(),
  revoked_at    timestamptz,
  revoked_by    uuid references public.profiles (id),
  revoke_reason text
);
create unique index user_roles_active_uq on public.user_roles (user_id, role_id) where revoked_at is null;
create index user_roles_user_idx on public.user_roles (user_id) where revoked_at is null;

create table public.settings (
  key         text primary key,
  value       jsonb not null,
  description text,
  is_public   boolean not null default false,   -- readable before sign-in (branding only)
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);

-- A profile row for every auth user.
create function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- ---------------------------------------------------------------- permission checks
-- Permissions are looked up in tables on every call (never from JWT claims), so a
-- revoked role stops working immediately.
create function app.has_permission(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id and r.is_active
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.profiles p on p.id = ur.user_id and p.status = 'active'
    where ur.user_id = (select auth.uid())
      and ur.revoked_at is null
      and rp.permission_code = p_code
  );
$$;

create function app.is_active_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'active');
$$;

create function app.require_permission(p_code text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_permission(p_code) then
    raise exception 'permission denied: %', p_code using errcode = '42501';
  end if;
end $$;

-- Settings helpers.
create function app.setting(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select value from public.settings where key = p_key;
$$;
create function app.setting_num(p_key text, p_default numeric default null) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::numeric from public.settings where key = p_key), p_default);
$$;
create function app.setting_bool(p_key text, p_default boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::boolean from public.settings where key = p_key), p_default);
$$;
create function app.setting_text(p_key text, p_default text default null) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select value #>> '{}' from public.settings where key = p_key), p_default);
$$;
create function app.local_today() returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select value #>> '{}' from public.settings where key = 'timezone'), 'UTC'))::date;
$$;
