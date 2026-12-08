-- v2.0 Phase 1: One active event at a time, separate Activity list paired with Expense Categories,
-- Volunteer budget suggestions, Treasurer publish + mandatory revision reason, and detailed/simplified budget views.

-- ------------------------------------------------------------------ 1. One active event at a time + closed-event read-only lock
create unique index if not exists events_one_active_uq
  on public.events (organisation_id)
  where status = 'active';

create function app.guard_event_lifecycle() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.status = 'completed' then
    raise exception 'a closed event is read-only' using errcode = '42501';
  end if;
  if new.status = 'active' and exists (
    select 1 from public.events e
    where e.organisation_id = new.organisation_id and e.status = 'active' and e.id <> new.id
  ) then
    raise exception 'only one event can be active at a time; close the current active event first' using errcode = '23505';
  end if;
  return new;
end $$;

create trigger events_lifecycle_guard
  before insert or update on public.events
  for each row execute function app.guard_event_lifecycle();

-- ------------------------------------------------------------------ 2. Activities (budget items) paired with Expense Categories
create table public.activities (
  id                  uuid primary key default gen_random_uuid(),
  organisation_id     uuid not null default app.active_org() references public.organisations (id),
  name                text not null check (btrim(name) <> ''),
  expense_category_id uuid references public.expense_categories (id),
  sort_order          int not null default 100,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now()
);
create unique index activities_name_uq on public.activities (organisation_id, lower(btrim(name)));

create trigger activities_tenant before insert or update on public.activities
  for each row execute function app.enforce_tenant();
create trigger activities_same_org before insert or update on public.activities
  for each row execute function app.check_same_org('expense_category_id:expense_categories');
create trigger activities_audit after insert or update or delete on public.activities
  for each row execute function app.audit_trigger();
create trigger activities_no_delete before delete on public.activities
  for each row execute function app.forbid_change();

-- Backfill activities for existing expense categories in each organisation.
insert into public.activities (organisation_id, name, expense_category_id, sort_order, is_active)
select ec.organisation_id, ec.name, ec.id, ec.sort_order, ec.is_active
from public.expense_categories ec
on conflict do nothing;

-- Manage expense categories (and optionally keep matching activity in sync).
create function public.save_expense_category(
  p_id uuid default null, p_name text default null, p_is_active boolean default true, p_sort_order int default 100, p_sync_activity boolean default true
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := app.active_org();
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if not (app.has_permission('category.manage') or app.has_permission('lookups.manage')) then
    raise exception 'permission denied: category.manage required' using errcode = '42501';
  end if;
  if v_name = '' then raise exception 'category name is required' using errcode = '22004'; end if;
  perform app.audit_ctx('save_expense_category', null);

  if p_id is null then
    insert into public.expense_categories (organisation_id, name, is_active, sort_order)
    values (v_org, v_name, coalesce(p_is_active, true), coalesce(p_sort_order, 100))
    returning id into v_id;
  else
    update public.expense_categories
       set name = v_name, is_active = coalesce(p_is_active, true), sort_order = coalesce(p_sort_order, sort_order)
     where id = p_id and organisation_id = v_org
    returning id into v_id;
    if v_id is null then raise exception 'expense category not found'; end if;
  end if;

  if p_sync_activity then
    if exists (select 1 from public.activities where expense_category_id = v_id and organisation_id = v_org) then
      update public.activities
         set name = v_name, is_active = coalesce(p_is_active, true), sort_order = coalesce(p_sort_order, sort_order)
       where expense_category_id = v_id and organisation_id = v_org;
    else
      insert into public.activities (organisation_id, name, expense_category_id, sort_order, is_active)
      values (v_org, v_name, v_id, coalesce(p_sort_order, 100), coalesce(p_is_active, true))
      on conflict (organisation_id, lower(btrim(name))) do update
        set expense_category_id = v_id, is_active = excluded.is_active, sort_order = excluded.sort_order;
    end if;
  end if;

  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- ------------------------------------------------------------------ 3. Event Activity Budgets (suggestions, publish, revision history)
create table public.event_activity_budgets (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null default app.active_org() references public.organisations (id),
  event_id         uuid not null references public.events (id),
  activity_id      uuid not null references public.activities (id),
  suggested_amount numeric(14,2) check (suggested_amount is null or suggested_amount >= 0),
  suggested_by     uuid references public.profiles (id),
  suggested_at     timestamptz,
  approved_budget  numeric(14,2) not null default 0 check (approved_budget >= 0),
  status           text not null default 'suggested' check (status in ('suggested', 'published')),
  revision         int not null default 1 check (revision >= 1),
  is_current       boolean not null default true,
  revision_reason  text,
  notes            text,
  created_by       uuid default auth.uid(),
  published_by     uuid references public.profiles (id),
  published_at     timestamptz,
  created_at       timestamptz not null default now(),
  unique (event_id, activity_id, revision)
);
create unique index event_activity_budgets_current_uq
  on public.event_activity_budgets (event_id, activity_id) where is_current;

create trigger event_activity_budgets_tenant before insert or update on public.event_activity_budgets
  for each row execute function app.enforce_tenant();
create trigger event_activity_budgets_same_org before insert or update on public.event_activity_budgets
  for each row execute function app.check_same_org('event_id:events', 'activity_id:activities');
create trigger event_activity_budgets_audit after insert or update or delete on public.event_activity_budgets
  for each row execute function app.audit_trigger();

create function app.guard_event_activity_budget() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'budget revisions are history and are never deleted' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    if old.is_current = false and new.is_current = true then
      raise exception 'a retired budget revision cannot be re-activated' using errcode = '42501';
    end if;
    -- Only retiring is_current or updating a suggestion before publishing is permitted.
    if old.status = 'published' and (
         new.event_id, new.activity_id, new.approved_budget, new.revision, new.revision_reason, new.published_by, new.published_at
       ) is distinct from (
         old.event_id, old.activity_id, old.approved_budget, old.revision, old.revision_reason, old.published_by, old.published_at
       ) then
      raise exception 'a published budget revision cannot be overwritten; publish a new revision with a reason' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create trigger event_activity_budgets_guard
  before update or delete on public.event_activity_budgets
  for each row execute function app.guard_event_activity_budget();

-- Volunteer (or Admin) suggests an activity budget amount.
create function public.suggest_activity_budget(
  p_event_id uuid, p_activity_id uuid, p_amount numeric, p_notes text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := app.active_org();
  v_uid uuid := auth.uid();
  v_ev public.events;
  cur public.event_activity_budgets;
  v_id uuid;
begin
  if not (app.has_permission('expense.submit') or app.has_permission('budget.manage')) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if p_amount is null or p_amount < 0 then
    raise exception 'suggested amount cannot be negative' using errcode = '22003';
  end if;
  select * into v_ev from public.events where id = p_event_id and organisation_id = v_org;
  if not found then raise exception 'event not found'; end if;
  if v_ev.status in ('completed', 'cancelled') then
    raise exception 'cannot suggest budget for a % event', v_ev.status using errcode = '55000';
  end if;
  if not exists (select 1 from public.activities where id = p_activity_id and organisation_id = v_org and is_active) then
    raise exception 'unknown or inactive activity';
  end if;

  perform app.audit_ctx('suggest_activity_budget', p_notes);
  select * into cur from public.event_activity_budgets
   where event_id = p_event_id and activity_id = p_activity_id and is_current for update;

  if not found then
    insert into public.event_activity_budgets (
      organisation_id, event_id, activity_id, suggested_amount, suggested_by, suggested_at,
      approved_budget, status, revision, is_current, notes, created_by
    ) values (
      v_org, p_event_id, p_activity_id, p_amount, v_uid, now(),
      0, 'suggested', 1, true, nullif(btrim(coalesce(p_notes, '')), ''), v_uid
    ) returning id into v_id;
  else
    update public.event_activity_budgets
       set suggested_amount = p_amount,
           suggested_by = v_uid,
           suggested_at = now(),
           notes = coalesce(nullif(btrim(coalesce(p_notes, '')), ''), notes)
     where id = cur.id
    returning id into v_id;
  end if;

  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- Treasurer/Admin publishes (initial) or revises (mandatory reason!) an activity budget.
create function public.publish_activity_budget(
  p_event_id uuid, p_activity_id uuid, p_amount numeric, p_reason text default null, p_notes text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := app.active_org();
  v_uid uuid := auth.uid();
  v_ev public.events;
  cur public.event_activity_budgets;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_id uuid;
begin
  perform app.require_permission('budget.manage');
  if p_amount is null or p_amount < 0 then
    raise exception 'budget amount cannot be negative' using errcode = '22003';
  end if;
  select * into v_ev from public.events where id = p_event_id and organisation_id = v_org;
  if not found then raise exception 'event not found'; end if;
  if v_ev.status in ('completed', 'cancelled') then
    raise exception 'cannot change budget of a % event', v_ev.status using errcode = '55000';
  end if;
  if not exists (select 1 from public.activities where id = p_activity_id and organisation_id = v_org and is_active) then
    raise exception 'unknown or inactive activity';
  end if;

  select * into cur from public.event_activity_budgets
   where event_id = p_event_id and activity_id = p_activity_id and is_current for update;

  if found and cur.status = 'published' and v_reason is null then
    raise exception 'a mandatory reason is required when revising a published budget' using errcode = '22004';
  end if;

  perform app.audit_ctx('publish_activity_budget', coalesce(v_reason, p_notes));

  if not found then
    insert into public.event_activity_budgets (
      organisation_id, event_id, activity_id, approved_budget, status, revision, is_current,
      revision_reason, notes, created_by, published_by, published_at
    ) values (
      v_org, p_event_id, p_activity_id, p_amount, 'published', 1, true,
      v_reason, nullif(btrim(coalesce(p_notes, '')), ''), v_uid, v_uid, now()
    ) returning id into v_id;
  elsif cur.status = 'suggested' then
    update public.event_activity_budgets
       set approved_budget = p_amount,
           status = 'published',
           revision_reason = v_reason,
           notes = coalesce(nullif(btrim(coalesce(p_notes, '')), ''), notes),
           published_by = v_uid,
           published_at = now()
     where id = cur.id
    returning id into v_id;
  else
    update public.event_activity_budgets set is_current = false where id = cur.id;
    insert into public.event_activity_budgets (
      organisation_id, event_id, activity_id, suggested_amount, suggested_by, suggested_at,
      approved_budget, status, revision, is_current, revision_reason, notes, created_by, published_by, published_at
    ) values (
      v_org, p_event_id, p_activity_id, cur.suggested_amount, cur.suggested_by, cur.suggested_at,
      p_amount, 'published', cur.revision + 1, true, v_reason,
      coalesce(nullif(btrim(coalesce(p_notes, '')), ''), cur.notes), v_uid, v_uid, now()
    ) returning id into v_id;
  end if;

  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- Manage events cleanly: create planned event, activate when no other is active.
create function public.save_event_v2(
  p_id uuid default null, p_year_id uuid default null, p_event_type_id uuid default null,
  p_name text default null, p_description text default null, p_starts_on date default null, p_ends_on date default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := app.active_org();
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
begin
  perform app.require_permission('event.manage');
  if v_name = '' then raise exception 'event name is required' using errcode = '22004'; end if;
  perform app.audit_ctx('save_event', null);

  if p_id is null then
    if p_year_id is null then raise exception 'year is required' using errcode = '22004'; end if;
    insert into public.events (organisation_id, year_id, event_type_id, name, description, starts_on, ends_on, status, created_by)
    values (v_org, p_year_id, p_event_type_id, v_name, nullif(btrim(coalesce(p_description, '')), ''), p_starts_on, p_ends_on, 'planned', auth.uid())
    returning id into v_id;
  else
    update public.events
       set event_type_id = p_event_type_id,
           name = v_name,
           description = nullif(btrim(coalesce(p_description, '')), ''),
           starts_on = p_starts_on,
           ends_on = p_ends_on
     where id = p_id and organisation_id = v_org
    returning id into v_id;
    if v_id is null then raise exception 'event not found'; end if;
  end if;

  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.activate_event(p_event_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.active_org(); v_ev public.events;
begin
  perform app.require_permission('event.manage');
  select * into v_ev from public.events where id = p_event_id and organisation_id = v_org for update;
  if not found then raise exception 'event not found'; end if;
  if v_ev.status <> 'planned' then
    raise exception 'only a planned event can be activated (it is %)', v_ev.status using errcode = '55000';
  end if;
  perform app.audit_ctx('activate_event', null);
  update public.events set status = 'active' where id = v_ev.id;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ 4. RLS and Grants
alter table public.activities enable row level security;
alter table public.event_activity_budgets enable row level security;
revoke all on public.activities, public.event_activity_budgets from public, anon, authenticated;
grant select on public.activities, public.event_activity_budgets to authenticated;

create policy tenant_isolation on public.activities as restrictive for all to authenticated
  using (organisation_id = app.active_org()) with check (organisation_id = app.active_org());
create policy activities_read on public.activities for select to authenticated
  using (app.is_active_user());

create policy tenant_isolation on public.event_activity_budgets as restrictive for all to authenticated
  using (organisation_id = app.active_org()) with check (organisation_id = app.active_org());
create policy event_activity_budgets_read on public.event_activity_budgets for select to authenticated
  using (app.has_permission('totals.read'));

revoke all on function
  public.save_expense_category(uuid, text, boolean, int, boolean),
  public.suggest_activity_budget(uuid, uuid, numeric, text),
  public.publish_activity_budget(uuid, uuid, numeric, text, text),
  public.save_event_v2(uuid, uuid, uuid, text, text, date, date),
  public.activate_event(uuid)
from public, anon;

grant execute on function
  public.save_expense_category(uuid, text, boolean, int, boolean),
  public.suggest_activity_budget(uuid, uuid, numeric, text),
  public.publish_activity_budget(uuid, uuid, numeric, text, text),
  public.save_event_v2(uuid, uuid, uuid, text, text, date, date),
  public.activate_event(uuid)
to authenticated;
