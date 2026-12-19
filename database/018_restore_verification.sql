-- =============================================================================
-- Parbon v1 / 018_restore_verification.sql
-- Run after restoring a database backup (and again after restoring evidence files).
--   select * from parbon.verify_restore();                -- database integrity (ok = true for every row)
--   select storage_key from parbon.evidence_manifest();   -- compare with the objects present in the file store
-- Read-only. Service/owner use only.
-- =============================================================================
begin;

create function parbon.verify_restore() returns table (check_name text, ok boolean, detail text)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v bigint;
begin
  select count(*) into v from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'parbon' and c.relkind = 'r';
  return query select 'tables present (expect 18)', v = 18, v::text;

  select count(*) into v from parbon.app_users where is_main_treasurer and is_active;
  return query select 'exactly one active Main Treasurer', v = 1, v::text;

  select count(*) into v from parbon.events where status = 'active';
  return query select 'at most one active event', v <= 1, v::text;

  select count(*) into v from parbon.starting_balances;
  return query select 'opening balances: none or exactly two', v in (0, 2), v::text;

  select count(*) into v from parbon.reimbursement_requests r where r.status = 'settled' and not exists (
    select 1 from parbon.x_effective_expenses e where e.id = r.current_settlement_expense_id and e.reimbursement_request_id = r.id);
  return query select 'every settled claim points to its effective expense', v = 0, v::text;

  select count(*) into v from parbon.reimbursement_requests r where r.status = 'submitted' and
    (select count(*) from parbon.supporting_files f where f.reimbursement_request_id = r.id and f.file_kind = 'bill' and f.is_current) <> 1;
  return query select 'every submitted claim has exactly one current bill', v = 0, v::text;

  select count(*) into v from parbon.v_cash_by_holder_all_unscoped() h where h.custody_paise < 0;
  return query select 'no negative cash custody', v = 0, v::text;

  select count(*) into v from (
    select reverses_id from parbon.paid_expenses where reverses_id is not null group by 1 having count(*) > 1) q;
  return query select 'unique reversal targets (expenses)', v = 0, v::text;

  select count(*) into v from parbon.change_history where request_key is not null;
  return query select 'change_history readable (command rows)', true, v::text;
end $$;

-- Per-holder custody without the caller gate (owner use only).
create function parbon.v_cash_by_holder_all_unscoped() returns table (holder_user_id uuid, custody_paise bigint)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select cash_holder_user_id, sum(cash_delta_paise)::bigint from parbon.x_ledger
  where cash_holder_user_id is not null group by cash_holder_user_id
$$;

-- Every private object the database expects to exist in the file store.
create function parbon.evidence_manifest() returns table (storage_key text, size_bytes bigint, file_kind parbon.file_kind, is_current boolean)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select f.storage_key, f.size_bytes, f.file_kind, f.is_current from parbon.supporting_files f order by f.created_at
$$;

revoke all on function parbon.verify_restore() from public;
revoke all on function parbon.v_cash_by_holder_all_unscoped() from public;
revoke all on function parbon.evidence_manifest() from public;

commit;
