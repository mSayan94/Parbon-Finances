-- Cleanup of old concepts.
--  1. No event type ("event category"): the column, the table and everything that touched them are removed.
--  2. No default vendor on a budget category: the column and its parameter are removed.
--  3. The Events screen's Spent and Committed, the closing report's budget lines and the Reports budget tab read the event's own
--     expenses and budget categories, not the old classification rows and old activity budgets.

-- ---------------------------------------------------------------- 1. event types
drop function public.save_event_v2(uuid, uuid, uuid, text, text, date, date);
alter table public.events drop column event_type_id;
drop trigger events_same_org on public.events;
create trigger events_same_org before insert or update on public.events for each row execute function app.check_same_org('year_id:puja_years');
drop table public.event_types cascade;

create function public.save_event_v2(
  p_id uuid default null, p_year_id uuid default null,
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
    insert into public.events (organisation_id, year_id, name, description, starts_on, ends_on, status, created_by)
    values (v_org, p_year_id, v_name, nullif(btrim(coalesce(p_description, '')), ''), p_starts_on, p_ends_on, 'planned', auth.uid())
    returning id into v_id;
  else
    update public.events
       set name = v_name,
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
revoke all on function public.save_event_v2(uuid, uuid, text, text, date, date) from public, anon;
grant execute on function public.save_event_v2(uuid, uuid, text, text, date, date) to authenticated;

create or replace function public.create_organisation(p_name text, p_slug text, p_admin_email text, p_template uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_tpl uuid := p_template; v_email text := lower(btrim(coalesce(p_admin_email, '')));
  v_admin_role uuid;
begin
  if not app.is_platform_admin() then raise exception 'permission denied: platform admin only' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_name, '')), '') is null then raise exception 'a name is required'; end if;
  if position('@' in v_email) < 2 then raise exception 'a valid admin email is required'; end if;
  if v_tpl is null then select id into v_tpl from public.organisations order by created_at limit 1; end if;
  if not exists (select 1 from public.organisations where id = v_tpl) then raise exception 'unknown template organisation'; end if;

  perform set_config('app.tenant_bypass', 'on', true);
  perform app.audit_ctx('create_organisation', null);

  insert into public.organisations (name, slug, timezone, currency_code, created_by)
  select btrim(p_name), lower(btrim(p_slug)), timezone, currency_code, auth.uid() from public.organisations where id = v_tpl
  returning id into v_org;

  -- settings (the organisation's own name replaces the template's)
  insert into public.settings (organisation_id, key, value, description, is_public)
  select v_org, key, value, description, is_public from public.settings
   where organisation_id = v_tpl and key not like 'org.%';
  insert into public.settings (organisation_id, key, value, description, is_public)
  values (v_org, 'org.name', to_jsonb(btrim(p_name)), 'Organisation name', true);

  -- roles and their permissions
  create temporary table _role_map (old_id uuid, new_id uuid) on commit drop;
  with ins as (
    insert into public.roles (organisation_id, name, description, is_system_admin, is_active)
    select v_org, name, description, is_system_admin, is_active from public.roles where organisation_id = v_tpl
    returning id, name)
  insert into _role_map select r.id, i.id from public.roles r join ins i on lower(i.name) = lower(r.name) where r.organisation_id = v_tpl;
  insert into public.role_permissions (role_id, permission_code)
  select m.new_id, rp.permission_code from public.role_permissions rp join _role_map m on m.old_id = rp.role_id;

  -- lookups (accounts first: payment modes point at them)
  create temporary table _acct_map (old_id uuid, new_id uuid) on commit drop;
  with ins as (
    insert into public.accounts (organisation_id, name, type, is_active, sort_order)
    select v_org, name, type, is_active, sort_order from public.accounts where organisation_id = v_tpl returning id, name)
  insert into _acct_map select a.id, i.id from public.accounts a join ins i on lower(i.name) = lower(a.name) where a.organisation_id = v_tpl;
  insert into public.payment_modes (organisation_id, name, default_account_id, requires_proof, requires_txn_ref, sort_order, is_active)
  select v_org, pm.name, am.new_id, pm.requires_proof, pm.requires_txn_ref, pm.sort_order, pm.is_active
  from public.payment_modes pm left join _acct_map am on am.old_id = pm.default_account_id where pm.organisation_id = v_tpl;
  insert into public.donor_categories (organisation_id, name, color, sort_order, is_active)
  select v_org, name, color, sort_order, is_active from public.donor_categories where organisation_id = v_tpl;
  insert into public.payment_stages (organisation_id, name, sort_order, is_active)
  select v_org, name, sort_order, is_active from public.payment_stages where organisation_id = v_tpl;
  insert into public.funded_by_types (organisation_id, name, is_donor_funded, sort_order, is_active)
  select v_org, name, is_donor_funded, sort_order, is_active from public.funded_by_types where organisation_id = v_tpl;
  insert into public.expense_categories (organisation_id, name, sort_order, is_active)
  select v_org, name, sort_order, is_active from public.expense_categories where organisation_id = v_tpl;
  insert into public.proof_kinds (organisation_id, name, sort_order, is_active)
  select v_org, name, sort_order, is_active from public.proof_kinds where organisation_id = v_tpl;

  -- the first admin signs up with this email and is activated automatically
  select id into v_admin_role from public.roles where organisation_id = v_org and is_system_admin and is_active order by name limit 1;
  if v_admin_role is null then raise exception 'the template organisation has no admin role to copy'; end if;
  insert into public.user_invites (organisation_id, email, role_id, invited_by) values (v_org, v_email, v_admin_role, auth.uid());

  perform set_config('app.tenant_bypass', 'off', true);
  perform app.audit_ctx(null, null);
  return v_org;
end $$;

-- ---------------------------------------------------------------- 2. default vendor
drop view public.v_event_budget;
drop trigger expense_categories_budget_same_org on public.expense_categories;
create trigger expense_categories_budget_same_org before insert or update on public.expense_categories
  for each row execute function app.check_same_org('event_id:events', 'parent_id:expense_categories');
alter table public.expense_categories drop constraint expense_categories_shape;
alter table public.expense_categories drop column default_vendor_id;
alter table public.expense_categories add constraint expense_categories_shape check (
  (event_id is null and parent_id is null and not is_misc) or (event_id is not null and not (is_misc and parent_id is not null)));

create view public.v_event_budget with (security_invoker = true) as
select ev.id as event_id, ev.year_id, ev.organisation_id, (ev.budget_finalised_at is not null) as finalised,
       coalesce(p.id, c.id) as group_id, coalesce(p.name, c.name) as group_name, coalesce(p.sort_order, c.sort_order) as group_sort,
       c.id as category_id, c.name as category, c.is_misc, c.is_active, c.sort_order,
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

drop function public.budget_save_line(uuid, text, numeric, uuid, uuid, boolean);
create function public.budget_save_line(p_group_id uuid, p_name text, p_amount numeric, p_line_id uuid default null, p_active boolean default true) returns uuid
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
    insert into public.expense_categories (name, event_id, parent_id, sort_order)
    values (btrim(p_name), e.id, g.id, coalesce((select max(sort_order) + 10 from public.expense_categories where parent_id = g.id), 100)) returning id into v_id;
  else
    update public.expense_categories set name = btrim(p_name), is_active = p_active
     where id = p_line_id and parent_id = g.id returning id into v_id;
    if v_id is null then raise exception 'category not found'; end if;
  end if;
  perform app.set_planned_amount(e.year_id, v_id, p_amount);
  perform app.audit_ctx(null, null);
  return v_id;
end $$;
revoke all on function public.budget_save_line(uuid, text, numeric, uuid, boolean) from public, anon;
grant execute on function public.budget_save_line(uuid, text, numeric, uuid, boolean) to authenticated;

-- the move proposal no longer looks at vendors
create or replace function public.budget_reclassify_preview(p_year_id uuid, p_event_id uuid) returns table (
  expense_id uuid, doc_no text, description text, bill_amount numeric, bill_date date, old_category text, has_event boolean,
  suggested_category_id uuid, suggested_group text, suggested_category text, score int, confidence text)
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.active_org();
begin
  perform app.require_permission('budget.manage');
  return query
  with legacy as (
    select x.id, x.doc_no, x.description, x.bill_amount, x.bill_date, x.event_id, oc.name as old_name
      from public.expenses x join public.expense_categories oc on oc.id = x.category_id
     where x.organisation_id = v_org and x.year_id = p_year_id and oc.event_id is null
       and (x.event_id is null or x.event_id = p_event_id) and x.status not in ('draft', 'rejected', 'cancelled')),
  scored as (
    select l.id as eid, c.id as cid, c.name as cname, g.name as gname,
           greatest(
             case when lower(c.name) = lower(l.old_name) then 100 end,
             case when position(lower(c.name) in lower(l.old_name)) > 0 or position(lower(l.old_name) in lower(c.name)) > 0 then 80 end,
             case when position(lower(c.name) in lower(l.description)) > 0 then 70 end) as sc
      from legacy l
      join public.expense_categories c on c.event_id = p_event_id and c.parent_id is not null and c.is_active
      join public.expense_categories g on g.id = c.parent_id),
  best as (
    select s.*, count(*) filter (where s.sc is not null) over (partition by s.eid, s.sc) as ties,
           row_number() over (partition by s.eid order by s.sc desc nulls last, s.cname) as rn
      from scored s)
  select l.id, l.doc_no, l.description, l.bill_amount, l.bill_date, l.old_name, l.event_id is not null,
         case when b.sc is not null and b.ties = 1 then b.cid end, case when b.sc is not null and b.ties = 1 then b.gname end,
         case when b.sc is not null and b.ties = 1 then b.cname end, b.sc,
         case when b.sc is null then 'none' when b.ties > 1 then 'ambiguous' when b.sc >= 80 then 'high' else 'medium' end
    from legacy l left join best b on b.eid = l.id and b.rn = 1
   order by l.bill_date, l.doc_no;
end $$;

-- ---------------------------------------------------------------- 3. the Events screen and the reports read the new model
-- Spent and committed come from the expenses themselves (the event on the expense, falling back to the old classification row).
create or replace view public.v_event_summary with (security_invoker = true) as
select e.organisation_id, e.id as event_id, e.year_id, e.name as event_name,
       coalesce((select sum(a.amount) from public.fund_allocations a where a.event_id = e.id and a.is_current), 0)::numeric(14,2) as allocated,
       coalesce((select sum(p.amount) from public.sponsorships s join public.sponsorship_payments p on p.sponsorship_id = s.id and p.status = 'verified'
                  where s.event_id = e.id), 0)::numeric(14,2) as sponsorship_received,
       coalesce((select sum(ep.amount) from public.expenses x left join public.expense_classification c on c.expense_id = x.id
                  join public.expense_payments ep on ep.expense_id = x.id and ep.status = 'posted'
                  where coalesce(x.event_id, c.event_id) = e.id), 0)::numeric(14,2) as spent,
       coalesce((select sum(x.bill_amount - coalesce((select sum(ep.amount) from public.expense_payments ep where ep.expense_id = x.id and ep.status = 'posted'), 0))
                   from public.expenses x left join public.expense_classification c on c.expense_id = x.id
                  where x.status = 'approved' and coalesce(x.event_id, c.event_id) = e.id), 0)::numeric(14,2) as committed
from public.events e;

create or replace function app.build_closing_report(p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := app.active_org();
  e public.events;
  v_open_bank numeric; v_open_cash numeric; v_close_bank numeric; v_close_cash numeric;
  v_prev_carry numeric; v_don numeric; v_spon numeric; v_dir_spon numeric; v_dir_donor numeric; v_spent numeric;
  v_gross numeric; v_unpaid numeric; v_reimb numeric; v_unutil numeric; v_restr_pledge numeric; v_restr_fund numeric;
  v_restricted numeric; v_eligible numeric; v_acts jsonb; v_unalloc numeric; v_asof date;
begin
  select * into e from public.events where id = p_event_id and organisation_id = v_org;
  if not found then raise exception 'event not found' using errcode = 'P0002'; end if;
  v_asof := least(coalesce(e.ends_on, app.local_today()), app.local_today());

  v_open_bank := app.balance_as_of(v_org, 'bank', coalesce(e.starts_on, date '1900-01-01') - 1);
  v_open_cash := app.balance_as_of(v_org, 'cash', coalesce(e.starts_on, date '1900-01-01') - 1);
  v_close_bank := app.balance_as_of(v_org, 'bank', date '9999-12-31');
  v_close_cash := app.balance_as_of(v_org, 'cash', date '9999-12-31');

  select coalesce(sum(s.general_carry), 0) into v_prev_carry from public.event_closing_summaries s where s.carried_to_event_id = e.id;

  select coalesce(sum(d.amount), 0) into v_don from public.donation_payments d
   where d.event_id = e.id and d.status = 'verified' and d.organisation_id = v_org;
  select coalesce(sum(p.amount), 0) into v_spon from public.sponsorships s
   join public.sponsorship_payments p on p.sponsorship_id = s.id and p.status = 'verified'
   where s.event_id = e.id and s.organisation_id = v_org;

  -- Paid straight to a vendor by a sponsor or donor: contribution and expense are both real, no Bank/Cash moves.
  select coalesce(sum(ep.amount) filter (where ep.sponsor_id is not null), 0),
         coalesce(sum(ep.amount) filter (where ep.sponsor_id is null and f.is_donor_funded), 0),
         coalesce(sum(ep.amount), 0)
    into v_dir_spon, v_dir_donor, v_spent
  from public.expense_payments ep
  join public.expenses x on x.id = ep.expense_id
  left join public.expense_classification c on c.expense_id = x.id
  join public.funded_by_types f on f.id = ep.funded_by_id
  where ep.status = 'posted' and x.organisation_id = v_org and coalesce(x.event_id, c.event_id) = e.id;

  v_gross := v_prev_carry + v_don + v_spon + v_dir_spon + v_dir_donor;
  v_unutil := v_gross - v_spent;

  select coalesce(sum(p.due), 0) into v_unpaid from public.v_payables p
   join public.expenses x on x.id = p.expense_id where x.event_id = e.id;
  select coalesce(sum(r.amount), 0) into v_reimb from public.expense_reimbursements r
   join public.expenses x on x.id = r.expense_id
   where x.event_id = e.id and r.status in ('pending_approval', 'returned', 'pending_disbursement');

  -- Donor restrictions continue to apply: money given for a stated purpose is not general funds.
  select coalesce(sum(d.amount), 0) into v_restr_pledge from public.donation_payments d
   join public.pledges pl on pl.id = d.pledge_id
   where pl.is_restricted and d.event_id = e.id and d.status = 'verified' and d.organisation_id = v_org;
  select coalesce(sum(greatest(u.received - u.spent, 0)), 0) into v_restr_fund from public.v_fund_utilisation u
   where u.restricted_event_id = e.id and u.kind = 'restricted';
  v_restricted := least(greatest(v_unutil, 0), greatest(v_restr_pledge, v_restr_fund));
  v_eligible := greatest(v_unutil, 0) - v_restricted;

  -- what each of the event's budget categories planned and has actually paid (the event's budget, not the old activity budgets)
  select coalesce(jsonb_agg(jsonb_build_object('activity', case when p.id is null then c.name else p.name || ' > ' || c.name end,
                                               'budget', coalesce(bl.budget_amount, 0), 'actual', coalesce(sp.spent, 0),
                                               'unused', coalesce(bl.budget_amount, 0) - coalesce(sp.spent, 0))
                           order by coalesce(p.sort_order, c.sort_order), c.sort_order), '[]'::jsonb)
    into v_acts
  from public.expense_categories c
  left join public.expense_categories p on p.id = c.parent_id
  left join public.budget_lines bl on bl.category_id = c.id and bl.is_current and bl.approved_by is not null
  left join lateral (select sum(ep.amount) as spent from public.expense_payments ep join public.expenses x on x.id = ep.expense_id
                      where x.category_id = c.id and ep.status = 'posted') sp on true
  where c.organisation_id = v_org and c.event_id = e.id and (c.parent_id is not null or c.is_misc) and (bl.id is not null or sp.spent is not null);
  select coalesce(sum(ep.amount), 0) into v_unalloc from public.expense_payments ep join public.expenses x on x.id = ep.expense_id
    join public.expense_categories c on c.id = x.category_id
   where x.event_id = e.id and c.event_id is null and ep.status = 'posted';

  return jsonb_build_object(
    'event_id', e.id, 'event_name', e.name, 'as_of', v_asof,
    'opening_bank', v_open_bank, 'opening_cash', v_open_cash,
    'previous_carry_forward', v_prev_carry,
    'donations_received', v_don, 'sponsorship_received', v_spon,
    'direct_sponsorship', v_dir_spon, 'direct_donor_payments', v_dir_donor,
    'gross_fund_position', v_gross,
    'expenditure', v_spent,
    'unpaid_expenses', v_unpaid, 'reimbursements_owed', v_reimb, 'outstanding_obligations', v_unpaid + v_reimb,
    'closing_bank', v_close_bank, 'closing_cash', v_close_cash,
    'unutilised_funds', v_unutil, 'restricted_funds', v_restricted, 'eligible_carry_forward', v_eligible,
    'activities', v_acts, 'unallocated_expenditure', v_unalloc);
end $$;

create or replace function public.report_data(p_code text, p_year_id uuid, p_event_id uuid default null) returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.active_org();
begin
  perform app.require_permission('report.read');
  if not exists (select 1 from public.puja_years where id = p_year_id and organisation_id = v_org) then
    raise exception 'unknown year' using errcode = '42501';
  end if;
  if p_code in ('donations', 'donors') and not app.has_permission('donor.read') then
    raise exception 'permission denied: donor.read' using errcode = '42501';
  end if;

  if p_code = 'donations' then
    return query select jsonb_build_object('doc_no', d.doc_no, 'date', d.received_on, 'donor', dn.full_name, 'mode', m.name,
                                           'amount', d.amount, 'status', d.status, 'event', ev.name)
      from public.donation_payments d join public.pledges pl on pl.id = d.pledge_id join public.donors dn on dn.id = pl.donor_id
      join public.payment_modes m on m.id = d.mode_id left join public.events ev on ev.id = d.event_id
      where d.organisation_id = v_org and d.year_id = p_year_id and (p_event_id is null or d.event_id = p_event_id) order by d.received_on, d.doc_no;
  elsif p_code = 'sponsorships' then
    return query select jsonb_build_object('sponsor', sp.name, 'committed', v.committed_amount, 'received', v.received,
                                           'outstanding', v.outstanding, 'status', v.status, 'event', ev.name,
                                           'paid_direct_to_vendor', coalesce((select sum(w.amount) from public.sponsor_vendor_payments w where w.sponsorship_id = v.sponsorship_id and w.status = 'confirmed'), 0))
      from public.v_sponsorship_status v join public.sponsors sp on sp.id = v.sponsor_id left join public.events ev on ev.id = v.event_id
      where v.organisation_id = v_org and v.year_id = p_year_id and (p_event_id is null or v.event_id = p_event_id) order by sp.name;
  elsif p_code = 'expenses' then
    return query select jsonb_build_object('doc_no', x.doc_no, 'date', x.bill_date, 'category', c.name, 'vendor', vd.name, 'description', x.description,
                                           'bill_amount', x.bill_amount, 'paid', coalesce(p.paid, 0), 'status', x.status, 'route', x.expense_kind)
      from public.expenses x join public.expense_categories c on c.id = x.category_id left join public.vendors vd on vd.id = x.vendor_id
      left join lateral (select sum(ep.amount) as paid from public.expense_payments ep where ep.expense_id = x.id and ep.status = 'posted') p on true
      where x.organisation_id = v_org and x.year_id = p_year_id and (p_event_id is null or x.event_id = p_event_id) and x.status not in ('draft', 'rejected', 'cancelled')
      order by x.bill_date, x.doc_no;
  elsif p_code = 'activity_budget' then
    return query select jsonb_build_object('event', ev.name, 'activity', case when p.id is null then c.name else p.name || ' > ' || c.name end,
                                           'budget', coalesce(bl.budget_amount, 0), 'actual', coalesce(sp.spent, 0),
                                           'remaining', coalesce(bl.budget_amount, 0) - coalesce(sp.spent, 0))
      from public.events ev
      join public.expense_categories c on c.event_id = ev.id and (c.parent_id is not null or c.is_misc)
      left join public.expense_categories p on p.id = c.parent_id
      left join public.budget_lines bl on bl.category_id = c.id and bl.is_current and bl.approved_by is not null
      left join lateral (select sum(ep.amount) as spent from public.expense_payments ep join public.expenses x on x.id = ep.expense_id
                          where x.category_id = c.id and ep.status = 'posted') sp on true
      where ev.organisation_id = v_org and ev.year_id = p_year_id and (p_event_id is null or ev.id = p_event_id) and (bl.id is not null or sp.spent is not null)
      order by ev.name, coalesce(p.sort_order, c.sort_order), c.sort_order;
  elsif p_code = 'bank_cash' then
    return query select jsonb_build_object('account', a.name, 'type', a.type, 'balance', b.balance)
      from public.v_account_balances b join public.accounts a on a.id = b.account_id
      where a.organisation_id = v_org and a.is_active and a.type <> 'pass_through' order by a.sort_order;
  elsif p_code = 'donors' then
    return query select jsonb_build_object('donor', dn.full_name, 'committed', coalesce(sum(s.committed_amount), 0), 'received', coalesce(sum(s.received), 0),
                                           'balance_due', coalesce(sum(s.balance_due), 0))
      from public.v_pledge_status s join public.donors dn on dn.id = s.donor_id join public.pledges pl on pl.id = s.pledge_id
      where dn.organisation_id = v_org and s.year_id = p_year_id and pl.status <> 'cancelled' and (p_event_id is null or pl.event_id = p_event_id)
      group by dn.full_name order by dn.full_name;
  elsif p_code = 'volunteers' then
    if not app.has_permission('volunteer.activity_read') then raise exception 'permission denied: volunteer.activity_read' using errcode = '42501'; end if;
    return query select to_jsonb(v) - 'user_id' || jsonb_build_object('person', (select full_name from public.profiles where id = v.user_id))
      from public.volunteer_activity(p_year_id) v;
  elsif p_code = 'outstanding' then
    return query
      (select jsonb_build_object('kind', 'donation', 'name', dn.full_name, 'committed', s.committed_amount, 'received', s.received, 'outstanding', s.balance_due)
         from public.v_pledge_status s join public.donors dn on dn.id = s.donor_id join public.pledges pl on pl.id = s.pledge_id
        where dn.organisation_id = v_org and s.year_id = p_year_id and pl.status = 'active' and s.balance_due > 0 and (p_event_id is null or pl.event_id = p_event_id)
        order by dn.full_name)
      union all
      (select jsonb_build_object('kind', 'sponsorship', 'name', sp.name, 'committed', v.committed_amount, 'received', v.received, 'outstanding', v.outstanding)
         from public.v_sponsorship_status v join public.sponsors sp on sp.id = v.sponsor_id
        where v.organisation_id = v_org and v.year_id = p_year_id and v.outstanding > 0 and v.status <> 'cancelled' and (p_event_id is null or v.event_id = p_event_id)
        order by sp.name);
  elsif p_code = 'reimbursements' then
    return query
      (select jsonb_build_object('kind', 'reimbursement', 'doc_no', r.doc_no, 'description', r.description, 'person', (select full_name from public.profiles where id = r.created_for),
                                 'amount', r.amount, 'status', r.status)
         from public.v_reimbursement_liability r where r.organisation_id = v_org and r.year_id = p_year_id order by r.doc_no)
      union all
      (select jsonb_build_object('kind', 'vendor_payable', 'doc_no', p.doc_no, 'description', p.description, 'person', p.vendor, 'amount', p.due, 'status', 'unpaid')
         from public.v_payables p where p.organisation_id = v_org and p.year_id = p_year_id order by p.doc_no);
  else
    raise exception 'unknown report %', p_code using errcode = '22023';
  end if;
end $$;
