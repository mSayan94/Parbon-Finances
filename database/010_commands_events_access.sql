-- =============================================================================
-- Parbon v1 / 010_commands_events_access.sql
-- Controlled commands: events and budgets, contacts, users, Main Treasurer,
-- settings, devices, opening balances.
-- Every command: SECURITY DEFINER, fixed search_path, role check first,
-- optional request_key for safe retries, audit written in the same transaction.
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- Contacts
-- ---------------------------------------------------------------------------
create function parbon.create_contact(p_display_name text, p_contact_kind parbon.contact_kind default 'person',
  p_email text default null, p_phone text default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_id uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin','volunteer']::parbon.user_role[]);
  v_params := jsonb_build_object('n', p_display_name, 'k', p_contact_kind, 'e', p_email, 'p', p_phone);
  v_res := parbon.begin_command('create_contact', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  insert into parbon.contacts(created_by_user_id, display_name, contact_kind, email, phone)
  values (v_actor, p_display_name, p_contact_kind, p_email, p_phone) returning id into v_id;

  return parbon.finish_command('create_contact', p_request_key, v_params, 'contact', v_id, null,
                              jsonb_build_object('contact_id', v_id));
end $$;

create function parbon.update_contact(p_contact_id uuid, p_display_name text, p_email text, p_phone text,
  p_is_active boolean, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_params jsonb; v_res jsonb; v_old parbon.contacts;
begin
  perform parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('c', p_contact_id, 'n', p_display_name, 'e', p_email, 'p', p_phone, 'a', p_is_active);
  v_res := parbon.begin_command('update_contact', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  select * into v_old from parbon.contacts where id = p_contact_id for update;
  if not found then raise exception 'Contact not found'; end if;
  update parbon.contacts set display_name = p_display_name, email = p_email, phone = p_phone, is_active = p_is_active
  where id = p_contact_id;
  perform parbon.log_detail('contact_updated', 'contact', p_contact_id, null,
                           to_jsonb(v_old), (select to_jsonb(c) from parbon.contacts c where c.id = p_contact_id));
  return parbon.finish_command('update_contact', p_request_key, v_params, 'contact', p_contact_id, null,
                              jsonb_build_object('contact_id', p_contact_id));
end $$;

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
create function parbon.update_setting(p_key text, p_value text, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_params jsonb; v_res jsonb; v_old text; v_id uuid;
begin
  perform parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('k', p_key, 'v', p_value);
  v_res := parbon.begin_command('update_setting', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  select setting_value into v_old from parbon.app_settings where setting_key = p_key for update;
  insert into parbon.app_settings(setting_key, setting_value) values (p_key, p_value)
  on conflict (setting_key) do update set setting_value = excluded.setting_value
  returning id into v_id;
  perform parbon.log_detail('setting_changed', 'setting', v_id, null,
                           jsonb_build_object('value', v_old), jsonb_build_object('key', p_key, 'value', p_value));
  return parbon.finish_command('update_setting', p_request_key, v_params, 'setting', v_id, null,
                              jsonb_build_object('setting_id', v_id));
end $$;

-- ---------------------------------------------------------------------------
-- Users and Main Treasurer
-- ---------------------------------------------------------------------------
create function parbon.create_user(p_auth_subject text, p_contact_id uuid, p_role parbon.user_role,
  p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_id uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('s', p_auth_subject, 'c', p_contact_id, 'r', p_role);
  v_res := parbon.begin_command('create_user', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  insert into parbon.app_users(created_by_user_id, auth_subject, contact_id, role)
  values (v_actor, p_auth_subject, p_contact_id, p_role) returning id into v_id;
  -- role history row is written by trg_app_users_history
  return parbon.finish_command('create_user', p_request_key, v_params, 'app_user', v_id, null,
                              jsonb_build_object('user_id', v_id));
end $$;

-- Change role / deactivate. The Main Treasurer cannot be changed here: transfer first.
create function parbon.update_user_access(p_user_id uuid, p_role parbon.user_role, p_is_active boolean,
  p_reason text, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_params jsonb; v_res jsonb; u parbon.app_users;
begin
  perform parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  if p_reason is null or btrim(p_reason) = '' then raise exception 'A reason is required'; end if;
  v_params := jsonb_build_object('u', p_user_id, 'r', p_role, 'a', p_is_active, 'why', p_reason);
  v_res := parbon.begin_command('update_user_access', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  select * into u from parbon.app_users where id = p_user_id for update;
  if not found then raise exception 'User not found'; end if;
  if u.is_main_treasurer and (p_role <> 'treasurer_admin' or not p_is_active) then
    raise exception 'Transfer the Main Treasurer designation before changing this user''s access';
  end if;
  if not p_is_active and exists (select 1 from parbon.x_ledger where cash_holder_user_id = p_user_id
                                  having sum(cash_delta_paise) <> 0) then
    raise exception 'This user still holds committee cash - record a handover first';
  end if;
  update parbon.app_users set role = p_role, is_active = p_is_active where id = p_user_id;
  perform parbon.log_detail('user_access_reason', 'app_user', p_user_id, p_reason);
  return parbon.finish_command('update_user_access', p_request_key, v_params, 'app_user', p_user_id, p_reason,
                              jsonb_build_object('user_id', p_user_id));
end $$;

-- Atomic hand-over of the Main Treasurer designation to another active Treasurer/Admin.
create function parbon.transfer_main_treasurer(p_to_user_id uuid, p_reason text, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_to parbon.app_users; v_from uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  if p_reason is null or btrim(p_reason) = '' then raise exception 'A reason is required'; end if;
  v_params := jsonb_build_object('to', p_to_user_id, 'why', p_reason);
  v_res := parbon.begin_command('transfer_main_treasurer', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  perform pg_advisory_xact_lock(hashtextextended('parbon.main_treasurer', 0));
  select id into v_from from parbon.app_users where is_main_treasurer and is_active for update;
  if v_from is distinct from v_actor then
    raise exception 'Only the current Main Treasurer can transfer the designation';
  end if;
  select * into v_to from parbon.app_users where id = p_to_user_id for update;
  if not found or not v_to.is_active or v_to.role <> 'treasurer_admin' then
    raise exception 'The new Main Treasurer must be an active Treasurer/Admin';
  end if;
  if v_to.id = v_from then raise exception 'That user is already the Main Treasurer'; end if;

  update parbon.app_users set is_main_treasurer = false where id = v_from;
  update parbon.app_users set is_main_treasurer = true  where id = p_to_user_id;
  perform parbon.log_detail('main_treasurer_transferred', 'app_user', p_to_user_id, p_reason,
                           jsonb_build_object('from_user_id', v_from), jsonb_build_object('to_user_id', p_to_user_id));
  return parbon.finish_command('transfer_main_treasurer', p_request_key, v_params, 'app_user', p_to_user_id, p_reason,
                              jsonb_build_object('main_treasurer_user_id', p_to_user_id));
end $$;

-- ---------------------------------------------------------------------------
-- Devices (push subscription credentials; service-only table)
-- ---------------------------------------------------------------------------
create function parbon.register_device(p_endpoint text, p_public_key text, p_auth_secret text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_id uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin','volunteer','member_auditor']::parbon.user_role[]);
  insert into parbon.notification_devices(user_id, endpoint, public_key, auth_secret, last_seen_at)
  values (v_actor, p_endpoint, p_public_key, p_auth_secret, now())
  on conflict (endpoint) do update
    set user_id = excluded.user_id, public_key = excluded.public_key, auth_secret = excluded.auth_secret,
        last_seen_at = now(), disabled_at = null
  returning id into v_id;
  perform parbon.log_detail('device_registered', 'notification_device', v_id, null);
  return jsonb_build_object('device_id', v_id);
end $$;

-- ---------------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------------
create function parbon.create_event(p_year integer, p_name text, p_starts_on date default null,
  p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_fy uuid; v_id uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('y', p_year, 'n', p_name, 's', p_starts_on);
  v_res := parbon.begin_command('create_event', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  insert into parbon.financial_years(created_by_user_id, year_number) values (v_actor, p_year)
  on conflict (year_number) do nothing;
  select id into v_fy from parbon.financial_years where year_number = p_year;
  insert into parbon.events(created_by_user_id, financial_year_id, name, starts_on)
  values (v_actor, v_fy, p_name, p_starts_on) returning id into v_id;

  return parbon.finish_command('create_event', p_request_key, v_params, 'event', v_id, null,
                              jsonb_build_object('event_id', v_id));
end $$;

-- Copy an event and its category hierarchy in ONE transaction: fresh ids, allocations NULL.
create function parbon.copy_event(p_source_event_id uuid, p_year integer, p_name text,
  p_starts_on date default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_fy uuid; v_id uuid; r record; v_new_parent uuid; v_children integer := 0;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('src', p_source_event_id, 'y', p_year, 'n', p_name, 's', p_starts_on);
  v_res := parbon.begin_command('copy_event', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  if not exists (select 1 from parbon.events where id = p_source_event_id) then
    raise exception 'Source event not found'; end if;

  insert into parbon.financial_years(created_by_user_id, year_number) values (v_actor, p_year)
  on conflict (year_number) do nothing;
  select id into v_fy from parbon.financial_years where year_number = p_year;
  insert into parbon.events(created_by_user_id, financial_year_id, name, starts_on, copied_from_event_id)
  values (v_actor, v_fy, p_name, p_starts_on, p_source_event_id) returning id into v_id;

  for r in select id, name from parbon.budget_parent_categories where event_id = p_source_event_id order by created_at, id loop
    insert into parbon.budget_parent_categories(created_by_user_id, event_id, name)
    values (v_actor, v_id, r.name) returning id into v_new_parent;
    insert into parbon.budget_child_categories(created_by_user_id, parent_category_id, name, planned_amount_paise)
    select v_actor, v_new_parent, c.name, null
    from parbon.budget_child_categories c where c.parent_category_id = r.id;
    v_children := v_children + (select count(*) from parbon.budget_child_categories where parent_category_id = v_new_parent);
  end loop;

  return parbon.finish_command('copy_event', p_request_key, v_params, 'event', v_id, null,
                              jsonb_build_object('event_id', v_id, 'child_categories_copied', v_children));
end $$;

create function parbon.add_parent_category(p_event_id uuid, p_name text, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_id uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('e', p_event_id, 'n', p_name);
  v_res := parbon.begin_command('add_parent_category', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  insert into parbon.budget_parent_categories(created_by_user_id, event_id, name) values (v_actor, p_event_id, p_name)
  returning id into v_id;
  return parbon.finish_command('add_parent_category', p_request_key, v_params, 'budget_category', v_id, null,
                              jsonb_build_object('parent_category_id', v_id));
end $$;

create function parbon.add_child_category(p_parent_category_id uuid, p_name text,
  p_planned_amount_paise bigint default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_id uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('p', p_parent_category_id, 'n', p_name, 'a', p_planned_amount_paise);
  v_res := parbon.begin_command('add_child_category', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  insert into parbon.budget_child_categories(created_by_user_id, parent_category_id, name, planned_amount_paise)
  values (v_actor, p_parent_category_id, p_name, p_planned_amount_paise) returning id into v_id;
  return parbon.finish_command('add_child_category', p_request_key, v_params, 'budget_category', v_id, null,
                              jsonb_build_object('child_category_id', v_id));
end $$;

-- NULL removes the allocation; 0 is an explicit zero.
create function parbon.set_category_allocation(p_child_category_id uuid, p_planned_amount_paise bigint,
  p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_params jsonb; v_res jsonb; v_old bigint;
begin
  perform parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('c', p_child_category_id, 'a', p_planned_amount_paise);
  v_res := parbon.begin_command('set_category_allocation', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  select planned_amount_paise into v_old from parbon.budget_child_categories where id = p_child_category_id for update;
  if not found then raise exception 'Category not found'; end if;
  update parbon.budget_child_categories set planned_amount_paise = p_planned_amount_paise where id = p_child_category_id;
  perform parbon.log_detail('allocation_changed', 'budget_category', p_child_category_id, null,
                           jsonb_build_object('planned_amount_paise', v_old),
                           jsonb_build_object('planned_amount_paise', p_planned_amount_paise));
  return parbon.finish_command('set_category_allocation', p_request_key, v_params, 'budget_category', p_child_category_id, null,
                              jsonb_build_object('child_category_id', p_child_category_id));
end $$;

-- Activate: serialised, only one active event at a time.
create function parbon.activate_event(p_event_id uuid, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_params jsonb; v_res jsonb; e parbon.events;
begin
  perform parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('e', p_event_id);
  v_res := parbon.begin_command('activate_event', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  perform pg_advisory_xact_lock(hashtextextended('parbon.event_activation', 0));
  select * into e from parbon.events where id = p_event_id for update;
  if not found then raise exception 'Event not found'; end if;
  if e.status <> 'draft' then raise exception 'Only a draft event can be activated (status is %)', e.status; end if;
  if exists (select 1 from parbon.events where status = 'active') then
    raise exception 'Another event is already active - close it first';
  end if;
  update parbon.events set status = 'active', activated_at = now() where id = p_event_id;
  perform parbon.log_detail('event_activated', 'event', p_event_id, null,
                           jsonb_build_object('status', 'draft'), jsonb_build_object('status', 'active'));
  return parbon.finish_command('activate_event', p_request_key, v_params, 'event', p_event_id, null,
                              jsonb_build_object('event_id', p_event_id));
end $$;

-- Close: the event row lock (FOR UPDATE) excludes concurrent submissions / verifications,
-- which take FOR SHARE on the event (see parbon.lock_event_for_write in 011).
create function parbon.close_event(p_event_id uuid, p_reason text default null, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_actor uuid; v_params jsonb; v_res jsonb; e parbon.events;
  v_pending jsonb; v_cancelled_donations integer; v_cancelled_sponsorships integer;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('e', p_event_id, 'why', p_reason);
  v_res := parbon.begin_command('close_event', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  select * into e from parbon.events where id = p_event_id for update;
  if not found then raise exception 'Event not found'; end if;
  if e.status <> 'active' then raise exception 'Only the active event can be closed (status is %)', e.status; end if;

  select jsonb_build_object(
    'pending_donations',     (select count(*) from parbon.donation_payments p join parbon.donation_promises pr on pr.id = p.donation_promise_id
                              where pr.event_id = p_event_id and p.status = 'pending'),
    'pending_sponsorships',  (select count(*) from parbon.sponsorship_payments where event_id = p_event_id and status = 'pending'),
    'pending_expenses',      (select count(*) from parbon.paid_expenses where status = 'pending'
                              and parbon.category_event(budget_child_category_id) = p_event_id),
    'open_reimbursements',   (select count(*) from parbon.reimbursement_requests where status in ('submitted','returned')
                              and parbon.category_event(budget_child_category_id) = p_event_id))
  into v_pending;
  if exists (select 1 from jsonb_each_text(v_pending) where value::int > 0) then
    raise exception 'Cannot close: unresolved items remain %', v_pending using errcode = 'check_violation';
  end if;

  -- Cancel the open portion of promises; history and fulfilments are kept.
  update parbon.donation_promises pr
     set cancelled_at = now(), cancelled_by_user_id = v_actor, cancellation_reason = 'Event closed'
   where pr.event_id = p_event_id and pr.cancelled_at is null
     and pr.promised_amount_paise > (select coalesce(sum(parbon.signed_amount(p.amount_paise, p.entry_kind)), 0)
                                     from parbon.donation_payments p where p.donation_promise_id = pr.id and p.status = 'posted');
  get diagnostics v_cancelled_donations = row_count;
  update parbon.sponsorship_promises pr
     set cancelled_at = now(), cancelled_by_user_id = v_actor, cancellation_reason = 'Event closed'
   where pr.event_id = p_event_id and pr.cancelled_at is null
     and pr.promised_amount_paise > (select coalesce(sum(parbon.signed_amount(p.amount_paise, p.entry_kind)), 0)
                                     from parbon.sponsorship_payments p where p.sponsorship_promise_id = pr.id and p.status = 'posted');
  get diagnostics v_cancelled_sponsorships = row_count;

  update parbon.events set status = 'closed', closed_at = now(), closed_by_user_id = v_actor where id = p_event_id;
  perform parbon.log_detail('event_closed', 'event', p_event_id, p_reason,
                           jsonb_build_object('status', 'active'),
                           jsonb_build_object('status', 'closed', 'donation_promises_cancelled', v_cancelled_donations,
                                              'sponsorship_promises_cancelled', v_cancelled_sponsorships));
  return parbon.finish_command('close_event', p_request_key, v_params, 'event', p_event_id, p_reason,
    jsonb_build_object('event_id', p_event_id, 'donation_promises_cancelled', v_cancelled_donations,
                       'sponsorship_promises_cancelled', v_cancelled_sponsorships));
end $$;

-- ---------------------------------------------------------------------------
-- Opening balances: Bank and Cash together, once. Serialised; retries are no-ops.
-- ---------------------------------------------------------------------------
create function parbon.enter_starting_balances(p_bank_paise bigint, p_cash_paise bigint, p_effective_on date,
  p_cash_holder_user_id uuid, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; v_op uuid; v_bank uuid; v_cash uuid;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('b', p_bank_paise, 'c', p_cash_paise, 'd', p_effective_on, 'h', p_cash_holder_user_id);
  v_res := parbon.begin_command('enter_starting_balances', p_request_key, v_params);
  if v_res is not null then return v_res; end if;

  perform pg_advisory_xact_lock(hashtextextended('parbon.opening_setup', 0));
  if exists (select 1 from parbon.starting_balances) then
    raise exception 'Starting balances have already been entered' using errcode = 'unique_violation';
  end if;
  if p_bank_paise is null or p_cash_paise is null or p_bank_paise < 0 or p_cash_paise < 0 then
    raise exception 'Opening amounts must be zero or positive'; end if;
  if not exists (select 1 from parbon.app_users where id = p_cash_holder_user_id and is_active) then
    raise exception 'The initial cash holder must be an active user'; end if;

  v_op := parbon.current_operation_id();
  insert into parbon.starting_balances(created_by_user_id, balance_kind, amount_paise, effective_on, operation_id)
  values (v_actor, 'bank', p_bank_paise, p_effective_on, v_op) returning id into v_bank;
  insert into parbon.starting_balances(created_by_user_id, balance_kind, amount_paise, effective_on, cash_holder_user_id, operation_id)
  values (v_actor, 'cash', p_cash_paise, p_effective_on, p_cash_holder_user_id, v_op) returning id into v_cash;

  return parbon.finish_command('enter_starting_balances', p_request_key, v_params, 'starting_balances', v_bank, null,
                              jsonb_build_object('bank_id', v_bank, 'cash_id', v_cash));
end $$;

commit;
