-- =============================================================================
-- Parbon v1 / 022_budget_module_enhancements.sql
-- Budget Management module. Smallest incremental change; the 18-table schema keeps its tables.
--
-- Genuine gaps found in 001-021 (everything else is reused as is):
--   1. A budget could not be finalised or unlocked. There was no persistent flag and nothing enforced it.
--      -> events.budget_locked_at / budget_locked_by_user_id, finalise_budget, unlock_budget, and the category
--         guard triggers now refuse every insert/update while the budget is locked (or the event is closed).
--   2. Categories could not be renamed.                       -> rename_budget_parent / rename_budget_child
--   3. A parent category with no children was invisible (v_budget_categories inner-joins children), so a
--      new parent could never be seen or given its first child.  -> v_budget_parents
--   4. set_category_allocation wrote an audit row even when the amount did not change, and did not check the
--      lock under a row lock.                                     -> re-created, same signature
-- Not added on purpose: category REMOVAL. The tables carry a block_delete trigger and the expense/claim
-- foreign keys are RESTRICT, so removal is not a supported operation. The UI does not offer it.
-- Idempotent where practical; safe to apply once on a database that has 001-021.
-- =============================================================================
begin;

-- 1. Persistent budget lock ---------------------------------------------------------------
alter table parbon.events
  add column if not exists budget_locked_at timestamptz,
  add column if not exists budget_locked_by_user_id uuid references parbon.app_users (id) on delete restrict;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'events_budget_lock_ck') then
    alter table parbon.events add constraint events_budget_lock_ck
      check ((budget_locked_at is null) = (budget_locked_by_user_id is null));
  end if;
end $$;

-- The lock state is part of the event list the app already reads (new columns go last).
create or replace view parbon.v_events_by_year with (security_barrier = true) as
  select fy.year_number, e.id as event_id, e.name as event_name, e.status,
         e.starts_on, e.activated_at, e.closed_at, e.copied_from_event_id,
         e.budget_locked_at
  from parbon.events e join parbon.financial_years fy on fy.id = e.financial_year_id
  where parbon.can_see_event(e.id);

-- Takes a SHARE lock on the event so a concurrent finalise (FOR UPDATE) serialises with every category write.
create or replace function parbon.assert_budget_editable(p_event_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_status parbon.event_status; v_locked timestamptz;
begin
  select status, budget_locked_at into v_status, v_locked from parbon.events where id = p_event_id for share;
  if not found then raise exception 'Event % does not exist', p_event_id; end if;
  if v_status = 'closed' then
    raise exception 'Closed events are read-only' using errcode = 'check_violation';
  end if;
  if v_locked is not null then
    raise exception 'The budget is finalised. Unlock it with a reason before changing categories or allocations'
      using errcode = 'check_violation';
  end if;
end $$;
revoke all on function parbon.assert_budget_editable(uuid) from public;

create or replace function parbon.guard_parent_category() returns trigger
language plpgsql as $$
begin
  perform parbon.assert_budget_editable(new.event_id);
  if tg_op = 'UPDATE' and new.event_id <> old.event_id then
    raise exception 'A category cannot move to another event'; end if;
  return new;
end $$;

create or replace function parbon.guard_child_category() returns trigger
language plpgsql as $$
declare v_event uuid;
begin
  select event_id into v_event from parbon.budget_parent_categories where id = new.parent_category_id;
  perform parbon.assert_budget_editable(v_event);
  if tg_op = 'UPDATE' and new.parent_category_id <> old.parent_category_id then
    raise exception 'A category cannot move to another parent'; end if;
  return new;
end $$;

create or replace function parbon.finalise_budget(p_event_id uuid, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid; v_params jsonb; v_res jsonb; e parbon.events; v_children integer; v_blank integer; v_total bigint;
begin
  v_actor := parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('e', p_event_id);
  v_res := parbon.begin_command('finalise_budget', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  select * into e from parbon.events where id = p_event_id for update;
  if not found then raise exception 'Event not found'; end if;
  if e.status = 'closed' then raise exception 'Closed events are read-only' using errcode = 'check_violation'; end if;
  if e.budget_locked_at is not null then raise exception 'The budget is already finalised'; end if;
  select count(*), count(*) filter (where c.planned_amount_paise is null), coalesce(sum(c.planned_amount_paise), 0)
    into v_children, v_blank, v_total
  from parbon.budget_child_categories c
  join parbon.budget_parent_categories p on p.id = c.parent_category_id where p.event_id = p_event_id;
  update parbon.events set budget_locked_at = now(), budget_locked_by_user_id = v_actor where id = p_event_id;
  perform parbon.log_detail('budget_finalised', 'event', p_event_id, null, null,
    jsonb_build_object('total_planned_paise', v_total, 'child_categories', v_children, 'blank_allocations', v_blank));
  return parbon.finish_command('finalise_budget', p_request_key, v_params, 'event', p_event_id, null,
    jsonb_build_object('event_id', p_event_id, 'total_planned_paise', v_total,
                       'child_categories', v_children, 'blank_allocations', v_blank));
end $$;

create or replace function parbon.unlock_budget(p_event_id uuid, p_reason text, p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_params jsonb; v_res jsonb; e parbon.events;
begin
  perform parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('e', p_event_id, 'r', p_reason);
  v_res := parbon.begin_command('unlock_budget', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'A reason is required to unlock the budget'; end if;
  select * into e from parbon.events where id = p_event_id for update;
  if not found then raise exception 'Event not found'; end if;
  if e.status = 'closed' then raise exception 'Closed events are read-only' using errcode = 'check_violation'; end if;
  if e.budget_locked_at is null then raise exception 'The budget is not finalised'; end if;
  update parbon.events set budget_locked_at = null, budget_locked_by_user_id = null where id = p_event_id;
  perform parbon.log_detail('budget_unlocked', 'event', p_event_id, btrim(p_reason), null, null);
  return parbon.finish_command('unlock_budget', p_request_key, v_params, 'event', p_event_id, btrim(p_reason),
    jsonb_build_object('event_id', p_event_id));
end $$;

-- 2. Rename --------------------------------------------------------------------------------
create or replace function parbon.rename_budget_parent(p_parent_category_id uuid, p_name text, p_request_key text default null)
returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_params jsonb; v_res jsonb; v_old text;
begin
  perform parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('p', p_parent_category_id, 'n', p_name);
  v_res := parbon.begin_command('rename_budget_parent', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  select name into v_old from parbon.budget_parent_categories where id = p_parent_category_id for update;
  if not found then raise exception 'Category not found'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Enter a category name'; end if;
  if btrim(p_name) = v_old then
    return jsonb_build_object('parent_category_id', p_parent_category_id, 'unchanged', true);
  end if;
  update parbon.budget_parent_categories set name = btrim(p_name) where id = p_parent_category_id;
  perform parbon.log_detail('category_renamed', 'budget_category', p_parent_category_id, null,
    jsonb_build_object('name', v_old), jsonb_build_object('name', btrim(p_name)));
  return parbon.finish_command('rename_budget_parent', p_request_key, v_params, 'budget_category', p_parent_category_id, null,
    jsonb_build_object('parent_category_id', p_parent_category_id));
end $$;

create or replace function parbon.rename_budget_child(p_child_category_id uuid, p_name text, p_request_key text default null)
returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_params jsonb; v_res jsonb; v_old text;
begin
  perform parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('c', p_child_category_id, 'n', p_name);
  v_res := parbon.begin_command('rename_budget_child', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  select name into v_old from parbon.budget_child_categories where id = p_child_category_id for update;
  if not found then raise exception 'Category not found'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Enter a category name'; end if;
  if btrim(p_name) = v_old then
    return jsonb_build_object('child_category_id', p_child_category_id, 'unchanged', true);
  end if;
  update parbon.budget_child_categories set name = btrim(p_name) where id = p_child_category_id;
  perform parbon.log_detail('category_renamed', 'budget_category', p_child_category_id, null,
    jsonb_build_object('name', v_old), jsonb_build_object('name', btrim(p_name)));
  return parbon.finish_command('rename_budget_child', p_request_key, v_params, 'budget_category', p_child_category_id, null,
    jsonb_build_object('child_category_id', p_child_category_id));
end $$;

-- 3. Parents with no children are visible to the roles that may see the event -------------------
create or replace view parbon.v_budget_parents with (security_barrier = true) as
  select p.event_id, p.id as parent_category_id, p.name as parent_name, p.created_at,
         (select count(*) from parbon.budget_child_categories c where c.parent_category_id = p.id)::integer as child_count
  from parbon.budget_parent_categories p
  where parbon.can_see_event(p.event_id);

-- 4. Allocation: same signature; skip unchanged values; lock checked under the event share lock -----
create or replace function parbon.set_category_allocation(p_child_category_id uuid, p_planned_amount_paise bigint,
  p_request_key text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_params jsonb; v_res jsonb; v_old bigint;
begin
  perform parbon.require_user(array['treasurer_admin']::parbon.user_role[]);
  v_params := jsonb_build_object('c', p_child_category_id, 'a', p_planned_amount_paise);
  v_res := parbon.begin_command('set_category_allocation', p_request_key, v_params);
  if v_res is not null then return v_res; end if;
  if p_planned_amount_paise is not null and p_planned_amount_paise < 0 then
    raise exception 'An allocation cannot be negative'; end if;
  select planned_amount_paise into v_old from parbon.budget_child_categories where id = p_child_category_id for update;
  if not found then raise exception 'Category not found'; end if;
  perform parbon.assert_budget_editable(parbon.category_event(p_child_category_id));
  if v_old is not distinct from p_planned_amount_paise then
    return jsonb_build_object('child_category_id', p_child_category_id, 'unchanged', true);
  end if;
  update parbon.budget_child_categories set planned_amount_paise = p_planned_amount_paise where id = p_child_category_id;
  perform parbon.log_detail('allocation_changed', 'budget_category', p_child_category_id, null,
                           jsonb_build_object('planned_amount_paise', v_old),
                           jsonb_build_object('planned_amount_paise', p_planned_amount_paise));
  return parbon.finish_command('set_category_allocation', p_request_key, v_params, 'budget_category', p_child_category_id, null,
                              jsonb_build_object('child_category_id', p_child_category_id));
end $$;

-- 5. Budget history for auditors: old/new budget values and who changed them, without a new table ----
-- v_change_history shows before/after JSON to the Treasurer only (a blanket rule). Planned amounts and category names
-- are already visible to every role that can see the event, so a narrow projection of the budget actions can be
-- shown to auditors too. Only explicitly named budget fields leave this view, never the raw JSON.
-- Treasurer and auditor: values + actor name. Volunteer: only their own actions, no values, no actor name (unchanged rule).
create or replace view parbon.v_budget_history with (security_barrier = true) as
  select x.id, x.event_id, x.action, x.entity_kind, x.entity_id, x.actor_user_id, x.actor_name, x.changed_at, x.reason,
         case when x.can_values then case x.action
           when 'allocation_changed' then jsonb_build_object('planned_amount_paise', x.before_data -> 'planned_amount_paise')
           when 'category_renamed'   then jsonb_build_object('name', x.before_data -> 'name') end end as before_data,
         case when x.can_values then case x.action
           when 'allocation_changed' then jsonb_build_object('planned_amount_paise', x.after_data -> 'planned_amount_paise')
           when 'category_renamed'   then jsonb_build_object('name', x.after_data -> 'name')
           when 'budget_finalised'   then jsonb_build_object('total_planned_paise', x.after_data -> 'total_planned_paise') end end as after_data
  from (
    select h.id, h.action, h.entity_kind, h.entity_id, h.actor_user_id, h.changed_at, h.reason, h.before_data, h.after_data,
           case when h.entity_kind = 'event' then h.entity_id
                else coalesce((select bp.event_id from parbon.budget_parent_categories bp where bp.id = h.entity_id),
                              parbon.category_event(h.entity_id)) end as event_id,
           parbon.current_user_role() in ('treasurer_admin', 'member_auditor') as can_values,
           case when parbon.current_user_role() in ('treasurer_admin', 'member_auditor')
                then (select c.display_name from parbon.app_users u join parbon.contacts c on c.id = u.contact_id where u.id = h.actor_user_id) end as actor_name
    from parbon.change_history h
    where h.entity_kind in ('budget_category', 'event')
      and h.action in ('allocation_changed', 'category_renamed', 'add_parent_category', 'add_child_category',
                       'budget_finalised', 'budget_unlocked', 'copy_event')
  ) x
  where x.event_id is not null
    and parbon.can_see_event(x.event_id)
    and case parbon.current_user_role()
          when 'treasurer_admin' then true
          when 'member_auditor'  then true
          when 'volunteer'       then x.actor_user_id = parbon.current_user_id()
          else false end;

-- Grants (new functions are not covered by the 014 loop) ------------------------------------------
grant select on parbon.v_budget_parents, parbon.v_budget_history to parbon_app;
grant execute on function
  parbon.finalise_budget(uuid, text),
  parbon.unlock_budget(uuid, text, text),
  parbon.rename_budget_parent(uuid, text, text),
  parbon.rename_budget_child(uuid, text, text)
to parbon_app;

commit;
