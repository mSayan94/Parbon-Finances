-- Report card, Phase 2:
--  A. Event closing report (opening, income, expenditure, obligations, closing, unutilised, carry-forward, activity budgets),
--     saved as a snapshot when the event is closed; eligible unrestricted funds are earmarked for the next event.
--  B. The ten agreed reports behind one permission-checked function.
--  C. One Bank and one Cash account per organisation (the pass-through account is internal).

-- ------------------------------------------------------------------ A1. Balance helper (carried openings never counted twice)
create function app.balance_as_of(p_org uuid, p_type text, p_date date) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case le.direction when 'in' then le.amount else -le.amount end), 0)::numeric(14,2)
  from public.ledger_entries le join public.accounts a on a.id = le.account_id
  where le.organisation_id = p_org and a.type = p_type and le.entry_date <= p_date
    and not (le.source_type in ('opening', 'carry_forward') and app.previous_year(le.year_id) is not null);
$$;

-- ------------------------------------------------------------------ A2. The closing report
create function app.build_closing_report(p_event_id uuid) returns jsonb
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

  select coalesce(jsonb_agg(jsonb_build_object('activity', a.name, 'budget', coalesce(b.approved_budget, 0), 'actual', coalesce(sp.spent, 0),
                                               'unused', coalesce(b.approved_budget, 0) - coalesce(sp.spent, 0)) order by a.name), '[]'::jsonb)
    into v_acts
  from public.activities a
  left join public.event_activity_budgets b on b.activity_id = a.id and b.event_id = e.id and b.is_current
  left join lateral (select sum(ep.amount) as spent from public.expense_payments ep join public.expenses x on x.id = ep.expense_id
                      where x.event_id = e.id and x.activity_id = a.id and ep.status = 'posted') sp on true
  where a.organisation_id = v_org and (b.id is not null or sp.spent is not null);
  select coalesce(sum(ep.amount), 0) into v_unalloc from public.expense_payments ep join public.expenses x on x.id = ep.expense_id
   where x.event_id = e.id and x.activity_id is null and ep.status = 'posted';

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

create function public.event_closing_report(p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.has_permission('event.close') or app.has_permission('report.read')) then
    raise exception 'permission denied: event.close' using errcode = '42501';
  end if;
  return app.build_closing_report(p_event_id);
end $$;

-- ------------------------------------------------------------------ A3. The saved summary
create table public.event_closing_summaries (
  id                  uuid primary key default gen_random_uuid(),
  organisation_id     uuid not null default app.active_org() references public.organisations (id),
  event_id            uuid not null unique references public.events (id),
  snapshot            jsonb not null,
  general_carry       numeric(14,2) not null default 0 check (general_carry >= 0),
  restricted_amount   numeric(14,2) not null default 0 check (restricted_amount >= 0),
  note                text,
  finalised_by        uuid not null default auth.uid() references public.profiles (id),
  finalised_at        timestamptz not null default now(),
  carried_to_event_id uuid references public.events (id)
);
create trigger event_closing_summaries_tenant before insert or update on public.event_closing_summaries
  for each row execute function app.enforce_tenant();
create trigger event_closing_summaries_same_org before insert or update on public.event_closing_summaries
  for each row execute function app.check_same_org('event_id:events', 'carried_to_event_id:events');
create trigger event_closing_summaries_audit after insert or update or delete on public.event_closing_summaries
  for each row execute function app.audit_trigger();
create trigger event_closing_summaries_no_delete before delete on public.event_closing_summaries
  for each row execute function app.forbid_change();
-- A finalised summary never changes; the only later write is stamping which event received the carry-forward.
create function app.guard_closing_summary() returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.event_id, new.snapshot, new.general_carry, new.restricted_amount, new.note, new.finalised_by, new.finalised_at)
     is distinct from (old.event_id, old.snapshot, old.general_carry, old.restricted_amount, old.note, old.finalised_by, old.finalised_at)
     or (old.carried_to_event_id is not null and new.carried_to_event_id is distinct from old.carried_to_event_id) then
    raise exception 'a finalised closing summary cannot be changed' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger event_closing_summaries_guard before update on public.event_closing_summaries
  for each row execute function app.guard_closing_summary();

alter table public.event_closing_summaries enable row level security;
revoke all on public.event_closing_summaries from public, anon, authenticated;
grant select on public.event_closing_summaries to authenticated;
create policy tenant_isolation on public.event_closing_summaries as restrictive for all to authenticated
  using (organisation_id = app.active_org()) with check (organisation_id = app.active_org());
create policy event_closing_summaries_read on public.event_closing_summaries for select to authenticated
  using (app.has_permission('event.close') or app.has_permission('report.read'));

-- ------------------------------------------------------------------ A4. Closing saves the summary
create or replace function public.finalise_event(p_event_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.events; r record; v_rep jsonb;
begin
  perform app.require_permission('event.close');
  perform app.audit_ctx('finalise_event', p_reason);
  select * into e from public.events where id = p_event_id and organisation_id = app.active_org() for update;
  if not found then raise exception 'event not found' using errcode = 'P0002'; end if;
  if e.status <> 'active' then raise exception 'only the active event can be closed' using errcode = '22023'; end if;
  for r in select * from public.event_closing_summary(p_event_id) where item in ('pending_donations', 'pending_expenses', 'pending_reimbursements', 'cash_handovers_pending') and n > 0 loop
    raise exception 'cannot close the event: % item(s) still open (%)', r.n, r.item using errcode = '23514';
  end loop;
  update public.pledges pl
     set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = 'Event closed with the commitment uncollected'
   where pl.event_id = p_event_id and pl.organisation_id = e.organisation_id and pl.status = 'active'
     and pl.committed_amount > coalesce((select sum(dp.amount) from public.donation_payments dp
                                          where dp.pledge_id = pl.id and dp.status in ('pending_verification', 'verified')), 0);
  v_rep := app.build_closing_report(p_event_id);
  insert into public.event_closing_summaries (event_id, snapshot, general_carry, restricted_amount, note)
  values (p_event_id, v_rep, (v_rep ->> 'eligible_carry_forward')::numeric, (v_rep ->> 'restricted_funds')::numeric, nullif(btrim(coalesce(p_reason, '')), ''));
  update public.events set status = 'completed', updated_at = now(), updated_by = auth.uid() where id = p_event_id;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ A5. Activating the next event receives the carry-forward
create or replace function public.activate_event(p_event_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.active_org(); v_ev public.events; v_other text;
begin
  perform app.require_permission('event.manage');
  select * into v_ev from public.events where id = p_event_id and organisation_id = v_org for update;
  if not found then raise exception 'event not found'; end if;
  if v_ev.status <> 'planned' then
    raise exception 'only a planned event can be activated (it is %)', v_ev.status using errcode = '55000';
  end if;
  select name into v_other from public.events where organisation_id = v_org and status = 'active' and id <> v_ev.id limit 1;
  if v_other is not null then
    raise exception 'close "%" before activating another event; only one event can be active at a time', v_other using errcode = '55000';
  end if;
  perform app.audit_ctx('activate_event', null);
  update public.events set status = 'active' where id = v_ev.id;
  -- General funds left over from closed events become this event's opening general funds. Activity budgets start fresh.
  update public.event_closing_summaries set carried_to_event_id = v_ev.id
   where organisation_id = v_org and carried_to_event_id is null and event_id <> v_ev.id;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ B. The ten agreed reports
create function public.report_data(p_code text, p_year_id uuid, p_event_id uuid default null) returns setof jsonb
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
    return query select jsonb_build_object('event', ev.name, 'activity', a.name, 'budget', coalesce(b.approved_budget, 0), 'actual', coalesce(sp.spent, 0),
                                           'remaining', coalesce(b.approved_budget, 0) - coalesce(sp.spent, 0))
      from public.events ev join public.activities a on a.organisation_id = ev.organisation_id
      left join public.event_activity_budgets b on b.activity_id = a.id and b.event_id = ev.id and b.is_current
      left join lateral (select sum(ep.amount) as spent from public.expense_payments ep join public.expenses x on x.id = ep.expense_id
                          where x.event_id = ev.id and x.activity_id = a.id and ep.status = 'posted') sp on true
      where ev.organisation_id = v_org and ev.year_id = p_year_id and (p_event_id is null or ev.id = p_event_id) and (b.id is not null or sp.spent is not null)
      order by ev.name, a.name;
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

-- ------------------------------------------------------------------ C. One Bank and one Cash
create unique index accounts_one_bank_one_cash on public.accounts (organisation_id, type)
  where is_active and type in ('bank', 'cash');

-- ------------------------------------------------------------------ grants
revoke all on function app.balance_as_of(uuid, text, date), app.build_closing_report(uuid), app.guard_closing_summary() from public, anon, authenticated;
revoke all on function public.event_closing_report(uuid), public.report_data(text, uuid, uuid) from public, anon;
grant execute on function public.event_closing_report(uuid), public.report_data(text, uuid, uuid) to authenticated;
