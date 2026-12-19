-- =============================================================================
-- Parbon v1 / 005_tables_files_history.sql
-- Tables 17-18: supporting files and append-only change history.
-- =============================================================================
begin;

-- 17. supporting_files --------------------------------------------------------------------
-- storage_key points at a PRIVATE object; never expose a permanent public URL.
create table parbon.supporting_files (
  id                        uuid primary key default gen_random_uuid(),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  created_by_user_id        uuid not null references parbon.app_users (id) on delete restrict,
  storage_key               text not null check (btrim(storage_key) <> ''),
  original_filename         text not null check (btrim(original_filename) <> ''),
  mime_type                 text not null,
  size_bytes                bigint not null check (size_bytes > 0),
  file_kind                 parbon.file_kind not null,
  reimbursement_request_id  uuid references parbon.reimbursement_requests (id) on delete restrict,
  paid_expense_id           uuid references parbon.paid_expenses (id) on delete restrict,
  donation_payment_id       uuid references parbon.donation_payments (id) on delete restrict,
  sponsorship_payment_id    uuid references parbon.sponsorship_payments (id) on delete restrict,
  money_transfer_id         uuid references parbon.money_transfers (id) on delete restrict,
  is_current                boolean not null default true,
  constraint supporting_files_storage_key_uq unique (storage_key),
  constraint supporting_files_one_owner_ck check (
    num_nonnulls(reimbursement_request_id, paid_expense_id, donation_payment_id,
                 sponsorship_payment_id, money_transfer_id) = 1),
  constraint supporting_files_bill_owner_ck check (file_kind <> 'bill' or reimbursement_request_id is not null or paid_expense_id is not null)
);

-- 18. change_history (append-only) -----------------------------------------------------------
-- The command row carries request_key (unique). Detail rows share operation_id and have no key.
create table parbon.change_history (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  operation_id   uuid not null,
  request_key    text,
  action         text not null,
  entity_kind    text not null,
  entity_id      uuid,
  actor_kind     parbon.actor_kind not null default 'user',
  actor_user_id  uuid references parbon.app_users (id) on delete restrict,
  changed_at     timestamptz not null default clock_timestamp(),
  reason         text,
  before_data    jsonb,
  after_data     jsonb,
  constraint change_history_request_key_uq unique (request_key),
  constraint change_history_actor_ck check (actor_kind = 'system' or actor_user_id is not null)
);

commit;
