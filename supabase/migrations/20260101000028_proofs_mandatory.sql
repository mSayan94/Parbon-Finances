-- Proof is mandatory for donations, sponsorship payments and expenses.
-- Per-kind switches live in settings ('proof.required.donation' / '.sponsorship' / '.expense'); with no row the answer is yes.
-- Enforced by triggers on the state change, so no function can be used to get around it.

-- ------------------------------------------------------------------ sponsorship payments can carry proof
alter table public.attachments add column sponsorship_payment_id uuid references public.sponsorship_payments (id);
alter table public.attachments drop constraint attachments_check;
alter table public.attachments add constraint attachments_one_parent
  check (num_nonnulls(donation_payment_id, expense_id, expense_payment_id, sponsorship_payment_id) = 1);
create index attachments_sp_idx on public.attachments (sponsorship_payment_id) where sponsorship_payment_id is not null;
drop trigger attachments_same_org on public.attachments;
create trigger attachments_same_org before insert or update on public.attachments for each row
  execute function app.check_same_org('donation_payment_id:donation_payments', 'expense_id:expenses', 'expense_payment_id:expense_payments',
                                      'sponsorship_payment_id:sponsorship_payments', 'kind_id:proof_kinds');

create or replace function app.has_active_proof(p_kind text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.attachments a
    where a.superseded_by is null and a.removed_at is null
      and case p_kind
            when 'donation_payment' then a.donation_payment_id = p_id
            when 'expense' then a.expense_id = p_id
            when 'expense_payment' then a.expense_payment_id = p_id
            when 'sponsorship_payment' then a.sponsorship_payment_id = p_id
          end);
$$;

create function app.proof_required(p_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.setting_bool('proof.required.' || p_kind, true);
$$;

-- ------------------------------------------------------------------ attach / remove, now covering sponsorship payments
drop function public.attach_proof(uuid, text, text, text, int, text, uuid, uuid, uuid, uuid);
create function public.attach_proof(
  p_kind_id uuid, p_storage_path text, p_file_name text, p_mime text, p_size_bytes int, p_sha256 text,
  p_donation_payment_id uuid default null, p_expense_id uuid default null, p_expense_payment_id uuid default null,
  p_supersedes uuid default null, p_sponsorship_payment_id uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_owner uuid; v_id uuid; v_max numeric := app.setting_num('proof.max_bytes'); v_mimes jsonb := app.setting('proof.allowed_mime'); old public.attachments;
begin
  perform app.require_permission('proof.upload');
  perform app.audit_ctx('attach_proof', null);
  if num_nonnulls(p_donation_payment_id, p_expense_id, p_expense_payment_id, p_sponsorship_payment_id) <> 1 then
    raise exception 'attach to exactly one record' using errcode = '22023';
  end if;
  if not exists (select 1 from public.proof_kinds where id = p_kind_id and is_active) then raise exception 'unknown or inactive proof kind'; end if;
  if v_max is not null and p_size_bytes > v_max then raise exception 'file is larger than % bytes', v_max using errcode = '22003'; end if;
  if v_mimes is not null and not (v_mimes ? p_mime) then raise exception 'file type % is not allowed', p_mime using errcode = '22023'; end if;

  if not exists (
       select 1 from public.donation_payments where id = p_donation_payment_id
       union all select 1 from public.expenses where id = p_expense_id
       union all select 1 from public.expense_payments where id = p_expense_payment_id
       union all select 1 from public.sponsorship_payments where id = p_sponsorship_payment_id) then
    raise exception 'record not found';
  end if;
  select case
           when p_donation_payment_id is not null then (select created_by from public.donation_payments where id = p_donation_payment_id)
           when p_expense_id is not null then (select requested_by from public.expenses where id = p_expense_id)
           when p_sponsorship_payment_id is not null then (select created_by from public.sponsorship_payments where id = p_sponsorship_payment_id)
           else (select paid_by from public.expense_payments where id = p_expense_payment_id)
         end into v_owner;
  if v_owner is distinct from v_uid and not app.has_permission('money.read_all') then
    raise exception 'permission denied: you can only add proof to your own records' using errcode = '42501';
  end if;

  if p_supersedes is not null then
    select * into old from public.attachments where id = p_supersedes for update;
    if not found or old.superseded_by is not null or old.removed_at is not null
       or (old.donation_payment_id, old.expense_id, old.expense_payment_id, old.sponsorship_payment_id)
          is distinct from (p_donation_payment_id, p_expense_id, p_expense_payment_id, p_sponsorship_payment_id) then
      raise exception 'the attachment to replace is not valid for this record' using errcode = '22023';
    end if;
  end if;

  insert into public.attachments (donation_payment_id, expense_id, expense_payment_id, sponsorship_payment_id, kind_id, storage_path, file_name, mime, size_bytes, sha256, uploaded_by)
  values (p_donation_payment_id, p_expense_id, p_expense_payment_id, p_sponsorship_payment_id, p_kind_id, p_storage_path, p_file_name, p_mime, p_size_bytes, lower(p_sha256), v_uid)
  returning id into v_id;
  if p_supersedes is not null then update public.attachments set superseded_by = v_id where id = p_supersedes; end if;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;
revoke all on function public.attach_proof(uuid, text, text, text, int, text, uuid, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.attach_proof(uuid, text, text, text, int, text, uuid, uuid, uuid, uuid, uuid) to authenticated;

create or replace function public.remove_proof(p_attachment_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); a public.attachments; v_locked boolean;
begin
  perform app.require_permission('proof.upload');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('remove_proof', p_reason);
  select * into a from public.attachments where id = p_attachment_id for update;
  if not found then raise exception 'attachment not found'; end if;
  if a.uploaded_by is distinct from v_uid then raise exception 'permission denied: only the uploader may remove it' using errcode = '42501'; end if;
  if a.removed_at is not null or a.superseded_by is not null then raise exception 'attachment is already removed or replaced'; end if;
  select case
           when a.donation_payment_id is not null then (select status <> 'pending_verification' from public.donation_payments where id = a.donation_payment_id)
           when a.sponsorship_payment_id is not null then (select status <> 'pending_verification' from public.sponsorship_payments where id = a.sponsorship_payment_id)
           when a.expense_id is not null then (select status in ('approved', 'paid') or exists (select 1 from public.expense_payments ep where ep.expense_id = a.expense_id and ep.status = 'posted') from public.expenses where id = a.expense_id)
           else (select true from public.expense_payments where id = a.expense_payment_id)
         end into v_locked;
  if v_locked then raise exception 'attachments of verified or paid records can only be replaced, never removed' using errcode = '42501'; end if;
  update public.attachments set removed_at = now(), removed_by = v_uid, remove_reason = p_reason where id = a.id;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ the rule, on the state change
-- Trigger names sort after the tenant guards (…_tenant), so a wrong-organisation call is refused as that, first.
create function app.require_proof_donation() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'verified' and old.status is distinct from 'verified' and app.proof_required('donation')
     and not app.has_active_proof('donation_payment', new.id) then
    raise exception 'proof is required: attach the receipt or screenshot before verifying this donation' using errcode = '22004';
  end if;
  return new;
end $$;
create trigger donation_payments_zz_proof before update on public.donation_payments for each row execute function app.require_proof_donation();

create function app.require_proof_sponsorship() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'verified' and old.status is distinct from 'verified' and app.proof_required('sponsorship')
     and not app.has_active_proof('sponsorship_payment', new.id) then
    raise exception 'proof is required: attach the receipt or screenshot before verifying this sponsorship payment' using errcode = '22004';
  end if;
  return new;
end $$;
create trigger sponsorship_payments_zz_proof before update on public.sponsorship_payments for each row execute function app.require_proof_sponsorship();

-- An expense needs its bill before anyone approves it, and again (on the expense or an earlier payment) before money goes out.
create function app.require_proof_expense_approval() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'approved' and old.status = 'submitted' and app.proof_required('expense')
     and not app.has_active_proof('expense', new.id) then
    raise exception 'proof is required: attach the bill or receipt before this expense is approved' using errcode = '22004';
  end if;
  return new;
end $$;
create trigger expenses_zz_proof before update on public.expenses for each row execute function app.require_proof_expense_approval();

create function app.require_proof_expense_payment() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if app.proof_required('expense') and not (
       app.has_active_proof('expense', new.expense_id)
       or exists (select 1 from public.expense_payments ep where ep.expense_id = new.expense_id and app.has_active_proof('expense_payment', ep.id))) then
    raise exception 'proof is required: attach the bill or receipt before paying this expense (a "no bill" reason is not enough)' using errcode = '22004';
  end if;
  return new;
end $$;
create trigger expense_payments_zz_proof before insert on public.expense_payments for each row execute function app.require_proof_expense_payment();

revoke all on function app.proof_required(text) from public, anon;
