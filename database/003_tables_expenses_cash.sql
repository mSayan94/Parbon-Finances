-- =============================================================================
-- Parbon v1 / 003_tables_expenses_cash.sql
-- Tables 13-16: reimbursement requests, paid expenses, transfers, starting balances.
-- Correction fields shared by financial rows:
--   entry_kind (original|reversal|replacement), reverses_id?, replaces_id?, operation_id
-- Amounts on correction rows are positive; the sign comes from entry_kind.
-- =============================================================================
begin;

-- 13. reimbursement_requests (settlement FK added after paid_expenses exists) ------
create table parbon.reimbursement_requests (
  id                            uuid primary key default gen_random_uuid(),
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now(),
  created_by_user_id            uuid not null references parbon.app_users (id) on delete restrict,
  submitted_by_user_id          uuid not null references parbon.app_users (id) on delete restrict,
  vendor_contact_id             uuid not null references parbon.contacts (id) on delete restrict,
  budget_child_category_id      uuid not null references parbon.budget_child_categories (id) on delete restrict,
  bill_date                     date not null,
  claimed_amount_paise          bigint not null check (claimed_amount_paise > 0),
  comments                      text,
  status                        parbon.claim_status not null default 'submitted',
  current_settlement_expense_id uuid,
  constraint reimbursement_settled_link_ck
    check ((status = 'settled') = (current_settlement_expense_id is not null))
);

-- 14. paid_expenses -------------------------------------------------------------------
create table parbon.paid_expenses (
  id                       uuid primary key default gen_random_uuid(),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  created_by_user_id       uuid not null references parbon.app_users (id) on delete restrict,
  budget_child_category_id uuid not null references parbon.budget_child_categories (id) on delete restrict,
  vendor_contact_id        uuid not null references parbon.contacts (id) on delete restrict,
  reimbursement_request_id uuid references parbon.reimbursement_requests (id) on delete restrict,
  amount_paise             bigint not null check (amount_paise > 0),
  paid_on                  date not null,
  funding_source           parbon.funding_source not null,
  payment_method           parbon.payment_method,
  cash_holder_user_id      uuid references parbon.app_users (id) on delete restrict,
  status                   parbon.record_status not null,
  verified_at              timestamptz,
  verified_by_user_id      uuid references parbon.app_users (id) on delete restrict,
  payment_reference        text,
  payment_reference_norm   text generated always as (parbon.norm_ref(payment_reference)) stored,
  comments                 text,
  evidence_exception_reason text check (evidence_exception_reason is null or btrim(evidence_exception_reason) <> ''),
  entry_kind               parbon.entry_kind not null default 'original',
  reverses_id              uuid references parbon.paid_expenses (id) on delete restrict,
  replaces_id              uuid references parbon.paid_expenses (id) on delete restrict,
  operation_id             uuid not null,
  constraint paid_expenses_correction_ck check (
    (entry_kind = 'original'    and reverses_id is null     and replaces_id is null) or
    (entry_kind = 'reversal'    and reverses_id is not null and replaces_id is null) or
    (entry_kind = 'replacement' and replaces_id is not null and reverses_id is null)),
  constraint paid_expenses_funding_ck check (
    (funding_source = 'committee_bank'  and cash_holder_user_id is null and payment_method in ('upi','bank_transfer')) or
    (funding_source in ('treasurer_cash','volunteer_cash') and cash_holder_user_id is not null and payment_method = 'cash') or
    (funding_source in ('donor_direct','sponsor_direct') and cash_holder_user_id is null)),
  -- A vendor-funded expense can never also settle a reimbursement.
  constraint paid_expenses_direct_not_reimbursement_ck
    check (funding_source not in ('donor_direct','sponsor_direct') or reimbursement_request_id is null),
  constraint paid_expenses_posted_ck
    check (status <> 'posted' or verified_at is not null)
);

alter table parbon.reimbursement_requests
  add constraint reimbursement_current_settlement_fk
  foreign key (current_settlement_expense_id) references parbon.paid_expenses (id) on delete restrict;

-- 15. money_transfers --------------------------------------------------------------------
create table parbon.money_transfers (
  id                        uuid primary key default gen_random_uuid(),
  created_at                timestamptz not null default now(),
  created_by_user_id        uuid not null references parbon.app_users (id) on delete restrict,
  event_id                  uuid not null references parbon.events (id) on delete restrict,
  transfer_on               date not null,
  transfer_kind             parbon.transfer_kind not null,
  amount_paise              bigint not null check (amount_paise > 0),
  from_cash_holder_user_id  uuid not null references parbon.app_users (id) on delete restrict,
  to_cash_holder_user_id    uuid references parbon.app_users (id) on delete restrict,
  payment_reference         text,
  payment_reference_norm    text generated always as (parbon.norm_ref(payment_reference)) stored,
  entry_kind                parbon.entry_kind not null default 'original',
  reverses_id               uuid references parbon.money_transfers (id) on delete restrict,
  replaces_id               uuid references parbon.money_transfers (id) on delete restrict,
  operation_id              uuid not null,
  constraint money_transfers_correction_ck check (
    (entry_kind = 'original'    and reverses_id is null     and replaces_id is null) or
    (entry_kind = 'reversal'    and reverses_id is not null and replaces_id is null) or
    (entry_kind = 'replacement' and replaces_id is not null and reverses_id is null)),
  constraint money_transfers_holder_ck check (
    (transfer_kind = 'cash_handover' and to_cash_holder_user_id is not null
                                     and to_cash_holder_user_id <> from_cash_holder_user_id) or
    (transfer_kind in ('upi_handover','bank_deposit') and to_cash_holder_user_id is null))
);

-- 16. starting_balances (one Bank row and one Cash row, created together once) -------
create table parbon.starting_balances (
  id                   uuid primary key default gen_random_uuid(),
  created_at           timestamptz not null default now(),
  created_by_user_id   uuid not null references parbon.app_users (id) on delete restrict,
  balance_kind         parbon.balance_kind not null,
  amount_paise         bigint not null check (amount_paise >= 0),
  effective_on         date not null,
  cash_holder_user_id  uuid references parbon.app_users (id) on delete restrict,
  operation_id         uuid not null,
  constraint starting_balances_kind_uq unique (balance_kind),
  constraint starting_balances_holder_ck check (
    (balance_kind = 'cash' and cash_holder_user_id is not null) or
    (balance_kind = 'bank' and cash_holder_user_id is null))
);

commit;
