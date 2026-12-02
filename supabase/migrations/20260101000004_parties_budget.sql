-- Parties and budget.

create table public.donors (
  id                uuid primary key default gen_random_uuid(),
  full_name         text not null check (btrim(full_name) <> ''),
  name_norm         text generated always as (lower(regexp_replace(btrim(full_name), '\s+', ' ', 'g'))) stored,
  donor_category_id uuid references public.donor_categories (id),   -- default; pledges carry the per-year one
  block             text,
  flat              text,
  phone             text,
  email             text,
  is_active         boolean not null default true,
  source            text not null default 'app',
  created_by        uuid default auth.uid(),
  created_at        timestamptz not null default now()
);
-- The same person is one row: normalised name + block + flat.
create unique index donors_identity_uq on public.donors
  (name_norm, (lower(btrim(coalesce(block, '')))), (lower(btrim(coalesce(flat, '')))));

create table public.vendors (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (btrim(name) <> ''),
  phone      text,
  is_active  boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index vendors_name_uq on public.vendors (lower(btrim(name)));

-- Versioned: a change inserts a new version and retires the old one.
create table public.budget_lines (
  id               uuid primary key default gen_random_uuid(),
  year_id          uuid not null references public.puja_years (id),
  category_id      uuid not null references public.expense_categories (id),
  budget_amount    numeric(14,2) not null check (budget_amount >= 0),
  market_quotation numeric(14,2) check (market_quotation is null or market_quotation >= 0),
  notes            text,
  version          int not null default 1,
  is_current       boolean not null default true,
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  approved_by      uuid,
  approved_at      timestamptz
);
create unique index budget_lines_current_uq on public.budget_lines (year_id, category_id) where is_current;
