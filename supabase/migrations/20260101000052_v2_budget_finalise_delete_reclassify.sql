-- Event budgets get a draft stage and a finalised stage.
--   Draft:     groups and categories can be added, renamed, deleted; planned amounts edited. The budget plan is not yet a record of anything,
--              so a draft group or category can really be deleted (expenses are never touched, and a category with an expense cannot be deleted).
--   Finalised: nothing can be added, deleted or hidden. Planned amounts can still be re-assigned and everything can be renamed. One-way.
-- Actual figures (paid, committed, pending, available) are shown only once the budget is finalised.
-- Also: a reviewed, audited way to move old expenses (filed on old year-wide categories) onto the new event categories.

alter table public.events add column budget_finalised_at timestamptz, add column budget_finalised_by uuid references public.profiles (id);

-- Hard deletes stay forbidden everywhere except a draft budget's own plan rows (set only inside the budget delete functions).
create or replace function app.forbid_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_table_name in ('expense_categories', 'budget_lines') and coalesce(current_setting('app.budget_draft_delete', true), '') = 'on' then
    return old;
  end if;
  raise exception 'rows in % are never deleted: deactivate or void them instead', tg_table_name using errcode = '42501';
end $$;

drop function app.budget_event(uuid);
create function app.budget_event(p_event_id uuid, p_structural boolean default false) returns public.events
language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  perform app.require_permission('budget.manage');
  select * into e from public.events where id = p_event_id and organisation_id = app.active_org();
  if not found then raise exception 'event not found'; end if;
  if e.status in ('completed', 'cancelled') then raise exception 'the budget of a % event cannot change', e.status using errcode = '55000'; end if;
  if p_structural and e.budget_finalised_at is not null then
    raise exception 'the budget is finalised: categories cannot be added, deleted or hidden' using errcode = '55000';
  end if;
  return e;
end $$;

create or replace function public.budget_save_group(p_event_id uuid, p_name text, p_group_id uuid default null, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare e public.events; v_id uuid;
begin
  e := app.budget_event(p_event_id, p_group_id is null);
  if nullif(btrim(coalesce(p_name, '')), '') is null then raise exception 'a group needs a name' using errcode = '22004'; end if;
  if p_group_id is not null and e.budget_finalised_at is not null
     and exists (select 1 from public.expense_categories where id = p_group_id and is_active is distinct from p_active) then
    raise exception 'the budget is finalised: categories cannot be added, deleted or hidden' using errcode = '55000';
  end if;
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

create or replace function public.budget_save_line(p_group_id uuid, p_name text, p_amount numeric, p_vendor_id uuid default null, p_line_id uuid default null, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare g public.expense_categories; e public.events; v_id uuid;
begin
  select * into g from public.expense_categories where id = p_group_id and event_id is not null and parent_id is null and not is_misc and organisation_id = app.active_org();
  if not found then raise exception 'group not found'; end if;
  e := app.budget_event(g.event_id, p_line_id is null);
  if nullif(btrim(coalesce(p_name, '')), '') is null then raise exception 'a category needs a name' using errcode = '22004'; end if;
  if p_line_id is not null and e.budget_finalised_at is not null
     and exists (select 1 from public.expense_categories where id = p_line_id and is_active is distinct from p_active) then
    raise exception 'the budget is finalised: categories cannot be added, deleted or hidden' using errcode = '55000';
  end if;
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

create or replace function public.budget_save_misc(p_event_id uuid, p_amount numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare e public.events; v_id uuid; v_name text := app.setting_text('budget.misc_name');
begin
  e := app.budget_event(p_event_id);
  perform app.audit_ctx('budget_save_misc', null);
  select id into v_id from public.expense_categories where event_id = e.id and is_misc;
  if v_id is null then
    if e.budget_finalised_at is not null then raise exception 'the budget is finalised: categories cannot be added, deleted or hidden' using errcode = '55000'; end if;
    if v_name is null then raise exception 'set the budget.misc_name setting first' using errcode = '22023'; end if;
    insert into public.expense_categories (name, event_id, is_misc, sort_order) values (v_name, e.id, true, 1000000) returning id into v_id;
  end if;
  perform app.set_planned_amount(e.year_id, v_id, p_amount);
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- ------------------------------------------------------------------ delete (draft only)
create function app.budget_drop_category(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.expense_categories;
begin
  select * into c from public.expense_categories where id = p_id;
  if exists (select 1 from public.expenses where category_id = p_id) then
    raise exception '% already has expenses and cannot be deleted', c.name using errcode = '55000';
  end if;
  if exists (select 1 from public.journal_lines where category_id = p_id) then
    raise exception '% already has ledger entries and cannot be deleted', c.name using errcode = '55000';
  end if;
  perform set_config('app.budget_draft_delete', 'on', true);
  update public.ledger_accounts set category_id = null, is_active = false where category_id = p_id;
  delete from public.budget_lines where category_id = p_id;
  delete from public.expense_categories where id = p_id;
  perform set_config('app.budget_draft_delete', '', true);
exception when foreign_key_violation then
  perform set_config('app.budget_draft_delete', '', true);
  raise exception '% is used elsewhere (for example in an approval rule) and cannot be deleted', c.name using errcode = '23503';
end $$;

create function public.budget_delete_line(p_line_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.expense_categories;
begin
  select * into c from public.expense_categories where id = p_line_id and parent_id is not null and not is_misc and organisation_id = app.active_org();
  if not found then raise exception 'category not found'; end if;
  perform app.budget_event(c.event_id, true);
  perform app.audit_ctx('budget_delete_line', c.name);
  perform app.budget_drop_category(c.id);
  perform app.audit_ctx(null, null);
end $$;

create function public.budget_delete_group(p_group_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare g public.expense_categories; k uuid;
begin
  select * into g from public.expense_categories where id = p_group_id and event_id is not null and parent_id is null and not is_misc and organisation_id = app.active_org();
  if not found then raise exception 'group not found'; end if;
  perform app.budget_event(g.event_id, true);
  perform app.audit_ctx('budget_delete_group', g.name);
  for k in select id from public.expense_categories where parent_id = g.id loop perform app.budget_drop_category(k); end loop;
  perform app.budget_drop_category(g.id);
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ finalise (one-way)
create function public.budget_finalise(p_event_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  e := app.budget_event(p_event_id, true);
  perform app.audit_ctx('budget_finalise', null);
  update public.events set budget_finalised_at = now(), budget_finalised_by = auth.uid() where id = e.id;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ the Budget screen's numbers; actuals only once finalised
drop view public.v_event_budget;
create view public.v_event_budget with (security_invoker = true) as
select ev.id as event_id, ev.year_id, ev.organisation_id, (ev.budget_finalised_at is not null) as finalised,
       coalesce(p.id, c.id) as group_id, coalesce(p.name, c.name) as group_name, coalesce(p.sort_order, c.sort_order) as group_sort,
       c.id as category_id, c.name as category, c.is_misc, c.is_active, c.sort_order, c.default_vendor_id,
       coalesce(bl.budget_amount, 0)::numeric(14,2) as planned,
       case when ev.budget_finalised_at is not null then x.paid end as paid,
       case when ev.budget_finalised_at is not null then x.committed end as committed,
       case when ev.budget_finalised_at is not null then x.pending end as pending,
       case when ev.budget_finalised_at is not null then (coalesce(bl.budget_amount, 0) - x.paid - x.committed)::numeric(14,2) end as available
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

-- ------------------------------------------------------------------ moving old expenses onto the new event categories
-- Preview: for each expense still filed on an old (year-wide) category, the best new category of its own event, with how sure we are.
-- Score: same name 100, one name inside the other 80, the new category's name appears in the description 70, same vendor as the default vendor 60.
-- 'high' (80+) and 'medium' (60-79) have exactly one best match; 'ambiguous' has several equal best matches; 'none' has no match or no event.
create function public.budget_reclassify_preview(p_year_id uuid) returns table (
  expense_id uuid, doc_no text, description text, bill_amount numeric, bill_date date, old_category text, event_id uuid, event_name text,
  suggested_category_id uuid, suggested_group text, suggested_category text, score int, confidence text)
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.active_org();
begin
  perform app.require_permission('budget.manage');
  return query
  with legacy as (
    select x.id, x.doc_no, x.description, x.bill_amount, x.bill_date, x.vendor_id, x.event_id, oc.name as old_name
      from public.expenses x join public.expense_categories oc on oc.id = x.category_id
     where x.organisation_id = v_org and x.year_id = p_year_id and oc.event_id is null and x.status not in ('draft', 'rejected', 'cancelled')),
  scored as (
    select l.id as eid, c.id as cid, c.name as cname, g.name as gname,
           greatest(
             case when lower(c.name) = lower(l.old_name) then 100 end,
             case when position(lower(c.name) in lower(l.old_name)) > 0 or position(lower(l.old_name) in lower(c.name)) > 0 then 80 end,
             case when position(lower(c.name) in lower(l.description)) > 0 then 70 end,
             case when c.default_vendor_id is not null and c.default_vendor_id = l.vendor_id then 60 end) as sc
      from legacy l
      join public.expense_categories c on c.event_id = l.event_id and c.parent_id is not null and c.is_active
      join public.expense_categories g on g.id = c.parent_id),
  best as (
    select s.*, max(s.sc) over (partition by s.eid) as top, count(*) filter (where s.sc is not null) over (partition by s.eid, s.sc) as ties,
           row_number() over (partition by s.eid order by s.sc desc nulls last, s.cname) as rn
      from scored s)
  select l.id, l.doc_no, l.description, l.bill_amount, l.bill_date, l.old_name, l.event_id, ev.name,
         case when b.sc is not null and b.ties = 1 then b.cid end, case when b.sc is not null and b.ties = 1 then b.gname end,
         case when b.sc is not null and b.ties = 1 then b.cname end, b.sc,
         case when b.sc is null then 'none' when b.ties > 1 then 'ambiguous' when b.sc >= 80 then 'high' else 'medium' end
    from legacy l left join public.events ev on ev.id = l.event_id
    left join best b on b.eid = l.id and b.rn = 1
   order by l.bill_date, l.doc_no;
end $$;

-- Apply the moves the treasurer approved: [{ "expense_id": uuid, "category_id": uuid }, ...]. Only the category changes (never amount, date, vendor or payee).
-- What was already paid is moved in the ledger with a balancing journal from the old category to the new one, so reports stay exact.
create function public.budget_reclassify_expenses(p_moves jsonb, p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.active_org(); m jsonb; x public.expenses; oc public.expense_categories; nc public.expense_categories; v_paid numeric; v_n int := 0;
begin
  perform app.require_permission('budget.manage');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required to move expenses' using errcode = '22004'; end if;
  perform app.audit_ctx('budget_reclassify_expenses', p_reason);
  for m in select * from jsonb_array_elements(p_moves) loop
    select * into x from public.expenses where id = (m ->> 'expense_id')::uuid and organisation_id = v_org for update;
    if not found then raise exception 'expense not found'; end if;
    select * into oc from public.expense_categories where id = x.category_id;
    if oc.event_id is not null then raise exception '% is already on an event category', x.doc_no using errcode = '23514'; end if;
    select * into nc from public.expense_categories where id = (m ->> 'category_id')::uuid and organisation_id = v_org;
    if not found or nc.parent_id is null or nc.event_id is distinct from x.event_id then
      raise exception '% can only move to a category of its own event', x.doc_no using errcode = '23514';
    end if;
    select coalesce(sum(amount), 0) into v_paid from public.expense_payments where expense_id = x.id and status = 'posted';
    perform set_config('app.post_pay_correct', 'on', true);
    update public.expenses set category_id = nc.id where id = x.id;
    perform set_config('app.post_pay_correct', '', true);
    if v_paid > 0 then
      perform app.post_journal(v_org, app.local_today(), x.year_id, 'moved ' || x.doc_no || ' to ' || nc.name, 'reclassify', x.id, null, null,
        'reclass:' || x.id || ':' || nc.id,
        jsonb_build_array(
          jsonb_build_object('account', app.ledger_acct_for_category(v_org, nc.id), 'debit', v_paid, 'category_id', nc.id, 'event_id', x.event_id),
          jsonb_build_object('account', app.ledger_acct_for_category(v_org, oc.id), 'credit', v_paid, 'category_id', oc.id, 'event_id', x.event_id)));
    end if;
    v_n := v_n + 1;
  end loop;
  perform app.audit_ctx(null, null);
  return v_n;
end $$;

revoke all on function public.budget_delete_line(uuid), public.budget_delete_group(uuid), public.budget_finalise(uuid),
  public.budget_reclassify_preview(uuid), public.budget_reclassify_expenses(jsonb, text) from public, anon;
grant execute on function public.budget_delete_line(uuid), public.budget_delete_group(uuid), public.budget_finalise(uuid),
  public.budget_reclassify_preview(uuid), public.budget_reclassify_expenses(jsonb, text) to authenticated;
