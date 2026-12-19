-- =============================================================================
-- Parbon v1 / 004_tables_receipts.sql
-- Tables 9-12: donation and sponsorship promises and payments.
-- =============================================================================
begin;

-- 9. donation_promises ------------------------------------------------------------------
create table parbon.donation_promises (
  id                      uuid primary key default gen_random_uuid(),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  created_by_user_id      uuid not null references parbon.app_users (id) on delete restrict,
  event_id                uuid not null references parbon.events (id) on delete restrict,
  donor_contact_id        uuid not null references parbon.contacts (id) on delete restrict,
  promised_on             date not null,
  promised_amount_paise   bigint not null check (promised_amount_paise > 0),
  promise_source          parbon.promise_source not null,
  solicitor_user_id       uuid references parbon.app_users (id) on delete restrict,
  cancelled_at            timestamptz,
  cancelled_by_user_id    uuid references parbon.app_users (id) on delete restrict,
  cancellation_reason     text,
  constraint donation_promises_cancel_ck check (
    (cancelled_at is null and cancelled_by_user_id is null and cancellation_reason is null) or
    (cancelled_at is not null and cancellation_reason is not null and btrim(cancellation_reason) <> ''))
);

-- 10. donation_payments ---------------------------------------------------------------------
create table parbon.donation_payments (
  id                        uuid primary key default gen_random_uuid(),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  created_by_user_id        uuid not null references parbon.app_users (id) on delete restrict,
  donation_promise_id       uuid not null references parbon.donation_promises (id) on delete restrict,
  amount_paise              bigint not null check (amount_paise > 0),
  paid_on                   date not null,
  destination               parbon.payment_dest not null,
  payment_method            parbon.payment_method,
  cash_collector_user_id    uuid references parbon.app_users (id) on delete restrict,
  paid_expense_id           uuid references parbon.paid_expenses (id) on delete restrict,
  status                    parbon.record_status not null,
  verified_at               timestamptz,
  verified_by_user_id       uuid references parbon.app_users (id) on delete restrict,
  payment_reference         text,
  payment_reference_norm    text generated always as (parbon.norm_ref(payment_reference)) stored,
  evidence_exception_reason text check (evidence_exception_reason is null or btrim(evidence_exception_reason) <> ''),
  entry_kind                parbon.entry_kind not null default 'original',
  reverses_id               uuid references parbon.donation_payments (id) on delete restrict,
  replaces_id               uuid references parbon.donation_payments (id) on delete restrict,
  operation_id              uuid not null,
  constraint donation_payments_correction_ck check (
    (entry_kind = 'original'    and reverses_id is null     and replaces_id is null) or
    (entry_kind = 'reversal'    and reverses_id is not null and replaces_id is null) or
    (entry_kind = 'replacement' and replaces_id is not null and reverses_id is null)),
  constraint donation_payments_destination_ck check (
    (destination = 'committee' and paid_expense_id is null and payment_method is not null and
       ((payment_method = 'cash' and cash_collector_user_id is not null) or
        (payment_method <> 'cash' and cash_collector_user_id is null))) or
    (destination = 'vendor' and paid_expense_id is not null and cash_collector_user_id is null)),
  constraint donation_payments_posted_ck check (status <> 'posted' or verified_at is not null)
);

-- 11. sponsorship_promises ---------------------------------------------------------------------
create table parbon.sponsorship_promises (
  id                      uuid primary key default gen_random_uuid(),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  created_by_user_id      uuid not null references parbon.app_users (id) on delete restrict,
  event_id                uuid not null references parbon.events (id) on delete restrict,
  sponsor_contact_id      uuid not null references parbon.contacts (id) on delete restrict,
  promised_on             date not null,
  promised_amount_paise   bigint not null check (promised_amount_paise > 0),
  cancelled_at            timestamptz,
  cancelled_by_user_id    uuid references parbon.app_users (id) on delete restrict,
  cancellation_reason     text,
  constraint sponsorship_promises_cancel_ck check (
    (cancelled_at is null and cancelled_by_user_id is null and cancellation_reason is null) or
    (cancelled_at is not null and cancellation_reason is not null and btrim(cancellation_reason) <> ''))
);

-- 12. sponsorship_payments ------------------------------------------------------------------------
create table parbon.sponsorship_payments (
  id                        uuid primary key default gen_random_uuid(),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  created_by_user_id        uuid not null references parbon.app_users (id) on delete restrict,
  event_id                  uuid not null references parbon.events (id) on delete restrict,
  sponsor_contact_id        uuid not null references parbon.contacts (id) on delete restrict,
  sponsorship_promise_id    uuid references parbon.sponsorship_promises (id) on delete restrict,
  amount_paise              bigint not null check (amount_paise > 0),
  paid_on                   date not null,
  destination               parbon.payment_dest not null,
  payment_method            parbon.payment_method,
  cash_collector_user_id    uuid references parbon.app_users (id) on delete restrict,
  paid_expense_id           uuid references parbon.paid_expenses (id) on delete restrict,
  status                    parbon.record_status not null,
  verified_at               timestamptz,
  verified_by_user_id       uuid references parbon.app_users (id) on delete restrict,
  payment_reference         text,
  payment_reference_norm    text generated always as (parbon.norm_ref(payment_reference)) stored,
  evidence_exception_reason text check (evidence_exception_reason is null or btrim(evidence_exception_reason) <> ''),
  entry_kind                parbon.entry_kind not null default 'original',
  reverses_id               uuid references parbon.sponsorship_payments (id) on delete restrict,
  replaces_id               uuid references parbon.sponsorship_payments (id) on delete restrict,
  operation_id              uuid not null,
  constraint sponsorship_payments_correction_ck check (
    (entry_kind = 'original'    and reverses_id is null     and replaces_id is null) or
    (entry_kind = 'reversal'    and reverses_id is not null and replaces_id is null) or
    (entry_kind = 'replacement' and replaces_id is not null and reverses_id is null)),
  constraint sponsorship_payments_destination_ck check (
    (destination = 'committee' and paid_expense_id is null and payment_method is not null and
       ((payment_method = 'cash' and cash_collector_user_id is not null) or
        (payment_method <> 'cash' and cash_collector_user_id is null))) or
    (destination = 'vendor' and paid_expense_id is not null and cash_collector_user_id is null)),
  constraint sponsorship_payments_posted_ck check (status <> 'posted' or verified_at is not null)
);

commit;
