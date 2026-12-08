-- v2.0 Phase 1: Multiple commitments, OBO (created_for), Solicitor, Non-cash donation verification,
-- Thank You acknowledgement generation, Duplicate donation detection, Cash Handover reconciliation, and Ageing.

-- ------------------------------------------------------------------ 1. Pledges (multiple per donor/year allowed) + Donation fields
alter table public.pledges drop constraint if exists pledges_year_id_donor_id_key;

alter table public.pledges
  add column if not exists event_id         uuid references public.events (id),
  add column if not exists activity_id      uuid references public.activities (id),
  add column if not exists purpose          text,
  add column if not exists is_restricted    boolean not null default false,
  add column if not exists restriction_note text,
  add column if not exists created_for      uuid references public.profiles (id),
  add column if not exists solicitor_id     uuid references public.profiles (id),
  add column if not exists solicitor_name   text,
  add column if not exists status           text not null default 'active'
    check (status in ('active', 'fulfilled', 'cancelled')),
  add column if not exists cancelled_at     timestamptz,
  add column if not exists cancelled_by     uuid references public.profiles (id),
  add column if not exists cancel_reason    text;

drop trigger if exists pledges_same_org on public.pledges;
create trigger pledges_same_org before insert or update on public.pledges for each row execute function
  app.check_same_org('year_id:puja_years', 'donor_id:donors', 'donor_category_id:donor_categories', 'event_id:events', 'activity_id:activities');

alter table public.donation_payments
  add column if not exists created_for            uuid references public.profiles (id),
  add column if not exists solicitor_id           uuid references public.profiles (id),
  add column if not exists solicitor_name         text,
  add column if not exists collector_id           uuid references public.profiles (id),
  add column if not exists event_id               uuid references public.events (id),
  add column if not exists activity_id            uuid references public.activities (id),
  add column if not exists purpose                text,
  add column if not exists thank_you_note         text,
  add column if not exists thank_you_generated_at timestamptz,
  add column if not exists reverses_payment_id    uuid references public.donation_payments (id);

drop trigger if exists donation_payments_same_org on public.donation_payments;
create trigger donation_payments_same_org before insert or update on public.donation_payments for each row execute function
  app.check_same_org('year_id:puja_years', 'pledge_id:pledges', 'mode_id:payment_modes', 'account_id:accounts', 'event_id:events', 'activity_id:activities', 'reverses_payment_id:donation_payments');

-- Allow Thank You note stamping on verified donations without violating immutability.
create or replace function app.guard_donation_payment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'donation payments are never deleted; void instead' using errcode = '42501';
  end if;
  if (new.doc_no, new.year_id, new.pledge_id, new.amount, new.mode_id, new.received_on, new.created_by, new.created_at)
     is distinct from
     (old.doc_no, old.year_id, old.pledge_id, old.amount, old.mode_id, old.received_on, old.created_by, old.created_at) then
    raise exception 'a recorded donation cannot be edited; void it and enter a new one' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'pending_verification' and new.status in ('verified', 'rejected'))
    or (old.status = 'verified' and new.status = 'void')
  ) then
    raise exception 'invalid donation status change % -> %', old.status, new.status using errcode = '42501';
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ 2. Thank You Note helper
create function app.build_thank_you_note(
  p_org uuid, p_donor_id uuid, p_amount numeric, p_doc_no text, p_received_on date
) returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v_org_name text;
  v_sym text;
  v_donor text;
  v_tpl text;
begin
  select coalesce(o.name, '') into v_org_name from public.organisations o where o.id = p_org;
  select coalesce(value #>> '{}', '') into v_sym from public.settings where organisation_id = p_org and key = 'currency.symbol';
  select coalesce(full_name, '') into v_donor from public.donors where id = p_donor_id;
  select value #>> '{}' into v_tpl from public.settings where organisation_id = p_org and key = 'thank_you.template';

  if nullif(btrim(coalesce(v_tpl, '')), '') is null then
    v_tpl := 'Dear {donor}, thank you for your generous contribution of {currency}{amount} to {org} (Ref: {ref}, Date: {date}).';
  end if;

  return replace(replace(replace(replace(replace(
    v_tpl,
    '{donor}', v_donor),
    '{currency}', coalesce(v_sym, '')),
    '{amount}', to_char(p_amount, 'FM999,999,990.00')),
    '{org}', v_org_name),
    '{ref}', p_doc_no);
end $$;

-- Replace {date} separately so expression stays clean.
create or replace function app.build_thank_you_note(
  p_org uuid, p_donor_id uuid, p_amount numeric, p_doc_no text, p_received_on date
) returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v_org_name text;
  v_sym text;
  v_donor text;
  v_tpl text;
begin
  select coalesce(o.name, '') into v_org_name from public.organisations o where o.id = p_org;
  select coalesce(value #>> '{}', '') into v_sym from public.settings where organisation_id = p_org and key = 'currency.symbol';
  select coalesce(full_name, '') into v_donor from public.donors where id = p_donor_id;
  select value #>> '{}' into v_tpl from public.settings where organisation_id = p_org and key = 'thank_you.template';

  if nullif(btrim(coalesce(v_tpl, '')), '') is null then
    v_tpl := 'Dear {donor}, thank you for your generous contribution of {currency}{amount} to {org} (Ref: {ref}, Date: {date}).';
  end if;

  v_tpl := replace(v_tpl, '{donor}', v_donor);
  v_tpl := replace(v_tpl, '{currency}', coalesce(v_sym, ''));
  v_tpl := replace(v_tpl, '{amount}', to_char(p_amount, 'FM999,999,990.00'));
  v_tpl := replace(v_tpl, '{org}', v_org_name);
  v_tpl := replace(v_tpl, '{ref}', p_doc_no);
  v_tpl := replace(v_tpl, '{date}', coalesce(p_received_on::text, ''));
  return v_tpl;
end $$;

-- ------------------------------------------------------------------ 3. Standalone Commitments + Multiple Commitments per donor/year
create function public.create_commitment(
  p_year_id uuid, p_donor_id uuid, p_committed numeric, p_category_id uuid default null,
  p_event_id uuid default null, p_activity_id uuid default null, p_purpose text default null,
  p_is_restricted boolean default false, p_restriction_note text default null,
  p_created_for uuid default null, p_solicitor_id uuid default null, p_solicitor_name text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_donor public.donors;
  v_cat uuid;
  v_for uuid := coalesce(p_created_for, v_uid);
  v_id uuid;
begin
  perform app.require_permission('donation.record');
  if p_created_for is not null and p_created_for <> v_uid then
    perform app.require_permission('obo.submit');
  end if;
  if p_committed is null or p_committed <= 0 then
    raise exception 'committed amount must be greater than zero' using errcode = '22003';
  end if;
  select * into v_donor from public.donors where id = p_donor_id and is_active;
  if not found then raise exception 'unknown or inactive donor'; end if;
  v_cat := coalesce(p_category_id, v_donor.donor_category_id);
  if v_cat is null then raise exception 'a donor category is required' using errcode = '22004'; end if;
  if p_is_restricted and nullif(btrim(coalesce(p_restriction_note, '')), '') is null and p_event_id is null then
    raise exception 'specify the restriction or event for a restricted donation commitment' using errcode = '22004';
  end if;

  perform app.audit_ctx('create_commitment', p_purpose);
  insert into public.pledges (
    year_id, donor_id, donor_category_id, committed_amount, notes, created_by,
    event_id, activity_id, purpose, is_restricted, restriction_note, created_for,
    solicitor_id, solicitor_name, status
  ) values (
    p_year_id, p_donor_id, v_cat, p_committed, nullif(btrim(coalesce(p_purpose, '')), ''), v_uid,
    p_event_id, p_activity_id, nullif(btrim(coalesce(p_purpose, '')), ''), coalesce(p_is_restricted, false),
    nullif(btrim(coalesce(p_restriction_note, '')), ''), v_for,
    p_solicitor_id, nullif(btrim(coalesce(p_solicitor_name, '')), ''), 'active'
  ) returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- Keep legacy set_pledge signature compatible (updates latest active pledge or creates one).
create or replace function public.set_pledge(p_year_id uuid, p_donor_id uuid, p_committed numeric, p_category_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_pl public.pledges; v_donor public.donors; v_uid uuid := auth.uid();
begin
  perform app.require_permission('donation.record');
  perform app.audit_ctx('set_pledge', null);
  if p_committed is null or p_committed < 0 then raise exception 'committed amount cannot be negative' using errcode = '22003'; end if;
  select * into v_donor from public.donors where id = p_donor_id and is_active;
  if not found then raise exception 'unknown or inactive donor'; end if;
  select * into v_pl from public.pledges
   where year_id = p_year_id and donor_id = p_donor_id and status = 'active'
   order by created_at desc limit 1 for update;
  if not found then
    insert into public.pledges (year_id, donor_id, donor_category_id, committed_amount, created_by, created_for)
    values (p_year_id, p_donor_id, coalesce(p_category_id, v_donor.donor_category_id), p_committed, v_uid, v_uid)
    returning * into v_pl;
  elsif p_committed > v_pl.committed_amount then
    update public.pledges set committed_amount = p_committed where id = v_pl.id;
  elsif p_committed < v_pl.committed_amount then
    raise exception 'a pledge can only go up (currently %)', v_pl.committed_amount using errcode = '22003';
  end if;
  perform app.audit_ctx(null, null);
  return v_pl.id;
end $$;

-- ------------------------------------------------------------------ 4. Record Donation (Cash instant vs Non-cash pending verification by Volunteer)
drop function if exists public.record_donation(uuid, uuid, numeric, uuid, date, text, numeric, uuid, text, jsonb);
create function public.record_donation(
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

  -- A donation is recorded at once, but only counts in balances once validated. Entries made by an
  -- Admin/Treasurer are validated on the spot; everyone else's wait for validation (one by one, in bulk,
  -- or through cash handover reconciliation).
  v_instant := (v_persona = 'admin_treasurer');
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
    case when v_instant then v_uid else null end,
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

-- ------------------------------------------------------------------ 5. Verify / Reject Non-Cash Donations
create function app.validate_donation(p_payment_id uuid, p_enforce_checker boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := app.active_org();
  p public.donation_payments;
  m public.payment_modes;
  a public.accounts;
  pl public.pledges;
  v_ty text;
begin
  select * into p from public.donation_payments where id = p_payment_id and organisation_id = v_org for update;
  if not found then raise exception 'donation payment not found'; end if;
  if p.status <> 'pending_verification' then
    raise exception 'only a pending payment can be validated (it is %)', p.status;
  end if;
  if p_enforce_checker and (p.created_by = v_uid or p.created_for = v_uid) then
    raise exception 'maker-checker: you cannot validate a donation you recorded or were named on' using errcode = '42501';
  end if;
  select * into m from public.payment_modes where id = p.mode_id;
  if m.requires_proof and not app.has_active_proof('donation_payment', p.id) then
    raise exception 'a receipt or screenshot is required before validating a % payment', m.name using errcode = '22004';
  end if;
  select * into a from public.accounts where id = m.default_account_id and is_active;
  if not found then raise exception 'payment mode % has no active account to post to', m.name; end if;

  select * into pl from public.pledges where id = p.pledge_id;
  v_ty := app.build_thank_you_note(v_org, pl.donor_id, p.amount, p.doc_no, p.received_on);

  update public.donation_payments
     set status = 'verified', verified_by = v_uid, verified_at = now(), account_id = a.id,
         thank_you_note = v_ty, thank_you_generated_at = now()
   where id = p.id;
  perform app.post_ledger(p.year_id, a.id, p.received_on, 'in', p.amount, 'donation_payment', p.id, p.doc_no);
end $$;

-- Validate one donation.
create function public.verify_donation(p_payment_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_permission('donation.verify');
  perform app.audit_ctx('verify_donation', null);
  perform app.validate_donation(p_payment_id, true);
  perform app.audit_ctx(null, null);
end $$;

-- Validate many at once. With no list, every pending donation in the year that the caller may validate
-- (i.e. not their own) is validated. Returns how many were validated.
create function public.verify_donations(p_year_id uuid, p_payment_ids uuid[] default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_org uuid := app.active_org(); r record; v_n int := 0;
begin
  perform app.require_permission('donation.verify');
  perform app.audit_ctx('verify_donations', null);
  for r in
    select dp.id from public.donation_payments dp
    where dp.organisation_id = v_org and dp.year_id = p_year_id and dp.status = 'pending_verification'
      and (p_payment_ids is null or dp.id = any(p_payment_ids))
      and dp.created_by is distinct from v_uid and dp.created_for is distinct from v_uid
    order by dp.received_on, dp.doc_no
  loop
    perform app.validate_donation(r.id, true);
    v_n := v_n + 1;
  end loop;
  perform app.audit_ctx(null, null);
  return v_n;
end $$;

create function public.reject_donation(p_payment_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_org uuid := app.active_org(); p public.donation_payments;
begin
  perform app.require_permission('donation.verify');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is required' using errcode = '22004';
  end if;
  perform app.audit_ctx('reject_donation', p_reason);
  select * into p from public.donation_payments where id = p_payment_id and organisation_id = v_org for update;
  if not found then raise exception 'donation payment not found'; end if;
  if p.status <> 'pending_verification' then
    raise exception 'only a pending payment can be rejected (it is %)', p.status;
  end if;
  if p.created_by = v_uid or p.created_for = v_uid then
    raise exception 'maker-checker: you cannot reject a donation you recorded or were named on' using errcode = '42501';
  end if;
  update public.donation_payments
     set status = 'rejected', rejected_by = v_uid, rejected_at = now(), reject_reason = btrim(p_reason)
   where id = p.id;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ 6. Duplicate Donation Detection
create function public.find_duplicate_donations(
  p_donor_id uuid, p_amount numeric, p_received_on date,
  p_mode_id uuid default null, p_sha256 text default null
) returns table (payment_id uuid, doc_no text, received_on date, status text, reason text)
language sql stable security invoker set search_path = '' as $$
  select dp.id, dp.doc_no, dp.received_on, dp.status,
         case
           when nullif(btrim(coalesce(p_sha256, '')), '') is not null
             and exists (select 1 from public.attachments a where a.donation_payment_id = dp.id and a.sha256 = lower(btrim(p_sha256)) and a.removed_at is null)
             then 'matching proof attachment'
           else 'same donor, amount and date'
         end as reason
  from public.donation_payments dp
  join public.pledges pl on pl.id = dp.pledge_id
  where dp.status in ('pending_verification', 'verified')
    and (
      (p_donor_id is not null and pl.donor_id = p_donor_id and dp.amount = p_amount
       and dp.received_on between (p_received_on - 3) and (p_received_on + 3)
       and (p_mode_id is null or dp.mode_id = p_mode_id))
      or (nullif(btrim(coalesce(p_sha256, '')), '') is not null
          and exists (select 1 from public.attachments a where a.donation_payment_id = dp.id and a.sha256 = lower(btrim(p_sha256)) and a.removed_at is null))
    );
$$;

create view public.v_duplicate_donations with (security_invoker = true) as
select a.organisation_id, a.id as payment_id, b.id as duplicate_of, a.doc_no, b.doc_no as duplicate_doc_no,
       'same donor, amount and date'::text as reason
from public.donation_payments a
join public.pledges pa on pa.id = a.pledge_id
join public.donation_payments b on b.organisation_id = a.organisation_id and b.doc_no < a.doc_no
join public.pledges pb on pb.id = b.pledge_id and pb.donor_id = pa.donor_id
where a.status in ('pending_verification', 'verified')
  and b.status in ('pending_verification', 'verified')
  and a.amount = b.amount
  and a.received_on = b.received_on;

-- ------------------------------------------------------------------ 7. Cash Handover & Donor-wise Reconciliation
create table public.cash_handovers (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  year_id         uuid not null references public.puja_years (id),
  collector_id    uuid not null references public.profiles (id),
  received_by     uuid references public.profiles (id),
  handover_date   date not null,
  total_amount    numeric(14,2) not null check (total_amount > 0),
  status          text not null default 'pending' check (status in ('pending', 'reconciled', 'disputed')),
  notes           text,
  dispute_reason  text,
  reconciled_at   timestamptz,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now()
);
create index cash_handovers_org_idx on public.cash_handovers (organisation_id, year_id, status);

create table public.cash_handover_items (
  id                  uuid primary key default gen_random_uuid(),
  organisation_id     uuid not null default app.active_org() references public.organisations (id),
  handover_id         uuid not null references public.cash_handovers (id),
  donation_payment_id uuid not null references public.donation_payments (id),
  donor_id            uuid not null references public.donors (id),
  amount              numeric(14,2) not null check (amount > 0),
  unique (handover_id, donation_payment_id)
);

create trigger cash_handovers_tenant before insert or update on public.cash_handovers
  for each row execute function app.enforce_tenant();
create trigger cash_handovers_same_org before insert or update on public.cash_handovers
  for each row execute function app.check_same_org('year_id:puja_years');
create trigger cash_handovers_audit after insert or update or delete on public.cash_handovers
  for each row execute function app.audit_trigger();
create trigger cash_handovers_no_delete before delete on public.cash_handovers
  for each row execute function app.forbid_change();

create trigger cash_handover_items_tenant before insert or update on public.cash_handover_items
  for each row execute function app.enforce_tenant();
create trigger cash_handover_items_same_org before insert or update on public.cash_handover_items
  for each row execute function app.check_same_org('handover_id:cash_handovers', 'donation_payment_id:donation_payments', 'donor_id:donors');
create trigger cash_handover_items_no_delete before delete on public.cash_handover_items
  for each row execute function app.forbid_change();

create view public.v_unhanded_cash_donations with (security_invoker = true) as
select dp.organisation_id, dp.id as donation_payment_id, dp.doc_no, dp.year_id,
       dp.received_on, dp.amount, pl.donor_id,
       coalesce(dp.collector_id, dp.created_by) as collector_id
from public.donation_payments dp
join public.pledges pl on pl.id = dp.pledge_id
join public.payment_modes pm on pm.id = dp.mode_id
join public.accounts a on a.id = pm.default_account_id and a.type = 'cash'
where dp.status in ('pending_verification', 'verified')
  and not exists (
    select 1 from public.cash_handover_items chi
    join public.cash_handovers ch on ch.id = chi.handover_id
    where chi.donation_payment_id = dp.id and ch.status in ('pending', 'reconciled')
  );

create function public.submit_cash_handover(
  p_year_id uuid, p_donation_payment_ids uuid[], p_handover_date date,
  p_collector_id uuid default null, p_notes text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := app.active_org();
  v_uid uuid := auth.uid();
  v_collector uuid := coalesce(p_collector_id, v_uid);
  v_total numeric := 0;
  v_id uuid;
  v_dp record;
  v_pid uuid;
  v_cnt int := 0;
begin
  if not (app.has_permission('donation.record') or app.has_permission('expense.pay') or app.has_permission('donation.verify')) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if coalesce(array_length(p_donation_payment_ids, 1), 0) = 0 then
    raise exception 'select at least one cash donation to hand over' using errcode = '22004';
  end if;
  if v_collector <> v_uid and not (app.has_permission('donation.verify') or app.has_permission('money.read_all')) then
    raise exception 'you can only submit cash handover for your own collections' using errcode = '42501';
  end if;
  perform app.check_date(p_handover_date, p_year_id);

  for v_pid in select distinct unnest(p_donation_payment_ids) loop
    select dp.id, dp.amount, pl.donor_id, coalesce(dp.collector_id, dp.created_by) as col
      into v_dp
    from public.donation_payments dp
    join public.pledges pl on pl.id = dp.pledge_id
    join public.payment_modes pm on pm.id = dp.mode_id
    join public.accounts a on a.id = pm.default_account_id and a.type = 'cash'
    where dp.id = v_pid and dp.organisation_id = v_org and dp.year_id = p_year_id and dp.status in ('pending_verification', 'verified');
    if not found then
      raise exception 'donation % is not an eligible cash collection', v_pid;
    end if;
    if v_dp.col <> v_collector then
      raise exception 'donation % belongs to a different collector', v_pid using errcode = '22023';
    end if;
    if exists (
      select 1 from public.cash_handover_items chi
      join public.cash_handovers ch on ch.id = chi.handover_id
      where chi.donation_payment_id = v_pid and ch.status in ('pending', 'reconciled')
    ) then
      raise exception 'donation % is already included in a pending or reconciled handover', v_pid using errcode = '23505';
    end if;
    v_total := v_total + v_dp.amount;
    v_cnt := v_cnt + 1;
  end loop;

  perform app.audit_ctx('submit_cash_handover', p_notes);
  insert into public.cash_handovers (organisation_id, year_id, collector_id, handover_date, total_amount, notes, created_by)
  values (v_org, p_year_id, v_collector, p_handover_date, v_total, nullif(btrim(coalesce(p_notes, '')), ''), v_uid)
  returning id into v_id;

  insert into public.cash_handover_items (organisation_id, handover_id, donation_payment_id, donor_id, amount)
  select v_org, v_id, dp.id, pl.donor_id, dp.amount
  from public.donation_payments dp
  join public.pledges pl on pl.id = dp.pledge_id
  where dp.id = any(p_donation_payment_ids);

  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.reconcile_cash_handover(
  p_handover_id uuid, p_accept boolean default true, p_reason text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.active_org(); v_uid uuid := auth.uid(); ch public.cash_handovers; r record;
begin
  if not (app.has_permission('donation.verify') or app.has_permission('expense.pay')) then
    raise exception 'permission denied: Treasurer verification required' using errcode = '42501';
  end if;
  select * into ch from public.cash_handovers where id = p_handover_id and organisation_id = v_org for update;
  if not found then raise exception 'cash handover not found'; end if;
  if ch.status <> 'pending' then raise exception 'cash handover is already %', ch.status; end if;
  if not p_accept and nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is required when disputing a cash handover' using errcode = '22004';
  end if;

  perform app.audit_ctx('reconcile_cash_handover', p_reason);
  if p_accept then
    -- Receiving the cash validates every pending donation in the handover.
    for r in select chi.donation_payment_id from public.cash_handover_items chi
             join public.donation_payments dp on dp.id = chi.donation_payment_id
             where chi.handover_id = ch.id and dp.status = 'pending_verification' loop
      perform app.validate_donation(r.donation_payment_id, true);
    end loop;
  end if;
  update public.cash_handovers
     set status = case when p_accept then 'reconciled' else 'disputed' end,
         received_by = v_uid,
         reconciled_at = now(),
         dispute_reason = case when not p_accept then btrim(p_reason) else null end
   where id = ch.id;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ 8. Update v_pledge_status with ageing, excess, and multiple-commitment fields
drop view if exists public.v_pledge_status cascade;
create view public.v_pledge_status with (security_invoker = true) as
select pl.organisation_id,
       pl.id as pledge_id,
       pl.year_id,
       pl.donor_id,
       pl.donor_category_id,
       pl.event_id,
       pl.activity_id,
       pl.purpose,
       pl.is_restricted,
       pl.restriction_note,
       pl.created_by,
       pl.created_for,
       pl.solicitor_id,
       pl.solicitor_name,
       pl.created_at,
       pl.committed_amount,
       r.via_accounts,
       r.via_donor_payment,
       r.received,
       (pl.committed_amount - r.received)::numeric(14,2) as balance_due,
       greatest(r.received - pl.committed_amount, 0)::numeric(14,2) as excess_amount,
       case
         when pl.status = 'cancelled' then 0
         when pl.committed_amount - r.received > 0 then greatest((app.local_today() - pl.created_at::date), 0)
         else 0
       end as days_pending,
       case
         when pl.status = 'cancelled' then 'cancelled'
         when r.received > pl.committed_amount then 'overpaid'
         when r.received > 0 and pl.committed_amount - r.received <= 0 then 'received'
         when r.received > 0 then 'partial'
         else 'pending'
       end as status
from public.pledges pl
cross join lateral (
  select coalesce((select sum(dp.amount) from public.donation_payments dp where dp.pledge_id = pl.id and dp.status = 'verified'), 0)::numeric(14,2) as via_accounts,
         -- Apply direct donor expense payments against the donor's oldest active pledge when multiple pledges exist.
         case
           when pl.id = (select p2.id from public.pledges p2 where p2.year_id = pl.year_id and p2.donor_id = pl.donor_id and p2.status <> 'cancelled' order by p2.created_at, p2.id limit 1)
           then coalesce((select sum(ep.amount) from public.expense_payments ep
                          where ep.donor_id = pl.donor_id and ep.year_id = pl.year_id and ep.status = 'posted'), 0)::numeric(14,2)
           else 0::numeric(14,2)
         end as via_donor_payment
) v
cross join lateral (select (v.via_accounts + v.via_donor_payment)::numeric(14,2) as received, v.via_accounts, v.via_donor_payment) r;

-- The cascade above also dropped v_flags (it reads v_pledge_status); put it back unchanged.
create view public.v_flags with (security_invoker = true) as
select 'no_bill'::text as flag, ep.year_id, ep.id as record_id, e.doc_no, ep.no_bill_reason as detail
from public.expense_payments ep join public.expenses e on e.id = ep.expense_id
where ep.status = 'posted' and ep.no_bill_reason is not null
union all
select 'unbudgeted', e.year_id, e.id, e.doc_no, 'no budget line for this category' from public.expenses e where e.unbudgeted and e.status not in ('rejected', 'cancelled')
union all
select 'needs_review', dp.year_id, dp.id, dp.doc_no, 'imported with a guessed value' from public.donation_payments dp where dp.needs_review and dp.status <> 'rejected'
union all
select 'needs_review', ep.year_id, ep.id, e.doc_no, 'imported with a guessed value' from public.expense_payments ep join public.expenses e on e.id = ep.expense_id where ep.needs_review and ep.status = 'posted'
union all
select 'overpaid', ps.year_id, ps.pledge_id, null, 'received exceeds committed' from public.v_pledge_status ps where ps.status = 'overpaid'
union all
select 'over_budget', b.year_id, b.category_id, b.category, 'spent exceeds budget' from public.v_budget_vs_actual b where b.variance is not null and b.variance < 0;

-- ------------------------------------------------------------------ 9. RLS & Grants
alter table public.cash_handovers enable row level security;
alter table public.cash_handover_items enable row level security;
revoke all on public.cash_handovers, public.cash_handover_items from public, anon, authenticated;
grant select on public.cash_handovers, public.cash_handover_items to authenticated;
revoke all on public.v_pledge_status, public.v_flags, public.v_duplicate_donations, public.v_unhanded_cash_donations from public, anon, authenticated;
grant select on public.v_pledge_status, public.v_flags, public.v_duplicate_donations, public.v_unhanded_cash_donations to authenticated;

create policy tenant_isolation on public.cash_handovers as restrictive for all to authenticated
  using (organisation_id = app.active_org()) with check (organisation_id = app.active_org());
create policy cash_handovers_read on public.cash_handovers for select to authenticated
  using (collector_id = (select auth.uid()) or created_by = (select auth.uid())
         or app.has_permission('money.read_all') or app.has_permission('donation.verify'));

create policy tenant_isolation on public.cash_handover_items as restrictive for all to authenticated
  using (organisation_id = app.active_org()) with check (organisation_id = app.active_org());
create policy cash_handover_items_read on public.cash_handover_items for select to authenticated
  using (exists (select 1 from public.cash_handovers ch where ch.id = handover_id));

-- Update donation_payments / pledges read policies so created_for and volunteer.activity_read also work cleanly.
drop policy if exists pledges_read on public.pledges;
create policy pledges_read on public.pledges for select to authenticated
  using (created_by = (select auth.uid()) or created_for = (select auth.uid())
         or app.has_permission('money.read_all') or app.has_permission('volunteer.activity_read'));

drop policy if exists donation_payments_read on public.donation_payments;
create policy donation_payments_read on public.donation_payments for select to authenticated
  using (created_by = (select auth.uid()) or created_for = (select auth.uid())
         or collector_id = (select auth.uid())
         or app.has_permission('money.read_all') or app.has_permission('volunteer.activity_read'));

revoke all on function
  app.validate_donation(uuid, boolean),
  app.build_thank_you_note(uuid, uuid, numeric, text, date),
  public.create_commitment(uuid, uuid, numeric, uuid, uuid, uuid, text, boolean, text, uuid, uuid, text),
  public.record_donation(uuid, uuid, numeric, uuid, date, text, numeric, uuid, text, jsonb, uuid, uuid, uuid, text, uuid, uuid, text),
  public.verify_donation(uuid),
  public.verify_donations(uuid, uuid[]),
  public.reject_donation(uuid, text),
  public.find_duplicate_donations(uuid, numeric, date, uuid, text),
  public.submit_cash_handover(uuid, uuid[], date, uuid, text),
  public.reconcile_cash_handover(uuid, boolean, text)
from public, anon;

grant execute on function
  public.create_commitment(uuid, uuid, numeric, uuid, uuid, uuid, text, boolean, text, uuid, uuid, text),
  public.record_donation(uuid, uuid, numeric, uuid, date, text, numeric, uuid, text, jsonb, uuid, uuid, uuid, text, uuid, uuid, text),
  public.verify_donation(uuid),
  public.verify_donations(uuid, uuid[]),
  public.reject_donation(uuid, text),
  public.find_duplicate_donations(uuid, numeric, date, uuid, text),
  public.submit_cash_handover(uuid, uuid[], date, uuid, text),
  public.reconcile_cash_handover(uuid, boolean, text)
to authenticated;
