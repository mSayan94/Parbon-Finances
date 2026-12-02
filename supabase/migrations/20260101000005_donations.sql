-- Donations: one pledge per donor per year; payments against it.

create table public.pledges (
  id                uuid primary key default gen_random_uuid(),
  year_id           uuid not null references public.puja_years (id),
  donor_id          uuid not null references public.donors (id),
  donor_category_id uuid not null references public.donor_categories (id),
  committed_amount  numeric(14,2) not null default 0 check (committed_amount >= 0),
  notes             text,
  source            text not null default 'app',
  created_by        uuid default auth.uid(),
  created_at        timestamptz not null default now(),
  unique (year_id, donor_id)
);

create table public.donation_payments (
  id           uuid primary key default gen_random_uuid(),
  doc_no       text not null unique,
  year_id      uuid not null references public.puja_years (id),
  pledge_id    uuid not null references public.pledges (id),
  amount       numeric(14,2) not null check (amount > 0),
  mode_id      uuid not null references public.payment_modes (id),
  account_id   uuid references public.accounts (id),          -- fixed at verification
  received_on  date not null,
  txn_ref      text,
  notes        text,
  status       text not null default 'pending_verification'
               check (status in ('pending_verification', 'verified', 'rejected', 'void')),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  verified_by  uuid,
  verified_at  timestamptz,
  rejected_by  uuid,
  rejected_at  timestamptz,
  reject_reason text,
  voided_by    uuid,
  voided_at    timestamptz,
  void_reason  text,
  source       text not null default 'app',
  needs_review boolean not null default false     -- e.g. legacy backfill rows with a guessed mode
);
create index donation_payments_pledge_idx on public.donation_payments (pledge_id);
create index donation_payments_year_idx on public.donation_payments (year_id, received_on);
