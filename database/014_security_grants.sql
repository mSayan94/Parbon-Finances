-- =============================================================================
-- Parbon v1 / 014_security_grants.sql
-- Application roles cannot read or write tables. They may only
--   * SELECT from the v_* projections, and
--   * EXECUTE the controlled command functions.
-- Everything else (helpers, audit writers, x_* views, notification credentials)
-- stays unreachable. RLS is enabled with no policies as a second lock.
-- Supabase: the API role `authenticated` is made a member of parbon_app.
-- =============================================================================
begin;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'parbon_app') then
    create role parbon_app nologin;
  end if;
end $$;

-- Second lock: RLS on every table, default deny (owner-run SECURITY DEFINER commands bypass it).
do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'parbon' and c.relkind = 'r' loop
    execute format('alter table parbon.%I enable row level security', t.relname);
  end loop;
end $$;

-- Start from nothing.
revoke all on schema parbon from public;
revoke all on all tables    in schema parbon from public;
revoke all on all sequences in schema parbon from public;
revoke all on all functions in schema parbon from public;
alter default privileges in schema parbon revoke all on tables    from public;
alter default privileges in schema parbon revoke all on functions from public;

grant usage on schema parbon to parbon_app;

-- Read projections.
do $$
declare v record;
begin
  for v in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'parbon' and c.relkind = 'v' and c.relname like 'v\_%' loop
    execute format('grant select on parbon.%I to parbon_app', v.relname);
  end loop;
end $$;

-- Functions the views call as the invoker.
grant execute on function
  parbon.signed_amount(bigint, parbon.entry_kind),
  parbon.category_event(uuid),
  parbon.can_see_event(uuid),
  parbon.current_user_role(),
  parbon.current_user_id(),
  parbon.is_treasurer(),
  parbon.approval_threshold_paise(),
  parbon.can_access_file(uuid)
to parbon_app;

-- Service-only: raw storage-key lookup. The application role can NOT execute it.
revoke all on function parbon.get_file_access(uuid, text) from parbon_app;
grant usage on schema parbon to parbon_service;
grant execute on function parbon.get_file_access(uuid, text) to parbon_service;

-- Controlled commands (the ONLY write path).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'parbon' and p.proname in (
             'create_contact','update_contact','update_setting','create_user','update_user_access',
             'transfer_main_treasurer','register_device',
             'create_event','copy_event','add_parent_category','add_child_category','set_category_allocation',
             'activate_event','close_event','enter_starting_balances',
             'create_donation_promise','create_sponsorship_promise','cancel_promise',
             'record_donation','record_sponsorship_payment','verify_receipt','reject_pending_record',
             'submit_claim','record_own_reimbursement','resubmit_claim','return_claim','reject_claim','settle_claim',
             'record_expense','verify_volunteer_expense','post_transfer','correct_posted_record','correct_donation_promise') loop
    execute format('grant execute on function %s to parbon_app', f.sig);
  end loop;
end $$;

-- Supabase: expose through the standard API role when it exists.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant parbon_app to authenticated;
    grant usage on schema parbon to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant parbon_service to service_role;
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on schema parbon from anon;
  end if;
end $$;

commit;
