-- v2.0 Phase 2: direct-to-vendor sponsorship, event closing, notification preferences and daily reminders,
-- the Action Centre list, permission-aware search, volunteer activity, closed-event lock.

-- ------------------------------------------------------------------ 1. Notification preferences
-- A person may switch off notifications that are not critical. What is critical is a setting (notifications.critical).
create table public.notification_preferences (
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  user_id         uuid not null references public.profiles (id),
  kind            text not null check (btrim(kind) <> ''),
  enabled         boolean not null default true,
  updated_at      timestamptz not null default now(),
  primary key (organisation_id, user_id, kind)
);
create trigger notification_preferences_tenant before insert or update on public.notification_preferences
  for each row execute function app.enforce_tenant();

create function app.notification_is_critical(p_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.setting('notifications.critical') ? p_kind, false);
$$;

create function public.set_notification_preference(p_kind text, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if nullif(btrim(coalesce(p_kind, '')), '') is null then raise exception 'a notification type is required' using errcode = '22004'; end if;
  if not p_enabled and app.notification_is_critical(p_kind) then
    raise exception 'this notification is required and cannot be switched off' using errcode = '22023';
  end if;
  insert into public.notification_preferences (organisation_id, user_id, kind, enabled)
  values (app.active_org(), auth.uid(), p_kind, p_enabled)
  on conflict (organisation_id, user_id, kind) do update set enabled = excluded.enabled, updated_at = now();
end $$;

-- A switched-off, non-critical notification is simply not written.
create function app.notifications_respect_preferences() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not app.notification_is_critical(new.kind) and exists (
       select 1 from public.notification_preferences p
       where p.organisation_id = new.organisation_id and p.user_id = new.user_id and p.kind = new.kind and not p.enabled) then
    return null;
  end if;
  return new;
end $$;
create trigger notifications_preferences before insert on public.notifications
  for each row execute function app.notifications_respect_preferences();

-- ------------------------------------------------------------------ 2. What is waiting for whom (all v2.0 queues) + daily reminders
create or replace function app.pending_work(p_org uuid) returns table (user_id uuid, kind text, subject_id uuid)
language sql stable security definer set search_path = '' as $$
  with members as (
    select m.user_id from public.organisation_memberships m
    join public.profiles p on p.id = m.user_id and p.status = 'active'
    where m.organisation_id = p_org and m.status = 'active'
  ), open_steps as (
    select e.id as expense_id, e.requested_by, e.created_for, s.perm
    from public.expenses e
    left join public.expense_approval_plans pl on pl.expense_id = e.id and pl.is_current
    cross join lateral (
      select (st ->> 'permission') as perm
      from jsonb_array_elements(pl.steps) st
      where (select count(*) from public.expense_approvals a
              where a.expense_id = e.id and a.decision = 'approved' and a.step_no = (st ->> 'step')::int) < (st ->> 'count')::int
      union all
      select 'expense.approve' where pl.id is null
    ) s
    where e.organisation_id = p_org and e.status = 'submitted' and e.expense_kind <> 'reimbursement'
  )
  select distinct mb.user_id, 'expense'::text, o.expense_id
  from open_steps o
  join members mb on mb.user_id is distinct from o.requested_by and mb.user_id is distinct from o.created_for
  where app.user_has_permission(mb.user_id, p_org, o.perm)
    and not exists (select 1 from public.expense_approvals a where a.expense_id = o.expense_id and a.approver_id = mb.user_id)
  union all
  select mb.user_id, 'donation', d.id
  from public.donation_payments d join members mb on mb.user_id is distinct from d.created_by and mb.user_id is distinct from d.created_for
  where d.organisation_id = p_org and d.status = 'pending_verification' and app.user_has_permission(mb.user_id, p_org, 'donation.verify')
  union all
  select mb.user_id, 'reimbursement', c.id
  from public.expense_reimbursements c join members mb on mb.user_id is distinct from c.created_by and mb.user_id is distinct from c.created_for
  where c.organisation_id = p_org and c.status = 'pending_approval' and app.user_has_permission(mb.user_id, p_org, 'expense.approve')
  union all
  select mb.user_id, 'd2v', x.id
  from public.expenses x join members mb on mb.user_id is distinct from x.requested_by and mb.user_id is distinct from x.created_for
  where x.organisation_id = p_org and x.expense_kind = 'd2v' and x.status = 'pending_verification'
    and (app.user_has_permission(mb.user_id, p_org, 'expense.verify_d2v') or app.user_has_permission(mb.user_id, p_org, 'expense.approve'))
  union all
  select mb.user_id, 'disbursement', c.id
  from public.expense_reimbursements c cross join members mb
  where c.organisation_id = p_org and c.status = 'pending_disbursement'
    and (app.user_has_permission(mb.user_id, p_org, 'expense.disburse') or app.user_has_permission(mb.user_id, p_org, 'expense.pay'))
  union all
  select mb.user_id, 'handover', h.id
  from public.cash_handovers h join members mb on mb.user_id is distinct from h.collector_id and mb.user_id is distinct from h.created_by
  where h.organisation_id = p_org and h.status = 'pending' and app.user_has_permission(mb.user_id, p_org, 'donation.verify')
  union all
  select c.created_by, 'returned', c.id
  from public.expense_reimbursements c where c.organisation_id = p_org and c.status = 'returned'
  union all
  select x.requested_by, 'returned', x.id
  from public.expenses x where x.organisation_id = p_org and x.status = 'returned' and x.requested_by is not null
  union all
  select mb.user_id, 'access_request', r.id
  from public.access_requests r cross join members mb
  where r.organisation_id = p_org and r.status = 'pending' and app.user_has_permission(mb.user_id, p_org, 'users.manage');
$$;

create or replace function app.send_approval_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare o record; w record; v_sent int := 0; v_hours numeric; v_total int;
begin
  for o in select id from public.organisations where status = 'active' loop
    perform set_config('app.org_id', o.id::text, true);
    if not app.setting_bool('reminder.enabled', true) then continue; end if;
    v_hours := greatest(app.setting_num('reminder.interval_hours', 24), 0);
    for w in
      select pw.user_id, jsonb_object_agg(case pw.kind when 'expense' then 'expenses' when 'donation' then 'donations' else pw.kind end, pw.n) as counts, sum(pw.n)::int as total
      from (select user_id, kind, count(*)::int as n from app.pending_work(o.id) group by user_id, kind) pw
      group by pw.user_id
    loop
      -- 5 minutes of slack so an hourly scheduler lands on the interval
      if exists (select 1 from public.notifications n where n.user_id = w.user_id and n.organisation_id = o.id and n.kind = 'approval_reminder'
                   and n.created_at > now() - make_interval(secs => v_hours * 3600 - 300)) then continue; end if;
      v_total := w.total;
      update public.notifications set dismissed_at = now()
       where user_id = w.user_id and organisation_id = o.id and kind = 'approval_reminder' and read_at is null and dismissed_at is null;
      insert into public.notifications (organisation_id, user_id, kind, title, body, counts)
      values (o.id, w.user_id, 'approval_reminder', v_total || ' item(s) waiting for you', null, w.counts);
      v_sent := v_sent + 1;
    end loop;
  end loop;
  perform set_config('app.org_id', '', true);
  return v_sent;
end $$;

-- ------------------------------------------------------------------ 3. Action Centre: the signed-in person's own work, most important first
create function public.my_action_items(p_year_id uuid default null)
returns table (kind text, subject_id uuid, doc_no text, title text, amount numeric, since timestamptz, priority int, flag text)
language sql stable security definer set search_path = '' as $$
  with mine as (select pw.kind, pw.subject_id from app.pending_work(app.active_org()) pw where pw.user_id = (select auth.uid()))
  select m.kind, m.subject_id,
         coalesce(x.doc_no, d.doc_no, c.doc_no) as doc_no,
         coalesce(x.description, dn.full_name, c.description, ar.full_name, 'Cash handover') as title,
         coalesce(x.bill_amount, d.amount, c.amount, h.total_amount) as amount,
         coalesce(x.requested_at, d.created_at, c.created_at, ar.created_at, h.created_at) as since,
         case m.kind when 'd2v' then 1 when 'reimbursement' then 1 when 'expense' then 1 when 'returned' then 1
                     when 'donation' then 2 when 'handover' then 2 when 'disbursement' then 3 else 4 end as priority,
         case when x.is_over_budget or c.is_over_budget then 'over_budget'
              when x.is_unplanned or c.is_unplanned then 'unplanned' end as flag
  from mine m
  left join public.expenses x on m.kind in ('expense', 'd2v') and x.id = m.subject_id
  left join public.donation_payments d on m.kind = 'donation' and d.id = m.subject_id
  left join public.pledges pl on pl.id = d.pledge_id
  left join public.donors dn on dn.id = pl.donor_id
  left join lateral (
    select e2.doc_no, e2.description, rr.amount, rr.created_at, e2.is_over_budget, e2.is_unplanned
    from public.expense_reimbursements rr join public.expenses e2 on e2.id = rr.expense_id
    where m.kind in ('reimbursement', 'disbursement') and rr.id = m.subject_id
    union all
    select e3.doc_no, e3.description, e3.bill_amount, e3.requested_at, e3.is_over_budget, e3.is_unplanned
    from public.expenses e3 where m.kind = 'returned' and e3.id = m.subject_id
    union all
    select e4.doc_no, e4.description, r4.amount, r4.created_at, e4.is_over_budget, e4.is_unplanned
    from public.expense_reimbursements r4 join public.expenses e4 on e4.id = r4.expense_id where m.kind = 'returned' and r4.id = m.subject_id
  ) c on true
  left join public.access_requests ar on m.kind = 'access_request' and ar.id = m.subject_id
  left join public.cash_handovers h on m.kind = 'handover' and h.id = m.subject_id
  where p_year_id is null or coalesce(x.year_id, d.year_id, h.year_id) is null or coalesce(x.year_id, d.year_id, h.year_id) = p_year_id
  order by 7, 6;
$$;

-- ------------------------------------------------------------------ 4. Direct-to-vendor sponsorship (spec 14)
-- A sponsor pays the vendor directly. It counts towards the sponsor's commitment and as sponsorship income
-- for full-contribution reporting, but never as money received in Bank or Cash. The Treasurer decides whether the
-- matching expense is created together with it or linked later (only a Treasurer can link).
create table public.sponsor_vendor_payments (
  id                  uuid primary key default gen_random_uuid(),
  organisation_id     uuid not null default app.active_org() references public.organisations (id),
  doc_no              text not null,
  year_id             uuid not null references public.puja_years (id),
  sponsorship_id      uuid not null references public.sponsorships (id),
  sponsor_id          uuid not null references public.sponsors (id),
  vendor_id           uuid references public.vendors (id),
  vendor_name         text,
  amount              numeric(14,2) not null check (amount > 0),
  paid_on             date not null,
  txn_ref             text,
  notes               text,
  expense_id          uuid references public.expenses (id),
  expense_payment_id  uuid references public.expense_payments (id),
  linked_by           uuid references public.profiles (id),
  linked_at           timestamptz,
  status              text not null default 'confirmed' check (status in ('confirmed', 'void')),
  void_reason         text,
  created_by          uuid not null default auth.uid() references public.profiles (id),
  created_at          timestamptz not null default now(),
  check (vendor_id is not null or nullif(btrim(coalesce(vendor_name, '')), '') is not null)
);
create index sponsor_vendor_payments_idx on public.sponsor_vendor_payments (organisation_id, year_id, sponsorship_id);
create trigger sponsor_vendor_payments_tenant before insert or update on public.sponsor_vendor_payments
  for each row execute function app.enforce_tenant();
create trigger sponsor_vendor_payments_same_org before insert or update on public.sponsor_vendor_payments
  for each row execute function app.check_same_org('year_id:puja_years', 'sponsorship_id:sponsorships', 'sponsor_id:sponsors', 'vendor_id:vendors', 'expense_id:expenses', 'expense_payment_id:expense_payments');
create trigger sponsor_vendor_payments_audit after insert or update or delete on public.sponsor_vendor_payments
  for each row execute function app.audit_trigger();
create trigger sponsor_vendor_payments_no_delete before delete on public.sponsor_vendor_payments
  for each row execute function app.forbid_change();

create function app.guard_sponsor_vendor_payment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.doc_no, new.year_id, new.sponsorship_id, new.sponsor_id, new.vendor_id, new.vendor_name, new.amount, new.paid_on, new.created_by)
     is distinct from (old.doc_no, old.year_id, old.sponsorship_id, old.sponsor_id, old.vendor_id, old.vendor_name, old.amount, old.paid_on, old.created_by) then
    raise exception 'a confirmed direct sponsorship cannot be edited; void it and enter a new one' using errcode = '42501';
  end if;
  if old.status = 'void' and new is distinct from old then
    raise exception 'a voided direct sponsorship cannot be changed' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger sponsor_vendor_payments_guard before update on public.sponsor_vendor_payments
  for each row execute function app.guard_sponsor_vendor_payment();

-- Evidence for a direct sponsorship (a vendor bill or the sponsor's payment proof; neither is mandatory).
alter table public.attachments add column if not exists sponsor_vendor_payment_id uuid references public.sponsor_vendor_payments (id);
alter table public.attachments drop constraint if exists attachments_one_parent;
alter table public.attachments add constraint attachments_one_parent
  check (num_nonnulls(donation_payment_id, expense_id, expense_payment_id, sponsorship_payment_id, reimbursement_id, sponsor_vendor_payment_id) = 1);
create index if not exists attachments_svp_idx on public.attachments (sponsor_vendor_payment_id) where sponsor_vendor_payment_id is not null;
drop trigger if exists attachments_same_org on public.attachments;
create trigger attachments_same_org before insert or update on public.attachments for each row execute function
  app.check_same_org('donation_payment_id:donation_payments', 'expense_id:expenses', 'expense_payment_id:expense_payments',
                     'sponsorship_payment_id:sponsorship_payments', 'reimbursement_id:expense_reimbursements',
                     'sponsor_vendor_payment_id:sponsor_vendor_payments', 'kind_id:proof_kinds');

-- attach_proof gains one more target.
drop function public.attach_proof(uuid, text, text, text, int, text, uuid, uuid, uuid, uuid, uuid, uuid);
create function public.attach_proof(
  p_kind_id uuid, p_storage_path text, p_file_name text, p_mime text, p_size_bytes int, p_sha256 text,
  p_donation_payment_id uuid default null, p_expense_id uuid default null, p_expense_payment_id uuid default null,
  p_supersedes uuid default null, p_sponsorship_payment_id uuid default null, p_reimbursement_id uuid default null,
  p_sponsor_vendor_payment_id uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_owner uuid; v_id uuid; v_max numeric := app.setting_num('proof.max_bytes'); v_mimes jsonb := app.setting('proof.allowed_mime'); old public.attachments;
begin
  perform app.require_permission('proof.upload');
  perform app.audit_ctx('attach_proof', null);
  if num_nonnulls(p_donation_payment_id, p_expense_id, p_expense_payment_id, p_sponsorship_payment_id, p_reimbursement_id, p_sponsor_vendor_payment_id) <> 1 then
    raise exception 'attach to exactly one record' using errcode = '22023';
  end if;
  if not exists (select 1 from public.proof_kinds where id = p_kind_id and is_active) then raise exception 'unknown or inactive proof kind'; end if;
  if v_max is not null and p_size_bytes > v_max then raise exception 'file is larger than % bytes', v_max using errcode = '22003'; end if;
  if v_mimes is not null and not (v_mimes ? p_mime) then raise exception 'file type % is not allowed', p_mime using errcode = '22023'; end if;

  if not exists (
       select 1 from public.donation_payments where id = p_donation_payment_id
       union all select 1 from public.expenses where id = p_expense_id
       union all select 1 from public.expense_payments where id = p_expense_payment_id
       union all select 1 from public.sponsorship_payments where id = p_sponsorship_payment_id
       union all select 1 from public.expense_reimbursements where id = p_reimbursement_id
       union all select 1 from public.sponsor_vendor_payments where id = p_sponsor_vendor_payment_id) then
    raise exception 'record not found';
  end if;
  select case
           when p_donation_payment_id is not null then (select created_by from public.donation_payments where id = p_donation_payment_id)
           when p_expense_id is not null then (select requested_by from public.expenses where id = p_expense_id)
           when p_sponsorship_payment_id is not null then (select created_by from public.sponsorship_payments where id = p_sponsorship_payment_id)
           when p_reimbursement_id is not null then (select created_by from public.expense_reimbursements where id = p_reimbursement_id)
           when p_sponsor_vendor_payment_id is not null then (select created_by from public.sponsor_vendor_payments where id = p_sponsor_vendor_payment_id)
           else (select paid_by from public.expense_payments where id = p_expense_payment_id)
         end into v_owner;
  if v_owner is distinct from v_uid and not app.has_permission('money.read_all') then
    raise exception 'permission denied: you can only add proof to your own records' using errcode = '42501';
  end if;

  if p_supersedes is not null then
    select * into old from public.attachments where id = p_supersedes for update;
    if not found or old.superseded_by is not null or old.removed_at is not null
       or (old.donation_payment_id, old.expense_id, old.expense_payment_id, old.sponsorship_payment_id, old.reimbursement_id, old.sponsor_vendor_payment_id)
          is distinct from (p_donation_payment_id, p_expense_id, p_expense_payment_id, p_sponsorship_payment_id, p_reimbursement_id, p_sponsor_vendor_payment_id) then
      raise exception 'the attachment to replace is not valid for this record' using errcode = '22023';
    end if;
  end if;

  insert into public.attachments (donation_payment_id, expense_id, expense_payment_id, sponsorship_payment_id, reimbursement_id, sponsor_vendor_payment_id,
                                  kind_id, storage_path, file_name, mime, size_bytes, sha256, uploaded_by)
  values (p_donation_payment_id, p_expense_id, p_expense_payment_id, p_sponsorship_payment_id, p_reimbursement_id, p_sponsor_vendor_payment_id,
          p_kind_id, p_storage_path, p_file_name, p_mime, p_size_bytes, lower(p_sha256), v_uid)
  returning id into v_id;
  if p_supersedes is not null then update public.attachments set superseded_by = v_id where id = p_supersedes; end if;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

insert into public.document_kinds (kind, prefix, padding, reset_per_year) values ('sponsor_vendor', 'SVP', 4, true) on conflict (kind) do nothing;

create function public.record_vendor_sponsorship(
  p_sponsorship_id uuid, p_amount numeric, p_paid_on date, p_vendor_id uuid default null, p_vendor_name text default null,
  p_txn_ref text default null, p_notes text default null, p_expense_id uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.sponsorships; v_id uuid; v_doc text;
begin
  perform app.require_permission('sponsorship.record');
  perform app.audit_ctx('record_vendor_sponsorship', null);
  select * into s from public.sponsorships where id = p_sponsorship_id and status = 'active';
  if not found then raise exception 'sponsorship not found or cancelled' using errcode = 'P0002'; end if;
  if p_expense_id is not null and not app.has_permission('expense.pay') then
    raise exception 'permission denied: only the Treasurer can link an expense' using errcode = '42501';
  end if;
  v_doc := app.next_doc_no('sponsor_vendor', s.year_id);
  insert into public.sponsor_vendor_payments (doc_no, year_id, sponsorship_id, sponsor_id, vendor_id, vendor_name, amount, paid_on, txn_ref, notes,
                                              expense_id, linked_by, linked_at)
  values (v_doc, s.year_id, s.id, s.sponsor_id, p_vendor_id, p_vendor_name, p_amount, p_paid_on, p_txn_ref, p_notes,
          p_expense_id, case when p_expense_id is not null then auth.uid() end, case when p_expense_id is not null then now() end)
  returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.link_vendor_sponsorship_expense(p_id uuid, p_expense_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_permission('expense.pay');
  perform app.audit_ctx('link_vendor_sponsorship_expense', null);
  update public.sponsor_vendor_payments set expense_id = p_expense_id, linked_by = auth.uid(), linked_at = now()
   where id = p_id and status = 'confirmed' and expense_id is null;
  if not found then raise exception 'direct sponsorship not found, void, or already linked' using errcode = 'P0002'; end if;
  perform app.audit_ctx(null, null);
end $$;

create function public.void_vendor_sponsorship(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_permission('sponsorship.void');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('void_vendor_sponsorship', p_reason);
  update public.sponsor_vendor_payments set status = 'void', void_reason = p_reason where id = p_id and status = 'confirmed';
  if not found then raise exception 'direct sponsorship not found or already void' using errcode = 'P0002'; end if;
  perform app.audit_ctx(null, null);
end $$;

-- Sponsorship status counts confirmed direct-to-vendor payments as received (but not as bank or cash money).
drop view public.v_sponsorship_status;
create view public.v_sponsorship_status with (security_invoker = true) as
with direct as (
  select ep.organisation_id, ep.sponsor_id, ep.year_id, sum(ep.amount) as total
  from public.expense_payments ep where ep.status = 'posted' and ep.sponsor_id is not null
  group by 1, 2, 3
), svp as (
  select v.sponsorship_id, sum(v.amount) as total from public.sponsor_vendor_payments v where v.status = 'confirmed' group by 1
), ranked as (
  select s.*, coalesce(sum(s.committed_amount) over (partition by s.sponsor_id, s.year_id order by s.created_at, s.id
                                                       rows between unbounded preceding and 1 preceding), 0) as before_me,
         row_number() over (partition by s.sponsor_id, s.year_id order by s.created_at desc, s.id desc) as from_last
  from public.sponsorships s where s.status = 'active'
), applied as (
  select r.id as sponsorship_id,
         (case when d.total is null then 0
               when r.from_last = 1 then greatest(d.total - r.before_me, 0)
               else least(r.committed_amount, greatest(d.total - r.before_me, 0)) end) + coalesce(sv.total, 0) as via_direct
  from ranked r left join direct d on d.sponsor_id = r.sponsor_id and d.year_id = r.year_id
  left join svp sv on sv.sponsorship_id = r.id
), cash as (
  select s.id as sponsorship_id,
         coalesce(sum(p.amount) filter (where p.status = 'verified'), 0) as paid_to_us
  from public.sponsorships s left join public.sponsorship_payments p on p.sponsorship_id = s.id group by s.id
)
select s.id as sponsorship_id, s.organisation_id, s.year_id, s.sponsor_id, s.event_id, s.committed_amount,
       (c.paid_to_us + coalesce(a.via_direct, 0))::numeric(14,2) as received,
       c.paid_to_us::numeric(14,2) as paid_to_us,
       coalesce(a.via_direct, 0)::numeric(14,2) as paid_to_vendors,
       greatest(s.committed_amount - c.paid_to_us - coalesce(a.via_direct, 0), 0)::numeric(14,2) as outstanding,
       case when s.status = 'cancelled' then 'cancelled'
            when c.paid_to_us + coalesce(a.via_direct, 0) = 0 then 'pending'
            when c.paid_to_us + coalesce(a.via_direct, 0) < s.committed_amount then 'partial'
            when c.paid_to_us + coalesce(a.via_direct, 0) = s.committed_amount then 'received'
            else 'overpaid' end as status
from public.sponsorships s
join cash c on c.sponsorship_id = s.id
left join applied a on a.sponsorship_id = s.id;

-- ------------------------------------------------------------------ 5. Event closing: summary, then finalise
create function public.event_closing_summary(p_event_id uuid) returns table (item text, n bigint, amount numeric)
language sql stable security definer set search_path = '' as $$
  select 'pending_donations', count(*), coalesce(sum(d.amount), 0) from public.donation_payments d
   where d.event_id = p_event_id and d.status = 'pending_verification' and d.organisation_id = app.active_org()
  union all
  select 'pending_expenses', count(*), coalesce(sum(x.bill_amount), 0) from public.expenses x
   where x.event_id = p_event_id and x.status in ('submitted', 'pending_verification', 'returned') and x.organisation_id = app.active_org()
  union all
  select 'pending_reimbursements', count(*), coalesce(sum(c.amount), 0) from public.expense_reimbursements c
   join public.expenses x on x.id = c.expense_id
   where x.event_id = p_event_id and c.status in ('pending_approval', 'returned', 'pending_disbursement') and c.organisation_id = app.active_org()
  union all
  select 'payables', count(*), coalesce(sum(p.due), 0) from public.v_payables p
   join public.expenses x on x.id = p.expense_id where x.event_id = p_event_id
  union all
  select 'sponsor_outstanding', count(*), coalesce(sum(v.outstanding), 0) from public.v_sponsorship_status v
   where v.event_id = p_event_id and v.outstanding > 0
  union all
  select 'cash_handovers_pending', count(*), coalesce(sum(h.total_amount), 0) from public.cash_handovers h
   where h.status = 'pending' and h.organisation_id = app.active_org()
     and exists (select 1 from public.cash_handover_items i join public.donation_payments d on d.id = i.donation_payment_id where i.handover_id = h.id and d.event_id = p_event_id);
$$;

create function public.finalise_event(p_event_id uuid, p_reason text default null) returns void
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
  update public.events set status = 'completed', updated_at = now(), updated_by = auth.uid() where id = p_event_id;
  perform app.audit_ctx(null, null);
end $$;

-- A closed event takes no new records.
create function app.guard_closed_event() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.event_id is not null and (tg_op = 'INSERT' or new.event_id is distinct from old.event_id)
     and exists (select 1 from public.events e where e.id = new.event_id and e.status = 'completed') then
    raise exception 'this event is closed and read-only' using errcode = '42501';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['donation_payments', 'expenses', 'sponsorships', 'pledges', 'event_activity_budgets'] loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function app.guard_closed_event()', t || '_closed_event', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 6. Search, limited to what the caller may read
create function public.global_search(p_query text, p_year_id uuid default null, p_limit int default 20)
returns table (kind text, id uuid, label text, detail text, amount numeric)
language sql stable security invoker set search_path = '' as $$
  with q as (select '%' || replace(replace(btrim(p_query), '%', ''), '_', '') || '%' as pat where length(btrim(coalesce(p_query, ''))) >= 2)
  (select 'donor'::text, d.id, d.full_name, d.phone, null::numeric from public.donors d, q
    where d.full_name ilike q.pat or d.phone ilike q.pat or d.email ilike q.pat limit p_limit)
  union all
  (select 'expense', x.id, x.doc_no, x.description, x.bill_amount from public.expenses x, q
    where (p_year_id is null or x.year_id = p_year_id) and (x.doc_no ilike q.pat or x.description ilike q.pat or x.invoice_no ilike q.pat) limit p_limit)
  union all
  (select 'donation', p.id, p.doc_no, p.txn_ref, p.amount from public.donation_payments p, q
    where (p_year_id is null or p.year_id = p_year_id) and (p.doc_no ilike q.pat or p.txn_ref ilike q.pat) limit p_limit)
  union all
  (select 'vendor', v.id, v.name, null, null from public.vendors v, q where v.name ilike q.pat limit p_limit)
  union all
  (select 'sponsor', s.id, s.name, null, null from public.sponsors s, q where s.name ilike q.pat limit p_limit);
$$;

-- ------------------------------------------------------------------ 7. Volunteer activity (what a person recorded)
create function public.volunteer_activity(p_year_id uuid, p_user_id uuid default null)
returns table (user_id uuid, donations bigint, donations_amount numeric, validated bigint, pending bigint, expenses bigint, expenses_amount numeric)
language sql stable security definer set search_path = '' as $$
  with caller as (select (select auth.uid()) as uid, app.has_permission('report.read') as all_ok),
  d as (
    select coalesce(p.created_for, p.created_by) as uid, count(*) as n, sum(p.amount) as amt,
           count(*) filter (where p.status = 'verified') as ok, count(*) filter (where p.status = 'pending_verification') as pend
    from public.donation_payments p where p.organisation_id = app.active_org() and p.year_id = p_year_id group by 1
  ), e as (
    select x.requested_by as uid, count(*) as n, sum(x.bill_amount) as amt
    from public.expenses x where x.organisation_id = app.active_org() and x.year_id = p_year_id and x.status <> 'void' group by 1
  )
  select u.uid, coalesce(d.n, 0), coalesce(d.amt, 0), coalesce(d.ok, 0), coalesce(d.pend, 0), coalesce(e.n, 0), coalesce(e.amt, 0)
  from (select uid from d union select uid from e) u
  left join d on d.uid = u.uid left join e on e.uid = u.uid
  cross join caller c
  where u.uid is not null and (p_user_id is null or u.uid = p_user_id) and (c.all_ok or u.uid = c.uid);
$$;

-- ------------------------------------------------------------------ security
alter table public.notification_preferences enable row level security;
alter table public.sponsor_vendor_payments enable row level security;
revoke all on public.notification_preferences, public.sponsor_vendor_payments from public, anon, authenticated;
grant select on public.notification_preferences, public.sponsor_vendor_payments to authenticated;
create policy tenant_isolation on public.notification_preferences as restrictive for all to authenticated
  using (organisation_id = app.active_org()) with check (organisation_id = app.active_org());
create policy tenant_isolation on public.sponsor_vendor_payments as restrictive for all to authenticated
  using (organisation_id = app.active_org()) with check (organisation_id = app.active_org());
create policy notification_preferences_own on public.notification_preferences for select to authenticated
  using (user_id = (select auth.uid()));
create policy sponsor_vendor_payments_read on public.sponsor_vendor_payments for select to authenticated
  using (app.is_active_user() and (app.has_permission('money.read_all') or created_by = (select auth.uid())));

revoke all on public.v_sponsorship_status from public, anon, authenticated;
grant select on public.v_sponsorship_status to authenticated;

revoke all on function public.set_notification_preference(text, boolean), public.my_action_items(uuid),
  public.attach_proof(uuid, text, text, text, int, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid),
  public.record_vendor_sponsorship(uuid, numeric, date, uuid, text, text, text, uuid),
  public.link_vendor_sponsorship_expense(uuid, uuid), public.void_vendor_sponsorship(uuid, text),
  public.event_closing_summary(uuid), public.finalise_event(uuid, text),
  public.global_search(text, uuid, int), public.volunteer_activity(uuid, uuid) from public, anon;
grant execute on function public.set_notification_preference(text, boolean), public.my_action_items(uuid),
  public.attach_proof(uuid, text, text, text, int, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid),
  public.record_vendor_sponsorship(uuid, numeric, date, uuid, text, text, text, uuid),
  public.link_vendor_sponsorship_expense(uuid, uuid), public.void_vendor_sponsorship(uuid, text),
  public.event_closing_summary(uuid), public.finalise_event(uuid, text),
  public.global_search(text, uuid, int), public.volunteer_activity(uuid, uuid) to authenticated;
