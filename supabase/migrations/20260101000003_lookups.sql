-- Lookup tables: admin-managed reference data. Deactivate, never delete.
-- Nothing here is an enum or a CHECK list of business values.

create table public.accounts (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  type       text not null check (type in ('bank', 'cash', 'pass_through')),
  is_active  boolean not null default true,
  sort_order int not null default 100,
  created_at timestamptz not null default now()
);
create unique index accounts_name_uq on public.accounts (lower(name));

create table public.puja_years (
  id         uuid primary key default gen_random_uuid(),
  label      text not null,
  start_date date not null,
  end_date   date not null,
  status     text not null default 'open' check (status in ('open', 'closed')),
  closed_at  timestamptz,
  closed_by  uuid,
  close_note text,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create unique index puja_years_label_uq on public.puja_years (lower(label));

create table public.donor_categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  color      text,
  sort_order int not null default 100,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index donor_categories_name_uq on public.donor_categories (lower(name));

create table public.payment_modes (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  default_account_id uuid references public.accounts (id),
  requires_proof     boolean not null default false,
  requires_txn_ref   boolean not null default false,
  sort_order         int not null default 100,
  is_active          boolean not null default true,
  created_at         timestamptz not null default now()
);
create unique index payment_modes_name_uq on public.payment_modes (lower(name));

create table public.payment_stages (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  sort_order int not null default 100,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index payment_stages_name_uq on public.payment_stages (lower(name));

create table public.funded_by_types (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  is_donor_funded boolean not null default false,  -- paid by a donor straight to the vendor
  sort_order      int not null default 100,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);
create unique index funded_by_types_name_uq on public.funded_by_types (lower(name));

create table public.expense_categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  sort_order int not null default 100,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index expense_categories_name_uq on public.expense_categories (lower(name));

create table public.proof_kinds (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  sort_order int not null default 100,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index proof_kinds_name_uq on public.proof_kinds (lower(name));

-- Document-number patterns. "kind" is fixed in code (donation, expense); the
-- prefix, padding and per-year reset are the admin's.
create table public.document_kinds (
  kind           text primary key,
  prefix         text not null,
  padding        int not null default 4 check (padding between 1 and 12),
  reset_per_year boolean not null default true
);
