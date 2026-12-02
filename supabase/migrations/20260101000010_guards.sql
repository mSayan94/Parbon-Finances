-- Guards: no deletes, immutability of posted records, closed-year lock, last admin.

create function app.forbid_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'rows in % are never deleted: deactivate or void them instead', tg_table_name using errcode = '42501';
end $$;

create function app.forbid_truncate() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'truncating % is not allowed', tg_table_name using errcode = '42501';
end $$;

-- No hard deletes anywhere in the business or reference tables.
do $$
declare t text;
begin
  foreach t in array array[
    'roles', 'profiles', 'user_roles', 'settings',
    'accounts', 'puja_years', 'donor_categories', 'payment_modes', 'payment_stages', 'funded_by_types',
    'expense_categories', 'proof_kinds', 'document_kinds',
    'donors', 'vendors', 'budget_lines', 'pledges', 'donation_payments',
    'expenses', 'expense_approvals', 'expense_payments', 'attachments', 'document_sequences']
  loop
    execute format('create trigger %I before delete on public.%I for each row execute function app.forbid_delete()', t || '_no_delete', t);
    execute format('create trigger %I before truncate on public.%I for each statement execute function app.forbid_truncate()', t || '_no_truncate', t);
  end loop;
end $$;

-- ------------------------------------------------------------ closed-year lock
create function app.assert_year_open() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_year uuid; v_status text;
begin
  v_year := case when tg_op = 'DELETE' then old.year_id else new.year_id end;
  select status into v_status from public.puja_years where id = v_year;
  if v_status is distinct from 'open' then
    raise exception 'puja year is closed: % on % is not allowed', tg_op, tg_table_name using errcode = '55000';
  end if;
  if tg_op = 'UPDATE' and old.year_id is distinct from new.year_id then
    select status into v_status from public.puja_years where id = old.year_id;
    if v_status is distinct from 'open' then
      raise exception 'puja year is closed' using errcode = '55000';
    end if;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['pledges', 'donation_payments', 'expenses', 'expense_payments', 'ledger_entries', 'budget_lines']
  loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function app.assert_year_open()', t || '_year_open', t);
  end loop;
end $$;

-- ------------------------------------------------------------ immutability
-- Donation payment: pending -> verified | rejected; verified -> void. Core fields never change.
create function app.guard_donation_payment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.doc_no, new.year_id, new.pledge_id, new.amount, new.mode_id, new.received_on, new.txn_ref, new.notes, new.created_by, new.created_at, new.source)
     is distinct from
     (old.doc_no, old.year_id, old.pledge_id, old.amount, old.mode_id, old.received_on, old.txn_ref, old.notes, old.created_by, old.created_at, old.source)
  then
    raise exception 'a recorded donation payment cannot be edited: void it and enter a new one' using errcode = '42501';
  end if;
  if old.status = new.status then
    if new is distinct from old then
      raise exception 'a posted donation payment cannot be changed' using errcode = '42501';
    end if;
  elsif not ((old.status = 'pending_verification' and new.status in ('verified', 'rejected'))
          or (old.status = 'verified' and new.status = 'void')) then
    raise exception 'invalid donation status change % -> %', old.status, new.status using errcode = '42501';
  end if;
  return new;
end $$;
create trigger donation_payments_guard before update on public.donation_payments
  for each row execute function app.guard_donation_payment();

create function app.guard_expense() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.doc_no, new.year_id, new.category_id, new.vendor_id, new.description, new.bill_amount, new.invoice_no,
      new.bill_date, new.approvals_required, new.auto_approved, new.unbudgeted, new.requested_by, new.requested_at, new.source)
     is distinct from
     (old.doc_no, old.year_id, old.category_id, old.vendor_id, old.description, old.bill_amount, old.invoice_no,
      old.bill_date, old.approvals_required, old.auto_approved, old.unbudgeted, old.requested_by, old.requested_at, old.source)
  then
    raise exception 'a submitted expense cannot be edited: cancel it and submit a new one' using errcode = '42501';
  end if;
  if old.status <> new.status and not (
       (old.status = 'submitted' and new.status in ('approved', 'rejected', 'cancelled'))
    or (old.status = 'approved'  and new.status in ('paid', 'cancelled'))
    or (old.status = 'paid'      and new.status = 'approved')) then
    raise exception 'invalid expense status change % -> %', old.status, new.status using errcode = '42501';
  end if;
  return new;
end $$;
create trigger expenses_guard before update on public.expenses
  for each row execute function app.guard_expense();

create function app.guard_expense_payment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.expense_id, new.year_id, new.stage_id, new.amount, new.mode_id, new.funded_by_id, new.donor_id,
      new.account_id, new.paid_on, new.txn_ref, new.no_bill_reason, new.paid_by, new.created_at, new.source)
     is distinct from
     (old.expense_id, old.year_id, old.stage_id, old.amount, old.mode_id, old.funded_by_id, old.donor_id,
      old.account_id, old.paid_on, old.txn_ref, old.no_bill_reason, old.paid_by, old.created_at, old.source)
  then
    raise exception 'a posted expense payment cannot be edited: void it and enter a new one' using errcode = '42501';
  end if;
  if not (old.status = 'posted' and new.status = 'void') and new is distinct from old then
    raise exception 'a voided expense payment cannot be changed' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger expense_payments_guard before update on public.expense_payments
  for each row execute function app.guard_expense_payment();

-- Attachments: only supersede / soft-remove; the file itself never changes.
create function app.guard_attachment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.donation_payment_id, new.expense_id, new.expense_payment_id, new.kind_id, new.storage_path, new.file_name,
      new.mime, new.size_bytes, new.sha256, new.uploaded_by, new.uploaded_at)
     is distinct from
     (old.donation_payment_id, old.expense_id, old.expense_payment_id, old.kind_id, old.storage_path, old.file_name,
      old.mime, old.size_bytes, old.sha256, old.uploaded_by, old.uploaded_at)
  then
    raise exception 'an attachment cannot be edited' using errcode = '42501';
  end if;
  if (old.superseded_by is not null and new.superseded_by is distinct from old.superseded_by)
     or (old.removed_at is not null and new.removed_at is distinct from old.removed_at) then
    raise exception 'an attachment that was superseded or removed cannot be changed again' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger attachments_guard before update on public.attachments
  for each row execute function app.guard_attachment();

-- ------------------------------------------------------------ at least one admin, always
create function app.admin_count(p_excluding_grant uuid default null, p_excluding_user uuid default null) returns int
language sql stable security definer set search_path = '' as $$
  select count(distinct ur.user_id)::int
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id and r.is_system_admin and r.is_active
  join public.profiles p on p.id = ur.user_id and p.status = 'active'
  where ur.revoked_at is null
    and (p_excluding_grant is null or ur.id <> p_excluding_grant)
    and (p_excluding_user is null or ur.user_id <> p_excluding_user);
$$;

create function app.guard_admin_grant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_admin boolean;
begin
  select is_system_admin into v_admin from public.roles where id = old.role_id;
  if v_admin and old.revoked_at is null and new.revoked_at is not null
     and app.admin_count(old.id, null) < 1 then
    raise exception 'cannot revoke the last admin' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger user_roles_last_admin before update on public.user_roles
  for each row execute function app.guard_admin_grant();

create function app.guard_admin_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'active' and new.status <> 'active'
     and exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id and r.is_system_admin
                 where ur.user_id = old.id and ur.revoked_at is null)
     and app.admin_count(null, old.id) < 1 then
    raise exception 'cannot disable the last admin' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger profiles_last_admin before update on public.profiles
  for each row execute function app.guard_admin_profile();

-- An admin role can never lose the permission to manage users.
create function app.guard_admin_permissions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.permission_code = 'users.manage'
     and exists (select 1 from public.roles r where r.id = old.role_id and r.is_system_admin) then
    raise exception 'the admin role must keep users.manage' using errcode = '23514';
  end if;
  return old;
end $$;
create trigger role_permissions_keep_admin before delete on public.role_permissions
  for each row execute function app.guard_admin_permissions();

-- ------------------------------------------------------------ audit triggers
do $$
declare t text;
begin
  foreach t in array array[
    'roles', 'role_permissions', 'profiles', 'user_roles', 'settings',
    'accounts', 'puja_years', 'donor_categories', 'payment_modes', 'payment_stages', 'funded_by_types',
    'expense_categories', 'proof_kinds', 'document_kinds',
    'donors', 'vendors', 'budget_lines', 'pledges', 'donation_payments',
    'expenses', 'expense_approvals', 'expense_payments', 'attachments', 'ledger_entries']
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_trigger()', t || '_audit', t);
  end loop;
end $$;
