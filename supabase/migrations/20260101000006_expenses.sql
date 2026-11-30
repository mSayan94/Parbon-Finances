-- Expenses: bill -> approval -> payments.

create table public.expenses (
  id                 uuid primary key default gen_random_uuid(),
  doc_no             text not null unique,
  year_id            uuid not null references public.puja_years (id),
  category_id        uuid not null references public.expense_categories (id),
  vendor_id          uuid references public.vendors (id),
  description        text not null check (btrim(description) <> ''),
  bill_amount        numeric(14,2) not null check (bill_amount > 0),
  invoice_no         text,
  bill_date          date not null,
  status             text not null default 'submitted'
                     check (status in ('draft', 'submitted', 'approved', 'paid', 'rejected', 'cancelled')),
  approvals_required int not null default 0 check (approvals_required >= 0),   -- snapshot at submit
  auto_approved      boolean not null default false,
  unbudgeted         boolean not null default false,
  requested_by       uuid default auth.uid(),
  requested_at       timestamptz not null default now(),
  decision_reason    text,
  source             text not null default 'app'
);
create index expenses_year_idx on public.expenses (year_id, category_id);

create table public.expense_approvals (
  id          uuid primary key default gen_random_uuid(),
  expense_id  uuid not null references public.expenses (id),
  approver_id uuid not null references public.profiles (id),
  decision    text not null check (decision in ('approved', 'rejected')),
  comment     text,
  decided_at  timestamptz not null default now(),
  unique (expense_id, approver_id)
);

create table public.expense_payments (
  id             uuid primary key default gen_random_uuid(),
  expense_id     uuid not null references public.expenses (id),
  year_id        uuid not null references public.puja_years (id),
  stage_id       uuid references public.payment_stages (id),
  amount         numeric(14,2) not null check (amount > 0),
  mode_id        uuid not null references public.payment_modes (id),
  funded_by_id   uuid not null references public.funded_by_types (id),
  donor_id       uuid references public.donors (id),            -- when donor-funded
  account_id     uuid not null references public.accounts (id), -- account used at posting time
  paid_on        date not null,
  txn_ref        text,
  no_bill_reason text,                                           -- flagged in reports
  status         text not null default 'posted' check (status in ('posted', 'void')),
  paid_by        uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  voided_by      uuid,
  voided_at      timestamptz,
  void_reason    text,
  source         text not null default 'app',
  needs_review   boolean not null default false
);
create index expense_payments_expense_idx on public.expense_payments (expense_id);
create index expense_payments_year_idx on public.expense_payments (year_id, paid_on);
