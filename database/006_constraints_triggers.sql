-- =============================================================================
-- Parbon v1 / 006_constraints_triggers.sql
-- Cross-table consistency, immutability, restricted deletes, updated_at.
-- Deferred constraint triggers let a command write several rows atomically and
-- be checked at COMMIT.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- Small lookups used by the triggers
-- ---------------------------------------------------------------------------
create function parbon.category_event(p_child_id uuid) returns uuid
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$
  select p.event_id
  from parbon.budget_child_categories c
  join parbon.budget_parent_categories p on p.id = c.parent_category_id
  where c.id = p_child_id
$$;

-- Money may only move in the ACTIVE event and inside its January-December year.
create function parbon.assert_event_postable(p_event_id uuid, p_date date) returns void
language plpgsql stable as $$
declare
  v_status parbon.event_status; v_from date; v_to date;
begin
  select e.status, fy.starts_on, fy.ends_on into v_status, v_from, v_to
  from parbon.events e join parbon.financial_years fy on fy.id = e.financial_year_id
  where e.id = p_event_id;
  if not found then raise exception 'Event % does not exist', p_event_id; end if;
  if v_status <> 'active' then
    raise exception 'Event is % - financial records can only be written to the active event', v_status
      using errcode = 'check_violation';
  end if;
  if p_date is null or p_date < v_from or p_date > v_to then
    raise exception 'Date % is outside the event fiscal year (% to %)', p_date, v_from, v_to
      using errcode = 'check_violation';
  end if;
end $$;

create function parbon.assert_event_not_closed(p_event_id uuid) returns void
language plpgsql stable as $$
declare v_status parbon.event_status;
begin
  select status into v_status from parbon.events where id = p_event_id;
  if not found then raise exception 'Event % does not exist', p_event_id; end if;
  if v_status = 'closed' then
    raise exception 'Closed events are read-only' using errcode = 'check_violation';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- updated_at + restricted deletes
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['app_settings','contacts','app_users','events','budget_parent_categories',
    'budget_child_categories','reimbursement_requests','paid_expenses','donation_promises',
    'donation_payments','sponsorship_promises','sponsorship_payments','supporting_files'] loop
    execute format('create trigger trg_%1$s_updated_at before update on parbon.%1$I
                    for each row execute function parbon.set_updated_at()', t);
  end loop;
  foreach t in array array['app_settings','financial_years','contacts','app_users','events',
    'notification_devices','budget_parent_categories','budget_child_categories',
    'donation_promises','donation_payments','sponsorship_promises','sponsorship_payments',
    'reimbursement_requests','paid_expenses','money_transfers','starting_balances',
    'supporting_files','change_history'] loop
    execute format('create trigger trg_%1$s_no_delete before delete on parbon.%1$I
                    for each row execute function parbon.block_delete()', t);
  end loop;
end $$;

-- change_history is append-only.
create function parbon.block_history_update() returns trigger
language plpgsql as $$
begin
  raise exception 'change_history is append-only' using errcode = 'restrict_violation';
end $$;
create trigger trg_change_history_append_only before update on parbon.change_history
  for each row execute function parbon.block_history_update();

-- ---------------------------------------------------------------------------
-- Posted money is immutable. Pending rows may only be verified / rejected.
-- ---------------------------------------------------------------------------
create function parbon.guard_money_update() returns trigger
language plpgsql as $$
declare
  c_free constant text[] := array['status','verified_at','verified_by_user_id','payment_reference',
    'payment_reference_norm','evidence_exception_reason','comments','updated_at'];
begin
  if old.status <> 'pending' then
    raise exception 'Posted or rejected records are immutable - use a reversal and replacement'
      using errcode = 'restrict_violation';
  end if;
  if (to_jsonb(new) - c_free) is distinct from (to_jsonb(old) - c_free) then
    raise exception 'A pending record can only be verified or rejected, not edited'
      using errcode = 'restrict_violation';
  end if;
  return new;
end $$;

create trigger trg_paid_expenses_guard       before update on parbon.paid_expenses
  for each row execute function parbon.guard_money_update();
create trigger trg_donation_payments_guard   before update on parbon.donation_payments
  for each row execute function parbon.guard_money_update();
create trigger trg_sponsorship_payments_guard before update on parbon.sponsorship_payments
  for each row execute function parbon.guard_money_update();

create function parbon.freeze_row() returns trigger
language plpgsql as $$
begin
  raise exception '% rows are immutable once written', tg_table_name using errcode = 'restrict_violation';
end $$;
create trigger trg_money_transfers_freeze   before update on parbon.money_transfers
  for each row execute function parbon.freeze_row();
create trigger trg_starting_balances_freeze before update on parbon.starting_balances
  for each row execute function parbon.freeze_row();

-- ---------------------------------------------------------------------------
-- Reversal / replacement pairing (generic for the four correctable tables)
-- ---------------------------------------------------------------------------
create function parbon.check_correction_row() returns trigger
language plpgsql as $$
declare v_target jsonb; v_ok boolean;
begin
  if new.entry_kind = 'reversal' then
    execute format('select to_jsonb(t) from parbon.%I t where t.id = $1', tg_table_name)
      into v_target using new.reverses_id;
    if v_target is null then raise exception 'Reversal target not found'; end if;
    if v_target->>'entry_kind' = 'reversal' then
      raise exception 'A reversal cannot itself be reversed'; end if;
    if coalesce(v_target->>'status', 'posted') <> 'posted' then
      raise exception 'Only posted records can be reversed'; end if;
    if (v_target->>'amount_paise')::bigint <> new.amount_paise then
      raise exception 'A reversal must carry the same amount as the record it reverses'; end if;
  elsif new.entry_kind = 'replacement' then
    execute format('select exists (select 1 from parbon.%I r where r.reverses_id = $1 and r.operation_id = $2)',
                   tg_table_name) into v_ok using new.replaces_id, new.operation_id;
    if not v_ok then
      raise exception 'A replacement needs a reversal of the same record in the same operation';
    end if;
  end if;
  return new;
end $$;

create trigger trg_paid_expenses_correction       before insert on parbon.paid_expenses
  for each row execute function parbon.check_correction_row();
create trigger trg_donation_payments_correction   before insert on parbon.donation_payments
  for each row execute function parbon.check_correction_row();
create trigger trg_sponsorship_payments_correction before insert on parbon.sponsorship_payments
  for each row execute function parbon.check_correction_row();
create trigger trg_money_transfers_correction     before insert on parbon.money_transfers
  for each row execute function parbon.check_correction_row();

-- ---------------------------------------------------------------------------
-- Event / budget rules
-- ---------------------------------------------------------------------------
create function parbon.guard_event_update() returns trigger
language plpgsql as $$
begin
  if old.status = 'closed' then
    raise exception 'Closed events are read-only' using errcode = 'check_violation';
  end if;
  if (old.status::text, new.status::text) not in (('draft','draft'),('draft','active'),('active','active'),('active','closed')) then
    raise exception 'Invalid event status change % -> %', old.status, new.status
      using errcode = 'check_violation';
  end if;
  if new.financial_year_id <> old.financial_year_id and old.status <> 'draft' then
    raise exception 'The year of a started event cannot change';
  end if;
  return new;
end $$;
create trigger trg_events_guard before update on parbon.events
  for each row execute function parbon.guard_event_update();

create function parbon.guard_parent_category() returns trigger
language plpgsql as $$
begin
  perform parbon.assert_event_not_closed(new.event_id);
  if tg_op = 'UPDATE' and new.event_id <> old.event_id then
    raise exception 'A category cannot move to another event'; end if;
  return new;
end $$;
create trigger trg_budget_parent_guard before insert or update on parbon.budget_parent_categories
  for each row execute function parbon.guard_parent_category();

create function parbon.guard_child_category() returns trigger
language plpgsql as $$
declare v_event uuid;
begin
  select event_id into v_event from parbon.budget_parent_categories where id = new.parent_category_id;
  perform parbon.assert_event_not_closed(v_event);
  if tg_op = 'UPDATE' and new.parent_category_id <> old.parent_category_id then
    raise exception 'A category cannot move to another parent'; end if;
  return new;
end $$;
create trigger trg_budget_child_guard before insert or update on parbon.budget_child_categories
  for each row execute function parbon.guard_child_category();

-- Promises may not be created or changed in a closed event.
create function parbon.guard_promise() returns trigger
language plpgsql as $$
begin
  perform parbon.assert_event_not_closed(new.event_id);
  if tg_op = 'UPDATE' then
    if new.event_id <> old.event_id or old.cancelled_at is not null then
      raise exception 'A promise event and cancellation cannot be edited';
    end if;
    -- The amount moves only through an audited command (automatic adjustment or explicit-promise correction).
    if new.promised_amount_paise <> old.promised_amount_paise
       and coalesce(current_setting('parbon.promise_adjust', true), '') <> 'on' then
      raise exception 'A promise amount can only change through an audited correction';
    end if;
  end if;
  return new;
end $$;
create trigger trg_donation_promises_guard before insert or update on parbon.donation_promises
  for each row execute function parbon.guard_promise();
create trigger trg_sponsorship_promises_guard before insert or update on parbon.sponsorship_promises
  for each row execute function parbon.guard_promise();

-- ---------------------------------------------------------------------------
-- Receipts: event, fiscal year, promise consistency
-- ---------------------------------------------------------------------------
create function parbon.check_donation_payment() returns trigger
language plpgsql as $$
declare v_event uuid; v_cancelled timestamptz;
begin
  select event_id, cancelled_at into v_event, v_cancelled
  from parbon.donation_promises where id = new.donation_promise_id;
  perform parbon.assert_event_postable(v_event, new.paid_on);
  if new.entry_kind = 'original' and v_cancelled is not null then
    raise exception 'The promise has been cancelled' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger trg_donation_payments_check before insert on parbon.donation_payments
  for each row execute function parbon.check_donation_payment();

create function parbon.check_sponsorship_payment() returns trigger
language plpgsql as $$
declare v_event uuid; v_sponsor uuid; v_cancelled timestamptz;
begin
  perform parbon.assert_event_postable(new.event_id, new.paid_on);
  if new.sponsorship_promise_id is not null then
    select event_id, sponsor_contact_id, cancelled_at into v_event, v_sponsor, v_cancelled
    from parbon.sponsorship_promises where id = new.sponsorship_promise_id;
    if v_event <> new.event_id or v_sponsor <> new.sponsor_contact_id then
      raise exception 'A sponsorship payment must match its promise event and sponsor'
        using errcode = 'check_violation';
    end if;
    if new.entry_kind = 'original' and v_cancelled is not null then
      raise exception 'The promise has been cancelled' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger trg_sponsorship_payments_check before insert on parbon.sponsorship_payments
  for each row execute function parbon.check_sponsorship_payment();

-- ---------------------------------------------------------------------------
-- Expenses: event/year + claim agreement
-- ---------------------------------------------------------------------------
create function parbon.check_paid_expense() returns trigger
language plpgsql as $$
declare c parbon.reimbursement_requests;
begin
  perform parbon.assert_event_postable(parbon.category_event(new.budget_child_category_id), new.paid_on);
  if new.reimbursement_request_id is not null then
    select * into c from parbon.reimbursement_requests where id = new.reimbursement_request_id;
    if c.vendor_contact_id <> new.vendor_contact_id
       or c.budget_child_category_id <> new.budget_child_category_id then
      raise exception 'A settlement must agree with its claim on event, category and vendor'
        using errcode = 'check_violation';
    end if;
    if new.entry_kind = 'original' and new.amount_paise <> c.claimed_amount_paise then
      raise exception 'A settlement must pay the full claimed amount (partial settlement is not allowed)'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger trg_paid_expenses_check before insert on parbon.paid_expenses
  for each row execute function parbon.check_paid_expense();

-- One effective original settlement per claim (duplicate payment records rejected).
-- (Unique index created in 007.)

-- ---------------------------------------------------------------------------
-- Transfers: event/year
-- ---------------------------------------------------------------------------
create function parbon.check_transfer() returns trigger
language plpgsql as $$
begin
  perform parbon.assert_event_postable(new.event_id, new.transfer_on);
  return new;
end $$;
create trigger trg_money_transfers_check before insert on parbon.money_transfers
  for each row execute function parbon.check_transfer();

-- ---------------------------------------------------------------------------
-- Claims: category must belong to an open event when (re)submitted
-- ---------------------------------------------------------------------------
create function parbon.guard_claim() returns trigger
language plpgsql as $$
declare v_event uuid; v_status parbon.event_status;
begin
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status <> 'submitted') then
    v_event := parbon.category_event(new.budget_child_category_id);
    select status into v_status from parbon.events where id = v_event;
    if v_status <> 'active' then
      raise exception 'Claims can only be submitted against a category of the active event'
        using errcode = 'check_violation';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    if old.status = 'rejected' then
      raise exception 'A rejected claim is final' using errcode = 'restrict_violation'; end if;
    if new.submitted_by_user_id <> old.submitted_by_user_id then
      raise exception 'The submitter of a claim cannot change'; end if;
  end if;
  return new;
end $$;
create trigger trg_reimbursement_guard before insert or update on parbon.reimbursement_requests
  for each row execute function parbon.guard_claim();

-- ---------------------------------------------------------------------------
-- Deferred: claim <-> effective settlement agreement
-- ---------------------------------------------------------------------------
create function parbon.check_claim_settlement(p_claim uuid) returns void
language plpgsql stable as $$
declare c parbon.reimbursement_requests; v_effective integer; v_current_ok boolean;
begin
  select * into c from parbon.reimbursement_requests where id = p_claim;
  if not found then return; end if;
  select count(*) into v_effective
  from parbon.paid_expenses e
  where e.reimbursement_request_id = p_claim and e.entry_kind in ('original','replacement')
    and e.status = 'posted'
    and not exists (select 1 from parbon.paid_expenses r where r.reverses_id = e.id);
  if c.status = 'settled' then
    select exists (
      select 1 from parbon.paid_expenses e
      where e.id = c.current_settlement_expense_id and e.reimbursement_request_id = c.id
        and e.entry_kind in ('original','replacement') and e.status = 'posted'
        and not exists (select 1 from parbon.paid_expenses r where r.reverses_id = e.id)) into v_current_ok;
    if not v_current_ok or v_effective <> 1 then
      raise exception 'The current settlement of a claim must be its own single effective posted expense'
        using errcode = 'check_violation';
    end if;
  elsif v_effective <> 0 then
    raise exception 'A claim that is not settled cannot have an effective posted settlement'
      using errcode = 'check_violation';
  end if;
end $$;

create function parbon.trg_check_claim_settlement() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'reimbursement_requests' then
    perform parbon.check_claim_settlement(new.id);
  elsif new.reimbursement_request_id is not null then
    perform parbon.check_claim_settlement(new.reimbursement_request_id);
  end if;
  return null;
end $$;
create constraint trigger trg_claim_settlement_claim after insert or update on parbon.reimbursement_requests
  deferrable initially deferred for each row execute function parbon.trg_check_claim_settlement();
create constraint trigger trg_claim_settlement_expense after insert or update on parbon.paid_expenses
  deferrable initially deferred for each row execute function parbon.trg_check_claim_settlement();

-- ---------------------------------------------------------------------------
-- Deferred: vendor-directed contribution <-> matched expense
-- ---------------------------------------------------------------------------
create function parbon.check_direct_pair(p_expense uuid) returns void
language plpgsql stable as $$
declare
  e parbon.paid_expenses; v_event uuid; n integer;
  d record; s record;
begin
  select * into e from parbon.paid_expenses where id = p_expense;
  if not found then return; end if;
  v_event := parbon.category_event(e.budget_child_category_id);
  select (select count(*) from parbon.donation_payments where paid_expense_id = p_expense)
       + (select count(*) from parbon.sponsorship_payments where paid_expense_id = p_expense) into n;

  if e.funding_source not in ('donor_direct','sponsor_direct') then
    if n <> 0 then
      raise exception 'Only donor- or sponsor-direct expenses can be linked to a contribution'
        using errcode = 'check_violation'; end if;
    return;
  end if;
  if n <> 1 then
    raise exception 'A donor/sponsor-direct expense must be paired with exactly one contribution'
      using errcode = 'check_violation'; end if;

  if e.funding_source = 'donor_direct' then
    select p.amount_paise, p.entry_kind, p.status, pr.event_id into d
    from parbon.donation_payments p join parbon.donation_promises pr on pr.id = p.donation_promise_id
    where p.paid_expense_id = p_expense;
    if not found or d.event_id <> v_event or d.amount_paise <> e.amount_paise
       or d.entry_kind <> e.entry_kind or d.status <> e.status then
      raise exception 'A donation and its direct expense must agree on event, amount, kind and status'
        using errcode = 'check_violation'; end if;
  else
    select p.amount_paise, p.entry_kind, p.status, p.event_id into s
    from parbon.sponsorship_payments p where p.paid_expense_id = p_expense;
    if not found or s.event_id <> v_event or s.amount_paise <> e.amount_paise
       or s.entry_kind <> e.entry_kind or s.status <> e.status then
      raise exception 'A sponsorship and its direct expense must agree on event, amount, kind and status'
        using errcode = 'check_violation'; end if;
  end if;
end $$;

create function parbon.trg_check_direct_pair() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'paid_expenses' then
    perform parbon.check_direct_pair(new.id);
  elsif new.paid_expense_id is not null then
    perform parbon.check_direct_pair(new.paid_expense_id);
  end if;
  return null;
end $$;
create constraint trigger trg_direct_pair_expense after insert or update on parbon.paid_expenses
  deferrable initially deferred for each row execute function parbon.trg_check_direct_pair();
create constraint trigger trg_direct_pair_donation after insert or update on parbon.donation_payments
  deferrable initially deferred for each row execute function parbon.trg_check_direct_pair();
create constraint trigger trg_direct_pair_sponsorship after insert or update on parbon.sponsorship_payments
  deferrable initially deferred for each row execute function parbon.trg_check_direct_pair();

-- ---------------------------------------------------------------------------
-- Files: only is_current may change; every submitted claim has exactly one current bill
-- ---------------------------------------------------------------------------
create function parbon.guard_file_update() returns trigger
language plpgsql as $$
begin
  if (to_jsonb(new) - array['is_current','updated_at']) is distinct from (to_jsonb(old) - array['is_current','updated_at']) then
    raise exception 'Supporting files are immutable except for superseding (is_current)'
      using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger trg_supporting_files_guard before update on parbon.supporting_files
  for each row execute function parbon.guard_file_update();

create function parbon.check_claim_bill(p_claim uuid) returns void
language plpgsql stable as $$
declare v_status parbon.claim_status; n integer;
begin
  select status into v_status from parbon.reimbursement_requests where id = p_claim;
  if v_status = 'submitted' then
    select count(*) into n from parbon.supporting_files
    where reimbursement_request_id = p_claim and file_kind = 'bill' and is_current;
    if n <> 1 then
      raise exception 'A submitted reimbursement needs exactly one current bill (found %)', n
        using errcode = 'check_violation';
    end if;
  end if;
end $$;

create function parbon.trg_check_claim_bill() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'reimbursement_requests' then
    perform parbon.check_claim_bill(new.id);
  elsif new.reimbursement_request_id is not null then
    perform parbon.check_claim_bill(new.reimbursement_request_id);
  end if;
  return null;
end $$;
create constraint trigger trg_claim_bill_claim after insert or update on parbon.reimbursement_requests
  deferrable initially deferred for each row execute function parbon.trg_check_claim_bill();
create constraint trigger trg_claim_bill_file after insert or update on parbon.supporting_files
  deferrable initially deferred for each row execute function parbon.trg_check_claim_bill();

-- ---------------------------------------------------------------------------
-- Users: at most 3 active Treasurer/Admin; exactly one active Main Treasurer once bootstrapped
-- ---------------------------------------------------------------------------
create function parbon.check_user_rules() returns trigger
language plpgsql as $$
declare v_treasurers integer; v_main integer; v_any boolean;
begin
  select count(*) filter (where role = 'treasurer_admin' and is_active),
         count(*) filter (where is_main_treasurer and is_active),
         count(*) > 0
    into v_treasurers, v_main, v_any
  from parbon.app_users;
  if v_treasurers > 3 then
    raise exception 'At most three active Treasurer/Admin users are allowed' using errcode = 'check_violation';
  end if;
  if v_any and v_main <> 1 then
    raise exception 'Exactly one active Main Treasurer is required (found %)', v_main
      using errcode = 'check_violation';
  end if;
  return null;
end $$;
create constraint trigger trg_app_users_rules after insert or update on parbon.app_users
  deferrable initially deferred for each row execute function parbon.check_user_rules();

-- Role change history is written automatically for every access change.
create function parbon.log_user_change() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid := parbon.current_user_id();
begin
  if tg_op = 'INSERT' or new.role is distinct from old.role
     or new.is_active is distinct from old.is_active
     or new.is_main_treasurer is distinct from old.is_main_treasurer then
    insert into parbon.change_history(operation_id, action, entity_kind, entity_id, actor_kind, actor_user_id,
                                     before_data, after_data)
    values (parbon.current_operation_id(),
            case when tg_op = 'INSERT' then 'user_created' else 'user_access_changed' end,
            'app_user', new.id,
            case when v_actor is null then 'system'::parbon.actor_kind else 'user'::parbon.actor_kind end,
            v_actor,
            case when tg_op = 'UPDATE' then jsonb_build_object('role', old.role, 'is_active', old.is_active,
                                                              'is_main_treasurer', old.is_main_treasurer) end,
            jsonb_build_object('role', new.role, 'is_active', new.is_active,
                               'is_main_treasurer', new.is_main_treasurer));
  end if;
  return null;
end $$;
create trigger trg_app_users_history after insert or update on parbon.app_users
  for each row execute function parbon.log_user_change();

-- ---------------------------------------------------------------------------
-- app_settings: validate supported editable settings and their types
-- ---------------------------------------------------------------------------
create function parbon.validate_setting() returns trigger
language plpgsql as $$
begin
  case new.setting_key
    when 'organisation_name' then
      if btrim(new.setting_value) = '' then raise exception 'organisation_name cannot be empty'; end if;
    when 'reminder_hour_utc' then
      if new.setting_value !~ '^([0-9]|1[0-9]|2[0-3])$' then
        raise exception 'reminder_hour_utc must be an hour 0-23'; end if;
    else
      raise exception 'Unsupported setting key: %', new.setting_key;
  end case;
  return new;
end $$;
create trigger trg_app_settings_validate before insert or update on parbon.app_settings
  for each row execute function parbon.validate_setting();

commit;
