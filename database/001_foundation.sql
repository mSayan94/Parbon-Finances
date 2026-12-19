-- =============================================================================
-- Parbon v1 / 001_foundation.sql
-- Schema, enum types and small pure helper functions.
-- Run order: 001 -> 018 (each file is in its own transaction and safe to re-run
-- only on an empty database; there is no "drop" logic).
-- Target: PostgreSQL 14+ (Supabase compatible).
-- =============================================================================
begin;

create schema if not exists parbon;
comment on schema parbon is 'Parbon v1 committee finance ledger. One committee per deployment.';

-- ---------------------------------------------------------------------------
-- Enumerated types (fixed workflow vocabulary; display labels live in the app)
-- ---------------------------------------------------------------------------
create type parbon.user_role        as enum ('treasurer_admin', 'volunteer', 'member_auditor');
create type parbon.contact_kind     as enum ('person', 'organisation');
create type parbon.event_status     as enum ('draft', 'active', 'closed');
create type parbon.entry_kind       as enum ('original', 'reversal', 'replacement');
create type parbon.record_status    as enum ('pending', 'posted', 'rejected');
create type parbon.payment_method   as enum ('cash', 'upi', 'bank_transfer');   -- cheques are outside v1
create type parbon.payment_dest     as enum ('committee', 'vendor');
create type parbon.promise_source   as enum ('standalone', 'with_receipt');
create type parbon.funding_source   as enum ('committee_bank', 'treasurer_cash', 'volunteer_cash', 'donor_direct', 'sponsor_direct');
create type parbon.claim_status     as enum ('submitted', 'returned', 'rejected', 'settled');
create type parbon.transfer_kind    as enum ('cash_handover', 'upi_handover', 'bank_deposit');
create type parbon.balance_kind     as enum ('bank', 'cash');
create type parbon.file_kind        as enum ('bill', 'payment_proof', 'sponsor_proof', 'other');
create type parbon.actor_kind       as enum ('user', 'system');

-- ---------------------------------------------------------------------------
-- Pure helpers
-- ---------------------------------------------------------------------------

-- Normalised text used for case/space-insensitive uniqueness.
create function parbon.norm(p text) returns text
language sql immutable parallel safe
as $$ select lower(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'))) $$;

-- Normalised payment reference used for duplicate review.
create function parbon.norm_ref(p text) returns text
language sql immutable parallel safe
as $$ select nullif(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')), '') $$;

-- THE one shared calculation for signed posted amounts.
-- Correction rows store positive amounts; a reversal subtracts, everything else adds.
create function parbon.signed_amount(p_amount_paise bigint, p_entry_kind parbon.entry_kind) returns bigint
language sql immutable parallel safe
as $$ select case when p_entry_kind = 'reversal' then -p_amount_paise else p_amount_paise end $$;

-- updated_at maintenance for mutable records.
create function parbon.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Restricted deletes: business tables never lose rows.
create function parbon.block_delete() returns trigger
language plpgsql as $$
begin
  raise exception 'Rows in % are never deleted (reverse, void or deactivate instead).', tg_table_name
    using errcode = 'restrict_violation';
end $$;

commit;
