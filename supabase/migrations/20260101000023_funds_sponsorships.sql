-- Release 2: funds and event allocations, planned/unplanned expenses, sponsorships.
-- A fund and an allocation are management concepts: they never create ledger or journal entries.

-- ------------------------------------------------------------------ funds
create table public.funds (
  id                  uuid primary key default gen_random_uuid(),
  organisation_id     uuid not null default app.active_org() references public.organisations (id),
  name                text not null check (btrim(name) <> ''),
  kind                text not null check (kind in ('unrestricted', 'restricted', 'contingency')),
  restricted_event_id uuid references public.events (id),      -- what a restricted fund may be spent on
  is_active           boolean not null default true,
  created_by          uuid default auth.uid(),
  created_at          timestamptz not null default now(),
  check (kind <> 'restricted' or restricted_event_id is not null)
);
create unique index funds_name_uq on public.funds (organisation_id, lower(name));

-- Allocation history: a revision adds a row and retires the previous one. Nothing is overwritten.
create table public.fund_allocations (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  fund_id         uuid not null references public.funds (id),
  event_id        uuid not null references public.events (id),
  amount          numeric(14,2) not null check (amount >= 0),
  revision        int not null default 1,
  is_current      boolean not null default true,
  reason          text,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (fund_id, event_id, revision)
);
create unique index fund_allocations_current_uq on public.fund_allocations (fund_id, event_id) where is_current;

-- Which fund a received payment belongs to (set while it is still pending verification).
create table public.payment_funds (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  source_type     text not null check (source_type in ('donation_payment', 'sponsorship_payment')),
  source_id       uuid not null,
  fund_id         uuid not null references public.funds (id),
  designated_by   uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (source_type, source_id)
);

-- How an expense is classified: planned or not, which event, which fund.
create table public.expense_classification (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  expense_id      uuid not null unique references public.expenses (id),
  is_planned      boolean not null default true,
  unplanned_reason text,
  is_emergency    boolean not null default false,
  event_id        uuid references public.events (id),
  fund_id         uuid references public.funds (id),
  classified_by   uuid default auth.uid(),
  classified_at   timestamptz not null default now(),
  check (is_planned or nullif(btrim(coalesce(unplanned_reason, '')), '') is not null)
);

-- ------------------------------------------------------------------ sponsorships
create table public.sponsors (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  name            text not null check (btrim(name) <> ''),
  contact_name    text, phone text, email text, notes text,
  is_active       boolean not null default true,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now()
);
create unique index sponsors_name_uq on public.sponsors (organisation_id, lower(btrim(name)));

create table public.sponsorship_packages (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  name            text not null check (btrim(name) <> ''),
  default_amount  numeric(14,2) check (default_amount is null or default_amount >= 0),
  benefits        text,
  sort_order      int not null default 100,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);
create unique index sponsorship_packages_name_uq on public.sponsorship_packages (organisation_id, lower(name));

create table public.sponsorships (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null default app.active_org() references public.organisations (id),
  year_id          uuid not null references public.puja_years (id),
  sponsor_id       uuid not null references public.sponsors (id),
  package_id       uuid references public.sponsorship_packages (id),
  event_id         uuid references public.events (id),
  committed_amount numeric(14,2) not null check (committed_amount >= 0),
  benefits         text,
  status           text not null default 'active' check (status in ('active', 'cancelled')),
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now()
);
create index sponsorships_year_idx on public.sponsorships (year_id, sponsor_id);

create table public.sponsorship_payments (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  doc_no          text not null,
  sponsorship_id  uuid not null references public.sponsorships (id),
  year_id         uuid not null references public.puja_years (id),
  amount          numeric(14,2) not null check (amount > 0),
  mode_id         uuid not null references public.payment_modes (id),
  account_id      uuid references public.accounts (id),
  received_on     date not null,
  txn_ref         text,
  notes           text,
  status          text not null default 'pending_verification'
                  check (status in ('pending_verification', 'verified', 'rejected', 'void')),
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  verified_by     uuid, verified_at timestamptz,
  rejected_by     uuid, rejected_at timestamptz, reject_reason text,
  voided_by       uuid, voided_at timestamptz, void_reason text,
  unique (organisation_id, doc_no)
);
create index sponsorship_payments_sp_idx on public.sponsorship_payments (sponsorship_id);

insert into public.document_kinds (kind, prefix, padding, reset_per_year) values ('sponsorship', 'SPN', 4, true) on conflict (kind) do nothing;

-- The ledger accepts sponsorship receipts.
alter table public.ledger_entries drop constraint ledger_entries_source_type_check;
alter table public.ledger_entries add constraint ledger_entries_source_type_check check (source_type in
  ('opening', 'donation_payment', 'expense_payment', 'donor_funded_in', 'donor_funded_out',
   'sponsorship_payment', 'transfer', 'advance_issued', 'advance_settled'));

-- ------------------------------------------------------------------ guards
-- A decided sponsorship payment cannot be edited; its status only moves along legal paths.
create function app.guard_sponsorship_payment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'sponsorship payments are never deleted' using errcode = '42501'; end if;
  if (new.amount, new.mode_id, new.sponsorship_id, new.received_on, new.doc_no, new.year_id)
     is distinct from (old.amount, old.mode_id, old.sponsorship_id, old.received_on, old.doc_no, old.year_id) then
    raise exception 'a recorded sponsorship payment cannot be edited; void it and record a new one' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'pending_verification' and new.status in ('verified', 'rejected')) or
       (old.status = 'verified' and new.status = 'void')) then
    raise exception 'illegal status change % -> %', old.status, new.status using errcode = '42501';
  end if;
  return new;
end $$;
create trigger sponsorship_payments_guard before update or delete on public.sponsorship_payments
  for each row execute function app.guard_sponsorship_payment();

create function app.guard_fund_allocation() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'allocations are history and are never deleted' using errcode = '42501'; end if;
  if (new.fund_id, new.event_id, new.amount, new.revision, new.reason) is distinct from (old.fund_id, old.event_id, old.amount, old.revision, old.reason)
     or (old.is_current = false and new.is_current = true) then
    raise exception 'an allocation can only be retired, not edited' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger fund_allocations_guard before update or delete on public.fund_allocations
  for each row execute function app.guard_fund_allocation();
create trigger payment_funds_no_change before update or delete on public.payment_funds for each row execute function app.forbid_change();
create trigger sponsorships_no_delete before delete on public.sponsorships for each row execute function app.forbid_change();
create trigger funds_no_delete before delete on public.funds for each row execute function app.forbid_change();

-- ------------------------------------------------------------------ workflow functions
create function public.create_fund(p_name text, p_kind text, p_event_id uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.require_permission('fund.manage');
  perform app.audit_ctx('create_fund', null);
  insert into public.funds (name, kind, restricted_event_id) values (btrim(p_name), p_kind, p_event_id) returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- Give an event its share of a fund. Revising keeps the earlier amounts as history.
create function public.allocate_fund(p_fund_id uuid, p_event_id uuid, p_amount numeric, p_reason text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare f public.funds; v_prev public.fund_allocations; v_id uuid;
begin
  perform app.require_permission('fund.manage');
  perform app.check_amount_nonneg(p_amount);
  select * into f from public.funds where id = p_fund_id and is_active;
  if not found then raise exception 'unknown or inactive fund'; end if;
  if not exists (select 1 from public.events where id = p_event_id) then raise exception 'unknown event'; end if;
  if f.kind = 'restricted' and f.restricted_event_id is distinct from p_event_id then
    raise exception 'restricted fund % can only be allocated to its own event', f.name using errcode = '23514';
  end if;
  select * into v_prev from public.fund_allocations where fund_id = p_fund_id and event_id = p_event_id and is_current for update;
  if found and nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is required to revise an allocation' using errcode = '22004';
  end if;
  perform app.audit_ctx('allocate_fund', p_reason);
  if found then update public.fund_allocations set is_current = false where id = v_prev.id; end if;
  insert into public.fund_allocations (fund_id, event_id, amount, revision, reason)
  values (p_fund_id, p_event_id, p_amount, coalesce(v_prev.revision, 0) + 1, p_reason) returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;
create function app.check_amount_nonneg(p_amount numeric) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_amount is null or p_amount < 0 or scale(p_amount) > 2 then raise exception 'invalid amount' using errcode = '22003'; end if;
end $$;

-- Designate a receipt for a fund, only while it is still waiting for verification.
create function public.designate_payment_fund(p_source_type text, p_source_id uuid, p_fund_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  perform app.require_permission('fund.manage');
  if p_source_type = 'donation_payment' then
    select status into v_status from public.donation_payments where id = p_source_id;
  elsif p_source_type = 'sponsorship_payment' then
    select status into v_status from public.sponsorship_payments where id = p_source_id;
  else raise exception 'unknown source type'; end if;
  if v_status is null then raise exception 'payment not found'; end if;
  if v_status <> 'pending_verification' then raise exception 'a fund can only be set before verification (it is %)', v_status; end if;
  if not exists (select 1 from public.funds where id = p_fund_id and is_active) then raise exception 'unknown or inactive fund'; end if;
  perform app.audit_ctx('designate_payment_fund', null);
  insert into public.payment_funds (source_type, source_id, fund_id) values (p_source_type, p_source_id, p_fund_id);
  perform app.audit_ctx(null, null);
end $$;

-- Planned or unplanned, event and fund. Restricted money may only be spent on its purpose.
create function public.classify_expense(p_expense_id uuid, p_planned boolean, p_reason text default null,
  p_event_id uuid default null, p_fund_id uuid default null, p_emergency boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.expenses; f public.funds;
begin
  perform app.require_permission('expense.submit');
  select * into e from public.expenses where id = p_expense_id for update;
  if not found then raise exception 'expense not found'; end if;
  if e.requested_by is distinct from auth.uid() and not app.has_permission('money.read_all') then
    raise exception 'only the requester or a reviewer can classify an expense' using errcode = '42501';
  end if;
  if e.status in ('paid', 'cancelled', 'rejected') then raise exception 'a % expense can no longer be classified', e.status; end if;
  if exists (select 1 from public.expense_payments where expense_id = e.id and status = 'posted') then
    raise exception 'an expense with payments can no longer be classified';
  end if;
  if not p_planned and nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a reason is required for an unplanned expense' using errcode = '22004';
  end if;
  if p_event_id is not null and not exists (select 1 from public.events where id = p_event_id) then raise exception 'unknown event'; end if;
  if p_fund_id is not null then
    select * into f from public.funds where id = p_fund_id and is_active;
    if not found then raise exception 'unknown or inactive fund'; end if;
    if f.kind = 'restricted' and f.restricted_event_id is distinct from p_event_id then
      raise exception 'restricted fund % cannot be used for this purpose', f.name using errcode = '23514';
    end if;
  end if;
  perform app.audit_ctx('classify_expense', p_reason);
  insert into public.expense_classification (expense_id, is_planned, unplanned_reason, is_emergency, event_id, fund_id)
  values (e.id, p_planned, nullif(btrim(coalesce(p_reason, '')), ''), p_emergency, p_event_id, p_fund_id)
  on conflict (expense_id) do update
    set is_planned = excluded.is_planned, unplanned_reason = excluded.unplanned_reason, is_emergency = excluded.is_emergency,
        event_id = excluded.event_id, fund_id = excluded.fund_id, classified_by = auth.uid(), classified_at = now();
  perform app.audit_ctx(null, null);
end $$;

-- Sponsorships --------------------------------------------------------
create function public.create_sponsorship(p_year_id uuid, p_sponsor_id uuid, p_committed numeric, p_package_id uuid default null,
  p_event_id uuid default null, p_benefits text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.require_permission('sponsorship.record');
  perform app.check_amount_nonneg(p_committed);
  if not exists (select 1 from public.sponsors where id = p_sponsor_id and is_active) then raise exception 'unknown or inactive sponsor'; end if;
  perform app.audit_ctx('create_sponsorship', null);
  insert into public.sponsorships (year_id, sponsor_id, package_id, event_id, committed_amount, benefits)
  values (p_year_id, p_sponsor_id, p_package_id, p_event_id, p_committed, p_benefits) returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.record_sponsorship_payment(p_sponsorship_id uuid, p_amount numeric, p_mode_id uuid, p_received_on date,
  p_txn_ref text default null, p_notes text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.sponsorships; m public.payment_modes; v_id uuid;
begin
  perform app.require_permission('sponsorship.record');
  perform app.check_amount(p_amount);
  select * into s from public.sponsorships where id = p_sponsorship_id and status = 'active';
  if not found then raise exception 'unknown or cancelled sponsorship'; end if;
  perform app.check_date(p_received_on, s.year_id);
  select * into m from public.payment_modes where id = p_mode_id and is_active;
  if not found then raise exception 'unknown or inactive payment mode'; end if;
  if m.requires_txn_ref and nullif(btrim(coalesce(p_txn_ref, '')), '') is null then
    raise exception 'a transaction reference is required for %', m.name using errcode = '22004';
  end if;
  perform app.audit_ctx('record_sponsorship_payment', null);
  insert into public.sponsorship_payments (doc_no, sponsorship_id, year_id, amount, mode_id, received_on, txn_ref, notes)
  values (app.next_doc_no('sponsorship', s.year_id), s.id, s.year_id, p_amount, p_mode_id, p_received_on, nullif(btrim(coalesce(p_txn_ref, '')), ''), p_notes)
  returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.verify_sponsorship_payment(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.sponsorship_payments; m public.payment_modes; a public.accounts;
begin
  perform app.require_permission('sponsorship.verify');
  perform app.audit_ctx('verify_sponsorship_payment', null);
  select * into p from public.sponsorship_payments where id = p_id for update;
  if not found then raise exception 'sponsorship payment not found'; end if;
  if p.status <> 'pending_verification' then raise exception 'only a pending payment can be verified (it is %)', p.status; end if;
  if p.created_by = auth.uid() then raise exception 'maker-checker: you cannot verify a payment you recorded' using errcode = '42501'; end if;
  select * into m from public.payment_modes where id = p.mode_id;
  select * into a from public.accounts where id = m.default_account_id and is_active;
  if not found then raise exception 'payment mode % has no active account to post to', m.name; end if;
  update public.sponsorship_payments set status = 'verified', verified_by = auth.uid(), verified_at = now(), account_id = a.id where id = p.id;
  perform app.post_ledger(p.year_id, a.id, p.received_on, 'in', p.amount, 'sponsorship_payment', p.id, p.doc_no);
  perform app.audit_ctx(null, null);
end $$;

create function public.reject_sponsorship_payment(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.sponsorship_payments;
begin
  perform app.require_permission('sponsorship.verify');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('reject_sponsorship_payment', p_reason);
  select * into p from public.sponsorship_payments where id = p_id for update;
  if not found then raise exception 'sponsorship payment not found'; end if;
  if p.status <> 'pending_verification' then raise exception 'only a pending payment can be rejected (it is %)', p.status; end if;
  if p.created_by = auth.uid() then raise exception 'maker-checker: you cannot reject a payment you recorded' using errcode = '42501'; end if;
  update public.sponsorship_payments set status = 'rejected', rejected_by = auth.uid(), rejected_at = now(), reject_reason = p_reason where id = p.id;
  perform app.audit_ctx(null, null);
end $$;

create function public.void_sponsorship_payment(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.sponsorship_payments;
begin
  perform app.require_permission('sponsorship.void');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('void_sponsorship_payment', p_reason);
  select * into p from public.sponsorship_payments where id = p_id for update;
  if not found then raise exception 'sponsorship payment not found'; end if;
  if p.status <> 'verified' then raise exception 'only a verified payment can be voided (it is %)', p.status; end if;
  update public.sponsorship_payments set status = 'void', voided_by = auth.uid(), voided_at = now(), void_reason = p_reason where id = p.id;
  perform app.reverse_source(p.id, app.local_today(), 'void ' || p.doc_no || ': ' || p_reason);
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ views
create view public.v_sponsorship_status with (security_invoker = true) as
select s.id as sponsorship_id, s.organisation_id, s.year_id, s.sponsor_id, s.event_id, s.committed_amount,
       coalesce(sum(p.amount) filter (where p.status = 'verified'), 0)::numeric(14,2) as received,
       coalesce(sum(p.amount) filter (where p.status = 'pending_verification'), 0)::numeric(14,2) as awaiting_verification,
       greatest(s.committed_amount - coalesce(sum(p.amount) filter (where p.status = 'verified'), 0), 0)::numeric(14,2) as outstanding,
       case when s.status = 'cancelled' then 'cancelled'
            when coalesce(sum(p.amount) filter (where p.status = 'verified'), 0) = 0 then 'pending'
            when coalesce(sum(p.amount) filter (where p.status = 'verified'), 0) < s.committed_amount then 'partial'
            when coalesce(sum(p.amount) filter (where p.status = 'verified'), 0) = s.committed_amount then 'received'
            else 'overpaid' end as status
from public.sponsorships s left join public.sponsorship_payments p on p.sponsorship_id = s.id
group by s.id;

-- Fund position: money designated to the fund, what has been allocated out, and what has been spent from it.
create view public.v_fund_utilisation with (security_invoker = true) as
select f.id as fund_id, f.organisation_id, f.name, f.kind, f.restricted_event_id,
       (coalesce((select sum(dp.amount) from public.payment_funds pf join public.donation_payments dp on dp.id = pf.source_id and pf.source_type = 'donation_payment'
                   where pf.fund_id = f.id and dp.status = 'verified'), 0)
      + coalesce((select sum(sp.amount) from public.payment_funds pf join public.sponsorship_payments sp on sp.id = pf.source_id and pf.source_type = 'sponsorship_payment'
                   where pf.fund_id = f.id and sp.status = 'verified'), 0))::numeric(14,2) as received,
       coalesce((select sum(a.amount) from public.fund_allocations a where a.fund_id = f.id and a.is_current), 0)::numeric(14,2) as allocated,
       coalesce((select sum(ep.amount) from public.expense_classification c join public.expense_payments ep on ep.expense_id = c.expense_id and ep.status = 'posted'
                  where c.fund_id = f.id), 0)::numeric(14,2) as spent
from public.funds f;

-- ------------------------------------------------------------------ security
do $$
declare t text;
begin
  foreach t in array array['funds', 'fund_allocations', 'payment_funds', 'expense_classification', 'sponsors',
                           'sponsorship_packages', 'sponsorships', 'sponsorship_payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (organisation_id = app.active_org()) with check (organisation_id = app.active_org())', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function app.enforce_tenant()', t || '_tenant', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_trigger()', t || '_audit', t);
  end loop;
end $$;

-- Reads. Funds and allocations are visible to anyone who sees totals; money-like rows to their maker or a reviewer.
create policy funds_read on public.funds for select to authenticated using (app.has_permission('totals.read'));
create policy fund_allocations_read on public.fund_allocations for select to authenticated using (app.has_permission('totals.read'));
create policy payment_funds_read on public.payment_funds for select to authenticated using (app.has_permission('money.read_all'));
create policy expense_classification_read on public.expense_classification for select to authenticated
  using (classified_by = (select auth.uid()) or app.has_permission('money.read_all'));
create policy sponsors_read on public.sponsors for select to authenticated using (app.has_permission('sponsorship.record') or app.has_permission('money.read_all'));
create policy sponsorship_packages_read on public.sponsorship_packages for select to authenticated using (app.has_permission('sponsorship.record') or app.has_permission('totals.read'));
create policy sponsorships_read on public.sponsorships for select to authenticated using (created_by = (select auth.uid()) or app.has_permission('money.read_all'));
create policy sponsorship_payments_read on public.sponsorship_payments for select to authenticated using (created_by = (select auth.uid()) or app.has_permission('money.read_all'));

-- Writable lists (not money): sponsors and packages. Everything else goes through the functions above.
grant insert, update on public.sponsors, public.sponsorship_packages to authenticated;
create policy sponsors_ins on public.sponsors for insert to authenticated with check (app.has_permission('sponsorship.record'));
create policy sponsors_upd on public.sponsors for update to authenticated using (app.has_permission('sponsorship.record')) with check (app.has_permission('sponsorship.record'));
create policy sponsorship_packages_ins on public.sponsorship_packages for insert to authenticated with check (app.has_permission('sponsorship.record'));
create policy sponsorship_packages_upd on public.sponsorship_packages for update to authenticated using (app.has_permission('sponsorship.record')) with check (app.has_permission('sponsorship.record'));

create trigger funds_same_org before insert or update on public.funds for each row execute function app.check_same_org('restricted_event_id:events');
create trigger fund_allocations_same_org before insert or update on public.fund_allocations for each row execute function app.check_same_org('fund_id:funds', 'event_id:events');
create trigger sponsorships_same_org before insert or update on public.sponsorships for each row execute function app.check_same_org('year_id:puja_years', 'sponsor_id:sponsors', 'package_id:sponsorship_packages', 'event_id:events');
create trigger sponsorship_payments_same_org before insert or update on public.sponsorship_payments for each row execute function app.check_same_org('sponsorship_id:sponsorships', 'year_id:puja_years', 'mode_id:payment_modes', 'account_id:accounts');
create trigger expense_classification_same_org before insert or update on public.expense_classification for each row execute function app.check_same_org('expense_id:expenses', 'event_id:events', 'fund_id:funds');

revoke all on public.v_sponsorship_status, public.v_fund_utilisation from public, anon, authenticated;
grant select on public.v_sponsorship_status, public.v_fund_utilisation to authenticated;
revoke all on function
  public.create_fund(text, text, uuid), public.allocate_fund(uuid, uuid, numeric, text),
  public.designate_payment_fund(text, uuid, uuid), public.classify_expense(uuid, boolean, text, uuid, uuid, boolean),
  public.create_sponsorship(uuid, uuid, numeric, uuid, uuid, text),
  public.record_sponsorship_payment(uuid, numeric, uuid, date, text, text),
  public.verify_sponsorship_payment(uuid), public.reject_sponsorship_payment(uuid, text), public.void_sponsorship_payment(uuid, text)
from public, anon;
grant execute on function
  public.create_fund(text, text, uuid), public.allocate_fund(uuid, uuid, numeric, text),
  public.designate_payment_fund(text, uuid, uuid), public.classify_expense(uuid, boolean, text, uuid, uuid, boolean),
  public.create_sponsorship(uuid, uuid, numeric, uuid, uuid, text),
  public.record_sponsorship_payment(uuid, numeric, uuid, date, text, text),
  public.verify_sponsorship_payment(uuid), public.reject_sponsorship_payment(uuid, text), public.void_sponsorship_payment(uuid, text)
to authenticated;
