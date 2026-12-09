-- Alignment with the agreed requirements (report card, 2026-12-08), Phase 1 data-rule corrections.
--  1. Cash donations count as collected the moment they are recorded; only non-cash waits for the Treasurer.
--  2. Only one event may be active at a time.
--  3. Closing an event cancels its uncollected donation commitments (after pending items are resolved).
--  4. A transfer can never take more out of Cash than Cash holds.
--  5. The fund summary (income, net surplus, closing) includes sponsorship receipts.
--  6. Every signed-in person gets the high-level fund summary; the detailed parts keep their permissions.

-- ------------------------------------------------------------------ 1. Cash is collected at once
create or replace function public.record_donation(
  p_year_id uuid, p_donor_id uuid, p_amount numeric, p_mode_id uuid, p_received_on date,
  p_txn_ref text default null, p_committed numeric default null, p_category_id uuid default null,
  p_notes text default null, p_proof jsonb default null,
  p_pledge_id uuid default null, p_event_id uuid default null, p_activity_id uuid default null,
  p_purpose text default null, p_created_for uuid default null,
  p_solicitor_id uuid default null, p_solicitor_name text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := app.active_org();
  v_mode public.payment_modes;
  v_acct public.accounts;
  v_pl public.pledges;
  v_donor public.donors;
  v_id uuid;
  v_cat uuid;
  v_no text;
  v_persona text := coalesce(app.active_persona(), 'volunteer');
  v_instant boolean;
  v_treasurer boolean;
  v_ty text;
  v_admin record;
begin
  perform app.require_permission('donation.record');
  if p_created_for is not null and p_created_for <> v_uid then
    perform app.require_permission('obo.submit');
  end if;
  perform app.audit_ctx('record_donation', null);
  if p_year_id is null or p_donor_id is null or p_mode_id is null then
    raise exception 'year, donor and payment mode are required' using errcode = '22004';
  end if;
  perform app.check_amount(p_amount);
  perform app.check_date(p_received_on, p_year_id);

  select * into v_mode from public.payment_modes where id = p_mode_id and is_active;
  if not found then raise exception 'unknown or inactive payment mode'; end if;
  if v_mode.requires_txn_ref and nullif(btrim(coalesce(p_txn_ref, '')), '') is null then
    raise exception 'a transaction reference is required for %', v_mode.name using errcode = '22004';
  end if;
  select * into v_acct from public.accounts where id = v_mode.default_account_id and is_active;
  if not found then raise exception 'payment mode % has no active account to post to', v_mode.name; end if;

  -- Non-cash modes (requires_proof = true) demand proof; cash (requires_proof = false) makes proof optional.
  if v_mode.requires_proof then
    perform app.require_receipt_proof('donation', true, p_proof);
  end if;

  select * into v_donor from public.donors where id = p_donor_id and is_active;
  if not found then raise exception 'unknown or inactive donor'; end if;

  if p_pledge_id is not null then
    select * into v_pl from public.pledges where id = p_pledge_id and year_id = p_year_id and donor_id = p_donor_id for update;
    if not found then raise exception 'matching commitment not found'; end if;
  else
    select * into v_pl from public.pledges
     where year_id = p_year_id and donor_id = p_donor_id and status = 'active'
       and event_id is not distinct from p_event_id
     order by created_at desc limit 1 for update;
    if not found then
      v_cat := coalesce(p_category_id, v_donor.donor_category_id);
      if v_cat is null then raise exception 'a donor category is required for a new pledge' using errcode = '22004'; end if;
      insert into public.pledges (year_id, donor_id, donor_category_id, committed_amount, event_id, activity_id, purpose, created_by, created_for, solicitor_id, solicitor_name)
      values (p_year_id, p_donor_id, v_cat, coalesce(p_committed, 0), p_event_id, p_activity_id, nullif(btrim(coalesce(p_purpose, '')), ''), v_uid, coalesce(p_created_for, v_uid), p_solicitor_id, nullif(btrim(coalesce(p_solicitor_name, '')), ''))
      returning * into v_pl;
    elsif p_committed is not null and p_committed > v_pl.committed_amount then
      update public.pledges set committed_amount = p_committed where id = v_pl.id;
    end if;
  end if;

  -- Cash is collected the moment it is recorded (the collector is identified and hands it over later, donor by donor).
  -- Bank, UPI and cheque wait for the Treasurer to validate them against their proof. A Treasurer entry is validated on the spot.
  v_treasurer := (v_persona = 'admin_treasurer');
  v_instant := v_treasurer or v_acct.type = 'cash';
  v_no := app.next_doc_no('donation', p_year_id);

  if v_instant then
    v_ty := app.build_thank_you_note(v_org, p_donor_id, p_amount, v_no, p_received_on);
  end if;

  insert into public.donation_payments (
    doc_no, year_id, pledge_id, amount, mode_id, account_id, received_on, txn_ref, notes,
    status, verified_by, verified_at, created_by, created_for, solicitor_id, solicitor_name,
    collector_id, event_id, activity_id, purpose, thank_you_note, thank_you_generated_at
  ) values (
    v_no, p_year_id, v_pl.id, p_amount, p_mode_id,
    case when v_instant then v_acct.id else null end,
    p_received_on, nullif(btrim(coalesce(p_txn_ref, '')), ''), p_notes,
    case when v_instant then 'verified' else 'pending_verification' end,
    case when v_treasurer then v_uid else null end,
    case when v_instant then now() else null end,
    v_uid, coalesce(p_created_for, v_uid), p_solicitor_id, nullif(btrim(coalesce(p_solicitor_name, '')), ''),
    case when v_acct.type = 'cash' then v_uid else null end,
    coalesce(p_event_id, v_pl.event_id), coalesce(p_activity_id, v_pl.activity_id),
    coalesce(nullif(btrim(coalesce(p_purpose, '')), ''), v_pl.purpose),
    v_ty, case when v_instant then now() else null end
  ) returning id into v_id;

  if v_instant then
    perform app.post_ledger(p_year_id, v_acct.id, p_received_on, 'in', p_amount, 'donation_payment', v_id, v_no);
  else
    for v_admin in
      select m.user_id from public.organisation_memberships m
      where m.organisation_id = v_org and m.status = 'active' and m.persona = 'admin_treasurer'
    loop
      insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
      values (v_org, v_admin.user_id, 'donation_pending',
              'Donation pending verification: ' || v_no,
              v_donor.full_name || ' · ' || v_mode.name,
              jsonb_build_object('donation_payment_id', v_id));
    end loop;
  end if;

  if p_proof is not null and jsonb_typeof(p_proof) = 'object'
     and nullif(p_proof ->> 'storage_path', '') is not null then
    perform app.attach_receipt_proof(p_proof, v_id, null);
  end if;

  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- ------------------------------------------------------------------ 2. One active event at a time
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
  perform app.audit_ctx(null, null);
end $$;

-- A unique index makes the rule hold even if two people activate at the same moment.
create unique index if not exists events_one_active_per_org on public.events (organisation_id) where status = 'active';

-- ------------------------------------------------------------------ 3. Closing cancels uncollected donation commitments
create or replace function public.finalise_event(p_event_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.events; r record;
begin
  perform app.require_permission('event.close');
  perform app.audit_ctx('finalise_event', p_reason);
  select * into e from public.events where id = p_event_id and organisation_id = app.active_org() for update;
  if not found then raise exception 'event not found' using errcode = 'P0002'; end if;
  if e.status <> 'active' then raise exception 'only the active event can be closed' using errcode = '22023'; end if;
  for r in select * from public.event_closing_summary(p_event_id) where item in ('pending_donations', 'pending_expenses', 'pending_reimbursements', 'cash_handovers_pending') and n > 0 loop
    raise exception 'cannot close the event: % item(s) still open (%)', r.n, r.item using errcode = '23514';
  end loop;
  -- Promises that were never collected are cancelled, not carried over. What was received stays.
  update public.pledges pl
     set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = 'Event closed with the commitment uncollected'
   where pl.event_id = p_event_id and pl.organisation_id = e.organisation_id and pl.status = 'active'
     and pl.committed_amount > coalesce((select sum(dp.amount) from public.donation_payments dp
                                          where dp.pledge_id = pl.id and dp.status in ('pending_verification', 'verified')), 0);
  update public.events set status = 'completed', updated_at = now(), updated_by = auth.uid() where id = p_event_id;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ 4. A transfer cannot overdraw Cash
create or replace function public.transfer_funds(p_from uuid, p_to uuid, p_amount numeric, p_date date, p_memo text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.active_org(); v_year uuid; v_id uuid; v_from public.accounts; v_bal numeric;
begin
  perform app.require_permission('account.transfer');
  perform app.check_amount(p_amount);
  if p_from = p_to then raise exception 'choose two different accounts' using errcode = '22023'; end if;
  if (select count(*) from public.accounts where id in (p_from, p_to) and is_active and organisation_id = v_org) <> 2 then
    raise exception 'unknown or inactive account';
  end if;
  select * into v_from from public.accounts where id = p_from;
  if v_from.type = 'cash' then
    select balance into v_bal from public.v_account_balances where account_id = p_from;
    if p_amount > v_bal then
      raise exception 'cannot transfer % from % because it holds only %', p_amount, v_from.name, v_bal using errcode = '22003';
    end if;
  end if;
  select id into v_year from public.puja_years where organisation_id = v_org and p_date between start_date and end_date;
  if v_year is null then raise exception 'no year covers %', p_date using errcode = '22008'; end if;
  perform app.audit_ctx('transfer_funds', p_memo);
  insert into public.account_transfers (from_account_id, to_account_id, amount, transfer_date, year_id, memo)
  values (p_from, p_to, p_amount, p_date, v_year, p_memo) returning id into v_id;
  perform app.post_ledger(v_year, p_from, p_date, 'out', p_amount, 'transfer', v_id, coalesce(p_memo, 'transfer'));
  perform app.post_ledger(v_year, p_to,   p_date, 'in',  p_amount, 'transfer', v_id, coalesce(p_memo, 'transfer'));
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- ------------------------------------------------------------------ 5. Fund summary includes sponsorship receipts
-- New columns go last. `collected` is now donations + sponsorship receipts + direct-to-vendor contributions.
create or replace view public.v_fund_summary with (security_invoker = true) as
select y.id as year_id, y.label, y.status,
  o.opening,
  pl.committed,
  d.verified as collected_via_accounts,
  x.donor_funded as collected_via_donor_payment,
  (d.verified + sp.received + x.donor_funded)::numeric(14,2) as collected,
  (pl.committed - d.verified - x.donor_funded)::numeric(14,2) as pending,
  b.budget_total,
  x.spent,
  (b.budget_total - x.spent)::numeric(14,2) as budget_remaining,
  l.net_movement,
  (o.opening + d.verified + sp.received + x.donor_funded - x.spent)::numeric(14,2) as closing,
  l.ledger_balance,
  sp.received as sponsorship_received
from public.puja_years y
cross join lateral (select coalesce(sum(case le.direction when 'in' then le.amount else -le.amount end), 0)::numeric(14,2) as opening
                    from public.ledger_entries le join public.accounts a on a.id = le.account_id
                    where le.year_id = y.id and le.source_type = 'opening' and a.type <> 'pass_through') o
cross join lateral (select coalesce(sum(committed_amount), 0)::numeric(14,2) as committed from public.pledges where year_id = y.id and status <> 'cancelled') pl
cross join lateral (select coalesce(sum(amount), 0)::numeric(14,2) as verified from public.donation_payments where year_id = y.id and status = 'verified') d
cross join lateral (select coalesce(sum(amount), 0)::numeric(14,2) as received from public.sponsorship_payments where year_id = y.id and status = 'verified') sp
cross join lateral (select coalesce(sum(ep.amount), 0)::numeric(14,2) as spent,
                           coalesce(sum(ep.amount) filter (where f.is_donor_funded), 0)::numeric(14,2) as donor_funded
                    from public.expense_payments ep join public.funded_by_types f on f.id = ep.funded_by_id
                    where ep.year_id = y.id and ep.status = 'posted') x
cross join lateral (select coalesce(sum(budget_amount), 0)::numeric(14,2) as budget_total from public.budget_lines where year_id = y.id and is_current) b
cross join lateral (select
        coalesce(sum(case le.direction when 'in' then le.amount else -le.amount end) filter (where le.source_type <> 'opening'), 0)::numeric(14,2) as net_movement,
        coalesce(sum(case le.direction when 'in' then le.amount else -le.amount end), 0)::numeric(14,2) as ledger_balance
      from public.ledger_entries le join public.accounts a on a.id = le.account_id
      where le.year_id = y.id and a.type <> 'pass_through') l;

-- ------------------------------------------------------------------ 6. High-level summary for every signed-in person
create or replace function public.dashboard_totals(p_year_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_detail boolean := app.has_permission('totals.read');
begin
  if not app.is_active_user() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if not exists (select 1 from public.puja_years where id = p_year_id and organisation_id = app.active_org()) then
    raise exception 'unknown year' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'fund', (select to_jsonb(fs) from public.v_fund_summary fs where fs.year_id = p_year_id),
    'accounts_all_time', coalesce((select jsonb_agg(to_jsonb(ab) order by ab.sort_order, ab.name)
                                    from public.v_account_balances ab
                                    join public.accounts a on a.id = ab.account_id and a.organisation_id = app.active_org()
                                   where ab.is_active), '[]'::jsonb),
    'accounts_year', case when v_detail then coalesce((select jsonb_agg(to_jsonb(ay)) from public.v_account_balances_year ay where ay.year_id = p_year_id), '[]'::jsonb) else '[]'::jsonb end,
    'by_category', case when v_detail then coalesce((select jsonb_agg(jsonb_build_object(
          'category_id', dc.id, 'name', dc.name, 'color', dc.color,
          'committed', x.committed, 'received', x.received) order by dc.sort_order, dc.name)
        from public.donor_categories dc
        cross join lateral (select coalesce(sum(committed_amount), 0) as committed, coalesce(sum(received), 0) as received
                            from public.v_pledge_status where year_id = p_year_id and donor_category_id = dc.id) x
        where dc.organisation_id = app.active_org() and (dc.is_active or x.committed > 0)), '[]'::jsonb) else '[]'::jsonb end,
    'budget', case when v_detail then coalesce((select jsonb_agg(to_jsonb(b) order by b.category) from public.v_budget_vs_actual b where b.year_id = p_year_id), '[]'::jsonb) else '[]'::jsonb end
  );
end $$;
