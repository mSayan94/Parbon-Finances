-- Release 2: configurable approval policies, and budget availability (approved - actual - committed).
-- Rules are data. Each expense takes a snapshot ("plan") of the rule that applied when it was submitted, so
-- changing a policy never alters a workflow that is already under way.

insert into public.permissions (code, description) values
  ('expense.approve_high', 'Approve high-value or unplanned expenses as an authorised committee member')
on conflict (code) do nothing;

create table public.approval_rules (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  name            text not null check (btrim(name) <> ''),
  priority        int not null default 100,                      -- lowest number wins
  min_amount      numeric(14,2) not null default 0 check (min_amount >= 0),
  max_amount      numeric(14,2) check (max_amount is null or max_amount >= min_amount),
  category_id     uuid references public.expense_categories (id),
  planned         boolean,                                       -- null = either
  emergency       boolean,
  over_budget     boolean,
  sequential      boolean not null default false,                -- steps must be completed in order
  is_active       boolean not null default true,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now()
);
create table public.approval_rule_steps (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  rule_id         uuid not null references public.approval_rules (id),
  step_no         int not null check (step_no >= 1),
  permission_code text not null references public.permissions (code),
  required_count  int not null default 1 check (required_count >= 1),
  unique (rule_id, step_no)
);
-- A rule with no steps means "no approval needed".

create table public.expense_approval_plans (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  expense_id      uuid not null references public.expenses (id),
  version         int not null,
  is_current      boolean not null default true,
  rule_id         uuid,
  sequential      boolean not null default false,
  steps           jsonb not null,                                -- [{step, permission, count}]
  created_at      timestamptz not null default now(),
  unique (expense_id, version)
);
create unique index expense_approval_plans_current_uq on public.expense_approval_plans (expense_id) where is_current;
alter table public.expense_approvals add column step_no int;

-- ------------------------------------------------------------------ budget availability
-- Available = approved budget - actual (paid) - committed (approved but not yet paid).
create view public.v_budget_availability with (security_invoker = true) as
select bl.year_id, bl.organisation_id, bl.category_id, c.name as category,
       bl.budget_amount as approved_budget,
       coalesce((select sum(ep.amount) from public.expense_payments ep join public.expenses e on e.id = ep.expense_id
                  where e.year_id = bl.year_id and e.category_id = bl.category_id and ep.status = 'posted'), 0)::numeric(14,2) as actual,
       coalesce((select sum(e.bill_amount - coalesce((select sum(ep.amount) from public.expense_payments ep where ep.expense_id = e.id and ep.status = 'posted'), 0))
                   from public.expenses e where e.year_id = bl.year_id and e.category_id = bl.category_id and e.status = 'approved'), 0)::numeric(14,2) as committed
from public.budget_lines bl join public.expense_categories c on c.id = bl.category_id
where bl.is_current and bl.approved_by is not null;

create view public.v_budget_position with (security_invoker = true) as
select a.*, (a.approved_budget - a.actual - a.committed)::numeric(14,2) as available,
       case when a.approved_budget = 0 then null else round((a.actual + a.committed) / a.approved_budget, 4) end as utilisation
from public.v_budget_availability a;

-- ------------------------------------------------------------------ resolving a rule
create function app.resolve_plan(p_org uuid, p_amount numeric, p_category uuid, p_year uuid, p_expense uuid,
                                 p_planned boolean, p_emergency boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.approval_rules; v_over boolean := false; v_avail numeric;
begin
  select (b.approved_budget - b.actual - b.committed) into v_avail from public.v_budget_position b
   where b.year_id = p_year and b.category_id = p_category and b.organisation_id = p_org;
  -- committed already counts this expense once it is approved; before that it is not in the sum
  if v_avail is not null and p_amount > v_avail then v_over := true; end if;
  select * into r from public.approval_rules ru
   where ru.organisation_id = p_org and ru.is_active
     and p_amount >= ru.min_amount and (ru.max_amount is null or p_amount <= ru.max_amount)
     and (ru.category_id is null or ru.category_id = p_category)
     and (ru.planned is null or ru.planned = p_planned)
     and (ru.emergency is null or ru.emergency = p_emergency)
     and (ru.over_budget is null or ru.over_budget = v_over)
   order by ru.priority, ru.created_at limit 1;
  if not found then return null; end if;
  return jsonb_build_object('rule_id', r.id, 'sequential', r.sequential, 'steps',
    coalesce((select jsonb_agg(jsonb_build_object('step', s.step_no, 'permission', s.permission_code, 'count', s.required_count) order by s.step_no)
                from public.approval_rule_steps s where s.rule_id = r.id), '[]'::jsonb));
end $$;

-- A new expense takes its plan from the rules; with no matching rule the original setting-based threshold applies.
create function app.expense_apply_plan() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_plan jsonb; v_total int;
begin
  v_plan := app.resolve_plan(new.organisation_id, new.bill_amount, new.category_id, new.year_id, new.id, true, false);
  if v_plan is null then return new; end if;
  select coalesce(sum((s ->> 'count')::int), 0) into v_total from jsonb_array_elements(v_plan -> 'steps') s;
  new.approvals_required := v_total;
  new.auto_approved := v_total = 0;
  new.status := case when v_total = 0 then 'approved' else 'submitted' end;
  return new;
end $$;
create trigger expenses_plan before insert on public.expenses for each row execute function app.expense_apply_plan();

create function app.expense_record_plan() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_plan jsonb;
begin
  v_plan := app.resolve_plan(new.organisation_id, new.bill_amount, new.category_id, new.year_id, new.id, true, false);
  if v_plan is not null then
    insert into public.expense_approval_plans (organisation_id, expense_id, version, rule_id, sequential, steps)
    values (new.organisation_id, new.id, 1, (v_plan ->> 'rule_id')::uuid, (v_plan ->> 'sequential')::boolean, v_plan -> 'steps');
  end if;
  return null;
end $$;
create trigger expenses_plan_record after insert on public.expenses for each row execute function app.expense_record_plan();

-- The guard stays strict, except for one narrow, flagged path: re-planning before anyone has approved.
create or replace function app.guard_expense() returns trigger
language plpgsql set search_path = '' as $$
declare v_replan boolean := coalesce(current_setting('app.replan', true), '') = 'on';
begin
  if (new.doc_no, new.year_id, new.category_id, new.vendor_id, new.description, new.bill_amount, new.invoice_no,
      new.bill_date, new.unbudgeted, new.requested_by, new.requested_at, new.source)
     is distinct from
     (old.doc_no, old.year_id, old.category_id, old.vendor_id, old.description, old.bill_amount, old.invoice_no,
      old.bill_date, old.unbudgeted, old.requested_by, old.requested_at, old.source)
     or (not v_replan and (new.approvals_required, new.auto_approved) is distinct from (old.approvals_required, old.auto_approved))
  then
    raise exception 'a submitted expense cannot be edited: cancel it and submit a new one' using errcode = '42501';
  end if;
  if old.status <> new.status and not (
       (old.status = 'submitted' and new.status in ('approved', 'rejected', 'cancelled'))
    or (old.status = 'approved'  and new.status in ('paid', 'cancelled'))
    or (old.status = 'paid'      and new.status = 'approved')
    or (v_replan and old.status = 'approved' and new.status = 'submitted')) then
    raise exception 'invalid expense status change % -> %', old.status, new.status using errcode = '42501';
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ approving against the plan
create or replace function public.approve_expense(p_expense_id uuid, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); e public.expenses; v_n int; p public.expense_approval_plans; s jsonb; v_step int := null;
  v_done boolean; v_all boolean := true; v_prior_open boolean := false;
begin
  perform app.require_permission('expense.approve');
  perform app.audit_ctx('approve_expense', p_comment);
  select * into e from public.expenses where id = p_expense_id for update;
  if not found then raise exception 'expense not found'; end if;
  if e.status <> 'submitted' then raise exception 'only a submitted expense can be approved (it is %)', e.status; end if;
  if e.requested_by = v_uid then
    raise exception 'maker-checker: you cannot approve an expense you submitted' using errcode = '42501';
  end if;
  select * into p from public.expense_approval_plans where expense_id = e.id and is_current;
  if not found then
    -- no policy rule applied: the original count-based rule
    insert into public.expense_approvals (expense_id, approver_id, decision, comment) values (e.id, v_uid, 'approved', p_comment);
    select count(*) into v_n from public.expense_approvals where expense_id = e.id and decision = 'approved';
    if v_n >= e.approvals_required then update public.expenses set status = 'approved' where id = e.id; end if;
    perform app.audit_ctx(null, null);
    return;
  end if;

  -- find the first step this person can act on
  for s in select * from jsonb_array_elements(p.steps) order by (value ->> 'step')::int loop
    select count(*) >= (s ->> 'count')::int into v_done
      from public.expense_approvals where expense_id = e.id and decision = 'approved' and step_no = (s ->> 'step')::int;
    if not v_done and v_step is null and app.has_permission(s ->> 'permission') then
      if p.sequential and v_prior_open then exit; end if;
      v_step := (s ->> 'step')::int;
    end if;
    if not v_done then v_prior_open := true; end if;
  end loop;
  if v_step is null then
    raise exception 'there is no approval step available to you right now' using errcode = '42501';
  end if;
  insert into public.expense_approvals (expense_id, approver_id, decision, comment, step_no) values (e.id, v_uid, 'approved', p_comment, v_step);

  for s in select * from jsonb_array_elements(p.steps) loop
    select count(*) < (s ->> 'count')::int into v_done
      from public.expense_approvals where expense_id = e.id and decision = 'approved' and step_no = (s ->> 'step')::int;
    if v_done then v_all := false; end if;
  end loop;
  if v_all then update public.expenses set status = 'approved' where id = e.id; end if;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ re-planning when classification changes
-- Marking an expense unplanned or an emergency can demand stricter approval. Only allowed before any decision.
create or replace function app.replan_expense(p_expense_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.expenses; c public.expense_classification; v_plan jsonb; v_old public.expense_approval_plans; v_total int;
begin
  select * into e from public.expenses where id = p_expense_id for update;
  select * into c from public.expense_classification where expense_id = p_expense_id;
  v_plan := app.resolve_plan(e.organisation_id, e.bill_amount, e.category_id, e.year_id, e.id, c.is_planned, c.is_emergency);
  select * into v_old from public.expense_approval_plans where expense_id = e.id and is_current;
  if v_plan is null and v_old.id is null then return; end if;
  if v_old.id is not null and v_plan is not null and v_old.steps = v_plan -> 'steps' and v_old.sequential = (v_plan ->> 'sequential')::boolean then return; end if;
  if exists (select 1 from public.expense_approvals where expense_id = e.id) then
    raise exception 'this classification needs different approval, but decisions have already been recorded' using errcode = '23514';
  end if;
  if v_plan is null then return; end if;
  perform set_config('app.replan', 'on', true);
  select coalesce(sum((s ->> 'count')::int), 0) into v_total from jsonb_array_elements(v_plan -> 'steps') s;
  if v_old.id is not null then update public.expense_approval_plans set is_current = false where id = v_old.id; end if;
  insert into public.expense_approval_plans (organisation_id, expense_id, version, rule_id, sequential, steps)
  values (e.organisation_id, e.id, coalesce(v_old.version, 0) + 1, (v_plan ->> 'rule_id')::uuid, (v_plan ->> 'sequential')::boolean, v_plan -> 'steps');
  update public.expenses set approvals_required = v_total, auto_approved = (v_total = 0),
         status = case when v_total = 0 then 'approved' else 'submitted' end where id = e.id;
  perform set_config('app.replan', 'off', true);
end $$;

create or replace function app.classification_replan() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform app.replan_expense(new.expense_id); return null; end $$;
create trigger expense_classification_replan after insert or update on public.expense_classification
  for each row execute function app.classification_replan();

-- ------------------------------------------------------------------ guards, security
create function app.guard_plan() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or (new.expense_id, new.version, new.steps, new.sequential, new.rule_id) is distinct from (old.expense_id, old.version, old.steps, old.sequential, old.rule_id)
     or (old.is_current = false and new.is_current = true) then
    raise exception 'approval plans are a snapshot; they are never edited' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger expense_approval_plans_guard before update or delete on public.expense_approval_plans for each row execute function app.guard_plan();

do $$
declare t text;
begin
  foreach t in array array['approval_rules', 'approval_rule_steps', 'expense_approval_plans'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (organisation_id = app.active_org()) with check (organisation_id = app.active_org())', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_trigger()', t || '_audit', t);
  end loop;
end $$;
create policy approval_rules_read on public.approval_rules for select to authenticated using (app.is_active_user());
create policy approval_rule_steps_read on public.approval_rule_steps for select to authenticated using (app.is_active_user());
create policy expense_approval_plans_read on public.expense_approval_plans for select to authenticated
  using (app.has_permission('money.read_all') or exists (select 1 from public.expenses e where e.id = expense_id and e.requested_by = (select auth.uid())));
grant insert, update on public.approval_rules, public.approval_rule_steps to authenticated;
create policy approval_rules_ins on public.approval_rules for insert to authenticated with check (app.has_permission('policy.manage'));
create policy approval_rules_upd on public.approval_rules for update to authenticated using (app.has_permission('policy.manage')) with check (app.has_permission('policy.manage'));
create policy approval_rule_steps_ins on public.approval_rule_steps for insert to authenticated with check (app.has_permission('policy.manage'));
create policy approval_rule_steps_upd on public.approval_rule_steps for update to authenticated using (app.has_permission('policy.manage')) with check (app.has_permission('policy.manage'));
create trigger approval_rules_tenant before insert or update on public.approval_rules for each row execute function app.enforce_tenant();
create trigger approval_rule_steps_tenant before insert or update on public.approval_rule_steps for each row execute function app.enforce_tenant();
create trigger approval_rules_same_org before insert or update on public.approval_rules for each row execute function app.check_same_org('category_id:expense_categories');
create trigger approval_rule_steps_same_org before insert or update on public.approval_rule_steps for each row execute function app.check_same_org('rule_id:approval_rules');
create trigger approval_rules_no_delete before delete on public.approval_rules for each row execute function app.forbid_change();

revoke all on public.v_budget_availability, public.v_budget_position from public, anon, authenticated;
grant select on public.v_budget_availability, public.v_budget_position to authenticated;
revoke all on function public.approve_expense(uuid, text) from public, anon;
grant execute on function public.approve_expense(uuid, text) to authenticated;
