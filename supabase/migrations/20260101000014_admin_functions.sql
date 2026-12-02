-- Budget, year lifecycle, users and roles.

-- ------------------------------------------------------------ budget
create function public.set_budget_line(p_year_id uuid, p_category_id uuid, p_amount numeric, p_quotation numeric default null, p_notes text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); cur public.budget_lines; v_id uuid; v_auto boolean := not app.setting_bool('budget.requires_approval', false);
begin
  perform app.require_permission('budget.manage');
  perform app.audit_ctx('set_budget_line', p_notes);
  if p_amount is null or p_amount < 0 then raise exception 'budget amount cannot be negative' using errcode = '22003'; end if;
  if not exists (select 1 from public.expense_categories where id = p_category_id and is_active) then
    raise exception 'unknown or inactive expense category';
  end if;
  select * into cur from public.budget_lines where year_id = p_year_id and category_id = p_category_id and is_current for update;
  if found then update public.budget_lines set is_current = false where id = cur.id; end if;
  insert into public.budget_lines (year_id, category_id, budget_amount, market_quotation, notes, version, created_by, approved_by, approved_at)
  values (p_year_id, p_category_id, p_amount, p_quotation, p_notes, coalesce(cur.version, 0) + 1, v_uid,
          case when v_auto then v_uid end, case when v_auto then now() end)
  returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.approve_budget_line(p_line_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); b public.budget_lines;
begin
  perform app.require_permission('budget.approve');
  perform app.audit_ctx('approve_budget_line', null);
  select * into b from public.budget_lines where id = p_line_id and is_current for update;
  if not found then raise exception 'budget line not found or not current'; end if;
  if b.created_by = v_uid then raise exception 'maker-checker: you cannot approve a budget line you set' using errcode = '42501'; end if;
  update public.budget_lines set approved_by = v_uid, approved_at = now() where id = b.id;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------ years
create function public.open_new_year(p_label text, p_start date, p_end date, p_copy_from uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid; a public.accounts; v_bal numeric;
begin
  perform app.require_permission('year.manage');
  perform app.audit_ctx('open_new_year', null);
  if nullif(btrim(coalesce(p_label, '')), '') is null then raise exception 'a label is required' using errcode = '22004'; end if;
  insert into public.puja_years (label, start_date, end_date) values (btrim(p_label), p_start, p_end) returning id into v_id;
  if p_copy_from is not null then
    if not exists (select 1 from public.puja_years where id = p_copy_from) then raise exception 'unknown year to copy from'; end if;
    insert into public.budget_lines (year_id, category_id, budget_amount, notes, version, created_by, approved_by, approved_at)
    select v_id, bl.category_id, bl.budget_amount, bl.notes, 1, v_uid,
           case when not app.setting_bool('budget.requires_approval', false) then v_uid end,
           case when not app.setting_bool('budget.requires_approval', false) then now() end
    from public.budget_lines bl where bl.year_id = p_copy_from and bl.is_current;
    -- Carry each real account's closing balance forward as the new year's opening entry.
    for a in select * from public.accounts where is_active and type <> 'pass_through' loop
      select coalesce(sum(case direction when 'in' then amount else -amount end), 0) into v_bal
      from public.ledger_entries where year_id = p_copy_from and account_id = a.id;
      if v_bal > 0 then
        perform app.post_ledger(v_id, a.id, p_start, 'in', v_bal, 'opening', null, 'carried forward');
      elsif v_bal < 0 then
        perform app.post_ledger(v_id, a.id, p_start, 'out', -v_bal, 'opening', null, 'carried forward (overdrawn)');
      end if;
    end loop;
  end if;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.set_opening_balance(p_year_id uuid, p_account_id uuid, p_amount numeric, p_date date default null, p_memo text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare y public.puja_years; a public.accounts; v_id uuid;
begin
  perform app.require_permission('year.manage');
  perform app.audit_ctx('set_opening_balance', p_memo);
  if p_amount is null or p_amount <= 0 then raise exception 'opening balance must be greater than zero' using errcode = '22003'; end if;
  select * into y from public.puja_years where id = p_year_id;
  if not found then raise exception 'unknown year'; end if;
  select * into a from public.accounts where id = p_account_id and is_active and type <> 'pass_through';
  if not found then raise exception 'unknown account, or it cannot hold an opening balance'; end if;
  v_id := app.post_ledger(y.id, a.id, coalesce(p_date, y.start_date), 'in', p_amount, 'opening', null, coalesce(p_memo, 'opening balance'));
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.close_year(p_year_id uuid, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_pend_d int; v_pend_e int;
begin
  perform app.require_permission('year.close');
  perform app.audit_ctx('close_year', p_note);
  if not exists (select 1 from public.puja_years where id = p_year_id and status = 'open') then raise exception 'year not found or already closed'; end if;
  select count(*) into v_pend_d from public.donation_payments where year_id = p_year_id and status = 'pending_verification';
  select count(*) into v_pend_e from public.expenses where year_id = p_year_id and status = 'submitted';
  if v_pend_d + v_pend_e > 0 then
    raise exception 'cannot close: % donation(s) await verification and % expense(s) await approval', v_pend_d, v_pend_e using errcode = '55000';
  end if;
  update public.puja_years set status = 'closed', closed_at = now(), closed_by = v_uid, close_note = p_note where id = p_year_id;
  perform app.audit_ctx(null, null);
end $$;

create function public.reopen_year(p_year_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_permission('year.reopen');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('reopen_year', p_reason);
  if not exists (select 1 from public.puja_years where id = p_year_id and status = 'closed') then raise exception 'year not found or not closed'; end if;
  update public.puja_years set status = 'open', closed_at = null, closed_by = null, close_note = null where id = p_year_id;
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------ users and roles
create function public.grant_role(p_user_id uuid, p_role_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.require_permission('users.manage');
  perform app.audit_ctx('grant_role', null);
  if not exists (select 1 from public.profiles where id = p_user_id and status = 'active') then raise exception 'unknown or disabled user'; end if;
  if not exists (select 1 from public.roles where id = p_role_id and is_active) then raise exception 'unknown or inactive role'; end if;
  insert into public.user_roles (user_id, role_id, granted_by) values (p_user_id, p_role_id, auth.uid()) returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.revoke_role(p_user_id uuid, p_role_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.user_roles; v_admin boolean;
begin
  perform app.require_permission('users.manage');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('revoke_role', p_reason);
  select * into g from public.user_roles where user_id = p_user_id and role_id = p_role_id and revoked_at is null for update;
  if not found then raise exception 'that user does not hold that role'; end if;
  select is_system_admin into v_admin from public.roles where id = p_role_id;
  if v_admin and p_user_id = auth.uid() then
    raise exception 'you cannot remove your own admin role' using errcode = '23514';
  end if;
  update public.user_roles set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = p_reason where id = g.id;   -- last-admin trigger guards the rest
  perform app.audit_ctx(null, null);
end $$;

create function public.set_user_status(p_user_id uuid, p_status text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_permission('users.manage');
  if p_status not in ('active', 'disabled') then raise exception 'status must be active or disabled'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  if p_user_id = auth.uid() and p_status = 'disabled' then raise exception 'you cannot disable yourself' using errcode = '23514'; end if;
  perform app.audit_ctx('set_user_status', p_reason);
  update public.profiles set status = p_status, updated_at = now() where id = p_user_id;
  if not found then raise exception 'unknown user'; end if;
  perform app.audit_ctx(null, null);
end $$;

-- UI hint only: what the signed-in user may do. The database re-checks every call.
create function public.my_permissions() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct rp.permission_code order by rp.permission_code), '{}')
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id and r.is_active
  join public.role_permissions rp on rp.role_id = ur.role_id
  join public.profiles p on p.id = ur.user_id and p.status = 'active'
  where ur.user_id = (select auth.uid()) and ur.revoked_at is null;
$$;
