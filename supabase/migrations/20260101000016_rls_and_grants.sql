-- Row-level security on every table, default deny; and the grants that match.
-- Money tables have no write policy and no write grant: only the workflow functions write them.
-- If you add a table or function, add it here (the tests fail until you do).

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Start from nothing, then grant.
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on schema app from public, anon, authenticated;
grant usage on schema app to authenticated;
grant execute on function app.has_permission(text), app.is_active_user() to authenticated;
grant usage on schema public to anon, authenticated;

-- ------------------------------------------------------------ reads
grant select on
  public.permissions, public.roles, public.role_permissions, public.profiles, public.user_roles, public.settings,
  public.accounts, public.puja_years, public.donor_categories, public.payment_modes, public.payment_stages,
  public.funded_by_types, public.expense_categories, public.proof_kinds, public.document_kinds,
  public.donors, public.vendors, public.budget_lines, public.pledges, public.donation_payments,
  public.expenses, public.expense_approvals, public.expense_payments, public.attachments,
  public.ledger_entries, public.audit_log
to authenticated;
grant select on public.settings to anon;

create policy settings_public_read on public.settings for select to anon using (is_public);
create policy settings_read on public.settings for select to authenticated using (app.is_active_user());

-- Reference data: any signed-in active user reads; lookups.manage writes (never deletes).
do $$
declare t text;
begin
  foreach t in array array['accounts', 'donor_categories', 'payment_modes', 'payment_stages', 'funded_by_types',
                           'expense_categories', 'proof_kinds', 'document_kinds', 'puja_years', 'permissions']
  loop
    execute format('create policy %I on public.%I for select to authenticated using (app.is_active_user())', t || '_read', t);
  end loop;
  foreach t in array array['accounts', 'donor_categories', 'payment_modes', 'payment_stages', 'funded_by_types',
                           'expense_categories', 'proof_kinds', 'document_kinds']
  loop
    execute format('grant insert, update on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (app.has_permission(''lookups.manage''))', t || '_ins', t);
    execute format('create policy %I on public.%I for update to authenticated using (app.has_permission(''lookups.manage'')) with check (app.has_permission(''lookups.manage''))', t || '_upd', t);
  end loop;
end $$;

grant insert, update on public.settings to authenticated;
create policy settings_ins on public.settings for insert to authenticated with check (app.has_permission('settings.manage'));
create policy settings_upd on public.settings for update to authenticated using (app.has_permission('settings.manage')) with check (app.has_permission('settings.manage'));

-- Access tables.
create policy roles_read on public.roles for select to authenticated using (app.is_active_user());
create policy role_permissions_read on public.role_permissions for select to authenticated using (app.is_active_user());
grant insert, update on public.roles to authenticated;
grant insert, delete on public.role_permissions to authenticated;
create policy roles_ins on public.roles for insert to authenticated with check (app.has_permission('users.manage'));
create policy roles_upd on public.roles for update to authenticated using (app.has_permission('users.manage')) with check (app.has_permission('users.manage'));
create policy role_permissions_ins on public.role_permissions for insert to authenticated with check (app.has_permission('users.manage'));
create policy role_permissions_del on public.role_permissions for delete to authenticated using (app.has_permission('users.manage'));

create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or app.has_permission('users.manage') or app.has_permission('money.read_all'));
grant update (full_name, phone) on public.profiles to authenticated;
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy user_roles_read on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or app.has_permission('users.manage') or app.has_permission('audit.read'));

-- Parties.
create policy donors_read on public.donors for select to authenticated using (app.has_permission('donor.read'));
grant insert, update on public.donors to authenticated;
create policy donors_ins on public.donors for insert to authenticated with check (app.has_permission('donor.write'));
create policy donors_upd on public.donors for update to authenticated using (app.has_permission('donor.write')) with check (app.has_permission('donor.write'));
create policy vendors_read on public.vendors for select to authenticated
  using (app.has_permission('expense.submit') or app.has_permission('money.read_all'));
grant insert, update on public.vendors to authenticated;
create policy vendors_ins on public.vendors for insert to authenticated with check (app.has_permission('vendor.write'));
create policy vendors_upd on public.vendors for update to authenticated using (app.has_permission('vendor.write')) with check (app.has_permission('vendor.write'));

create policy budget_lines_read on public.budget_lines for select to authenticated using (app.has_permission('totals.read'));

-- Money: everyone with an account sees their own; money.read_all sees all. No write policies.
create policy pledges_read on public.pledges for select to authenticated
  using (created_by = (select auth.uid()) or app.has_permission('money.read_all'));
create policy donation_payments_read on public.donation_payments for select to authenticated
  using (created_by = (select auth.uid()) or app.has_permission('money.read_all'));
create policy expenses_read on public.expenses for select to authenticated
  using (requested_by = (select auth.uid()) or app.has_permission('money.read_all'));
create policy expense_approvals_read on public.expense_approvals for select to authenticated
  using (approver_id = (select auth.uid()) or app.has_permission('money.read_all')
         or exists (select 1 from public.expenses e where e.id = expense_id and e.requested_by = (select auth.uid())));
create policy expense_payments_read on public.expense_payments for select to authenticated
  using (paid_by = (select auth.uid()) or app.has_permission('money.read_all'));
create policy attachments_read on public.attachments for select to authenticated
  using (uploaded_by = (select auth.uid()) or app.has_permission('money.read_all'));
create policy ledger_entries_read on public.ledger_entries for select to authenticated using (app.has_permission('money.read_all'));
create policy audit_log_read on public.audit_log for select to authenticated using (app.has_permission('audit.read'));

-- document_sequences: no policy, no grant. Only app.next_doc_no touches it.

-- ------------------------------------------------------------ views
grant select on
  public.v_account_balances, public.v_account_balances_year, public.v_pledge_status, public.v_budget_vs_actual,
  public.v_fund_summary, public.v_today, public.v_integrity_checks, public.v_integrity_results, public.v_flags
to authenticated;

-- ------------------------------------------------------------ callable functions
grant execute on function
  public.set_pledge(uuid, uuid, numeric, uuid),
  public.record_donation(uuid, uuid, numeric, uuid, date, text, numeric, uuid, text),
  public.verify_donation(uuid), public.reject_donation(uuid, text), public.void_donation(uuid, text),
  public.submit_expense(uuid, uuid, uuid, text, numeric, text, date, text),
  public.approve_expense(uuid, text), public.reject_expense(uuid, text), public.cancel_expense(uuid, text),
  public.pay_expense(uuid, numeric, uuid, uuid, uuid, date, uuid, text, text),
  public.void_expense_payment(uuid, text),
  public.attach_proof(uuid, text, text, text, int, text, uuid, uuid, uuid, uuid),
  public.remove_proof(uuid, text),
  public.set_budget_line(uuid, uuid, numeric, numeric, text), public.approve_budget_line(uuid),
  public.open_new_year(text, date, date, uuid), public.set_opening_balance(uuid, uuid, numeric, date, text),
  public.close_year(uuid, text), public.reopen_year(uuid, text),
  public.grant_role(uuid, uuid), public.revoke_role(uuid, uuid, text), public.set_user_status(uuid, text, text),
  public.my_permissions(), public.get_today(date), public.dashboard_totals(uuid),
  public.log_event(text, jsonb), public.verify_audit_chain()
to authenticated;
