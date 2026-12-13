-- Budgets belong to an event. Inside an event: parent groups, each holding child categories with a planned amount and an optional
-- default vendor, plus one standalone "miscellaneous" line. There is no year-wide category. A category is an `expense_categories`
-- row that carries an event (`event_id`); its planned amount is its current `budget_lines` row, so every report, view and approval rule
-- that already reads budgets keeps working. Old categories (no event) are untouched and old expenses keep them for now.

alter table public.expense_categories
  add column event_id          uuid references public.events (id),
  add column parent_id         uuid references public.expense_categories (id),
  add column is_misc           boolean not null default false,
  add column default_vendor_id uuid references public.vendors (id);

alter table public.expense_categories add constraint expense_categories_shape check (
  (event_id is null and parent_id is null and not is_misc and default_vendor_id is null)
  or (event_id is not null and not (is_misc and parent_id is not null)));

drop index public.expense_categories_name_uq;
create unique index expense_categories_name_uq on public.expense_categories
  (organisation_id, coalesce(event_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
create unique index expense_categories_one_misc_uq on public.expense_categories (event_id) where is_misc;
create index expense_categories_event_idx on public.expense_categories (event_id, parent_id);

create trigger expense_categories_budget_same_org before insert or update on public.expense_categories
  for each row execute function app.check_same_org('event_id:events', 'parent_id:expense_categories', 'default_vendor_id:vendors');

-- Shape rules: a child hangs under a parent of the same event; the miscellaneous line has no children; only two levels.
create function app.expense_category_shape() returns trigger language plpgsql set search_path = '' as $$
declare p public.expense_categories;
begin
  if new.parent_id is not null then
    select * into p from public.expense_categories where id = new.parent_id;
    if p.event_id is distinct from new.event_id then raise exception 'a child category belongs to the same event as its parent' using errcode = '23514'; end if;
    if p.parent_id is not null then raise exception 'categories have two levels: a parent and its children' using errcode = '23514'; end if;
    if p.is_misc then raise exception 'the miscellaneous line has no child categories' using errcode = '23514'; end if;
  end if;
  return new;
end $$;
create trigger expense_categories_shape_guard before insert or update on public.expense_categories
  for each row execute function app.expense_category_shape();

-- An expense on an event category carries that event, and is filed on a child category or the miscellaneous line, never on a parent group.
create function app.expense_budget_guard() returns trigger language plpgsql set search_path = '' as $$
declare c public.expense_categories;
begin
  select * into c from public.expense_categories where id = new.category_id;
  if c.event_id is null then return new; end if;
  if c.parent_id is null and not c.is_misc then
    raise exception 'choose a child category (or miscellaneous), not a parent group' using errcode = '23514';
  end if;
  if new.event_id is null then new.event_id := c.event_id;
  elsif new.event_id <> c.event_id then raise exception 'the category belongs to a different event' using errcode = '23514'; end if;
  return new;
end $$;
create trigger expenses_budget_guard before insert or update of category_id, event_id on public.expenses
  for each row execute function app.expense_budget_guard();

-- ------------------------------------------------------------------ planned amount: versioned, set by the Admin, no approval step
create function app.set_planned_amount(p_year_id uuid, p_category_id uuid, p_amount numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); cur public.budget_lines;
begin
  if p_amount is null or p_amount < 0 then raise exception 'a planned amount cannot be negative' using errcode = '22003'; end if;
  select * into cur from public.budget_lines where year_id = p_year_id and category_id = p_category_id and is_current for update;
  if found and cur.budget_amount = p_amount and cur.approved_by is not null then return; end if;
  if found then update public.budget_lines set is_current = false where id = cur.id; end if;
  insert into public.budget_lines (year_id, category_id, budget_amount, version, created_by, approved_by, approved_at)
  values (p_year_id, p_category_id, p_amount, coalesce(cur.version, 0) + 1, v_uid, v_uid, now());
end $$;

create function app.budget_event(p_event_id uuid) returns public.events language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  perform app.require_permission('budget.manage');
  select * into e from public.events where id = p_event_id and organisation_id = app.active_org();
  if not found then raise exception 'event not found'; end if;
  if e.status in ('completed', 'cancelled') then raise exception 'the budget of a % event cannot change', e.status using errcode = '55000'; end if;
  return e;
end $$;

create function public.budget_save_group(p_event_id uuid, p_name text, p_group_id uuid default null, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare e public.events; v_id uuid;
begin
  e := app.budget_event(p_event_id);
  if nullif(btrim(coalesce(p_name, '')), '') is null then raise exception 'a group needs a name' using errcode = '22004'; end if;
  perform app.audit_ctx('budget_save_group', null);
  if p_group_id is null then
    insert into public.expense_categories (name, event_id, sort_order)
    values (btrim(p_name), e.id, coalesce((select max(sort_order) + 10 from public.expense_categories where event_id = e.id), 100)) returning id into v_id;
  else
    update public.expense_categories set name = btrim(p_name), is_active = p_active
     where id = p_group_id and event_id = e.id and parent_id is null and not is_misc returning id into v_id;
    if v_id is null then raise exception 'group not found'; end if;
  end if;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.budget_save_line(p_group_id uuid, p_name text, p_amount numeric, p_vendor_id uuid default null, p_line_id uuid default null, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare g public.expense_categories; e public.events; v_id uuid;
begin
  select * into g from public.expense_categories where id = p_group_id and event_id is not null and parent_id is null and not is_misc and organisation_id = app.active_org();
  if not found then raise exception 'group not found'; end if;
  e := app.budget_event(g.event_id);
  if nullif(btrim(coalesce(p_name, '')), '') is null then raise exception 'a category needs a name' using errcode = '22004'; end if;
  perform app.audit_ctx('budget_save_line', null);
  if p_line_id is null then
    insert into public.expense_categories (name, event_id, parent_id, default_vendor_id, sort_order)
    values (btrim(p_name), e.id, g.id, p_vendor_id, coalesce((select max(sort_order) + 10 from public.expense_categories where parent_id = g.id), 100)) returning id into v_id;
  else
    update public.expense_categories set name = btrim(p_name), default_vendor_id = p_vendor_id, is_active = p_active
     where id = p_line_id and parent_id = g.id returning id into v_id;
    if v_id is null then raise exception 'category not found'; end if;
  end if;
  perform app.set_planned_amount(e.year_id, v_id, p_amount);
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.budget_save_misc(p_event_id uuid, p_amount numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare e public.events; v_id uuid; v_name text := app.setting_text('budget.misc_name');
begin
  e := app.budget_event(p_event_id);
  perform app.audit_ctx('budget_save_misc', null);
  select id into v_id from public.expense_categories where event_id = e.id and is_misc;
  if v_id is null then
    if v_name is null then raise exception 'set the budget.misc_name setting first' using errcode = '22023'; end if;
    insert into public.expense_categories (name, event_id, is_misc, sort_order) values (v_name, e.id, true, 1000000) returning id into v_id;
  end if;
  perform app.set_planned_amount(e.year_id, v_id, p_amount);
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

revoke all on function public.budget_save_group(uuid, text, uuid, boolean), public.budget_save_line(uuid, text, numeric, uuid, uuid, boolean), public.budget_save_misc(uuid, numeric) from public, anon;
grant execute on function public.budget_save_group(uuid, text, uuid, boolean), public.budget_save_line(uuid, text, numeric, uuid, uuid, boolean), public.budget_save_misc(uuid, numeric) to authenticated;

-- ------------------------------------------------------------------ the Budget screen's numbers, one row per child category / miscellaneous line
-- Paid = money out. Committed = approved but not paid. Pending approval = submitted and waiting for a decision. Each amount sits in exactly one of them.
create view public.v_event_budget with (security_invoker = true) as
select ev.id as event_id, ev.year_id, ev.organisation_id,
       coalesce(p.id, c.id) as group_id, coalesce(p.name, c.name) as group_name, coalesce(p.sort_order, c.sort_order) as group_sort,
       c.id as category_id, c.name as category, c.is_misc, c.is_active, c.sort_order, c.default_vendor_id,
       coalesce(bl.budget_amount, 0)::numeric(14,2) as planned,
       x.paid, x.committed, x.pending,
       (coalesce(bl.budget_amount, 0) - x.paid - x.committed)::numeric(14,2) as available
from public.events ev
join public.expense_categories c on c.event_id = ev.id and (c.parent_id is not null or c.is_misc)
left join public.expense_categories p on p.id = c.parent_id
left join public.budget_lines bl on bl.category_id = c.id and bl.is_current and bl.approved_by is not null
cross join lateral (select
  coalesce((select sum(pay.amount) from public.expense_payments pay join public.expenses e on e.id = pay.expense_id
             where e.category_id = c.id and pay.status = 'posted'), 0)::numeric(14,2) as paid,
  coalesce((select sum(e.bill_amount - coalesce((select sum(pay.amount) from public.expense_payments pay where pay.expense_id = e.id and pay.status = 'posted'), 0))
             from public.expenses e where e.category_id = c.id and e.status = 'approved' and e.expense_kind <> 'reimbursement'), 0)::numeric(14,2) as committed,
  (coalesce((select sum(r.amount) from public.expense_reimbursements r join public.expenses e on e.id = r.expense_id
              where e.category_id = c.id and r.status in ('pending_approval', 'pending_disbursement')), 0)
   + coalesce((select sum(e.bill_amount) from public.expenses e
                where e.category_id = c.id and e.status in ('submitted', 'pending_verification') and e.expense_kind <> 'reimbursement'), 0))::numeric(14,2) as pending
) x;
revoke all on public.v_event_budget from public, anon, authenticated;
grant select on public.v_event_budget to authenticated;

-- ------------------------------------------------------------------ the expense form's card, now with Committed split out of Pending
create or replace function public.category_budget_summary(p_year_id uuid, p_category_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.active_org(); v_budget numeric; v_paid numeric := 0; v_committed numeric := 0; v_pending numeric := 0;
begin
  if not (app.has_permission('expense.submit') or app.has_permission('expense.approve')) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select bl.budget_amount into v_budget from public.budget_lines bl
   where bl.organisation_id = v_org and bl.year_id = p_year_id and bl.category_id = p_category_id and bl.is_current and bl.approved_by is not null;
  select coalesce(sum(p.amount), 0) into v_paid
    from public.expense_payments p join public.expenses e on e.id = p.expense_id
   where e.organisation_id = v_org and e.year_id = p_year_id and e.category_id = p_category_id and p.status = 'posted';
  select coalesce(sum(e.bill_amount - coalesce((select sum(p.amount) from public.expense_payments p where p.expense_id = e.id and p.status = 'posted'), 0)), 0) into v_committed
    from public.expenses e
   where e.organisation_id = v_org and e.year_id = p_year_id and e.category_id = p_category_id and e.status = 'approved' and e.expense_kind <> 'reimbursement';
  select coalesce(sum(c.amount), 0) into v_pending
    from public.expense_reimbursements c join public.expenses e on e.id = c.expense_id
   where e.organisation_id = v_org and e.year_id = p_year_id and e.category_id = p_category_id and c.status in ('pending_approval', 'pending_disbursement');
  select v_pending + coalesce(sum(e.bill_amount), 0) into v_pending
    from public.expenses e
   where e.organisation_id = v_org and e.year_id = p_year_id and e.category_id = p_category_id and e.expense_kind <> 'reimbursement'
     and e.status in ('submitted', 'pending_verification');
  return jsonb_build_object('budget', v_budget, 'paid', v_paid, 'committed', v_committed, 'pending', v_pending);
end $$;
