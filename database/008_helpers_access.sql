-- =============================================================================
-- Parbon v1 / 008_helpers_access.sql
-- Caller identity, role checks, idempotent-command plumbing, file attachment,
-- duplicate detection. All SECURITY DEFINER with a fixed search_path.
--
-- Identity: the caller is resolved from, in order,
--   1. the authenticated JWT claim 'sub' (Supabase / PostgREST: request.jwt.claims)
--   2. the session setting parbon.auth_subject - a developer/service override that is
--      honoured ONLY when the connecting session user is a member of role parbon_service
--      (superusers are implicitly members). Normal API sessions never qualify.
-- =============================================================================
begin;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'parbon_service') then
    create role parbon_service nologin;
  end if;
end $$;

create function parbon.current_auth_subject() returns text
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v text; v_claims text;
begin
  v_claims := nullif(current_setting('request.jwt.claims', true), '');
  if v_claims is not null then
    v := nullif(v_claims::jsonb ->> 'sub', '');
    if v is not null then return v; end if;
  end if;
  v := nullif(current_setting('request.jwt.claim.sub', true), '');
  if v is not null then return v; end if;
  v := nullif(current_setting('parbon.auth_subject', true), '');
  if v is not null and pg_has_role(session_user, 'parbon_service', 'member') then
    return v;                                   -- trusted test / service context only
  end if;
  return null;
end $$;

create function parbon.current_user_id() returns uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select u.id from parbon.app_users u
  where u.auth_subject = parbon.current_auth_subject() and u.is_active
$$;

create function parbon.current_user_role() returns parbon.user_role
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select u.role from parbon.app_users u
  where u.auth_subject = parbon.current_auth_subject() and u.is_active
$$;

create function parbon.is_treasurer() returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce(parbon.current_user_role() = 'treasurer_admin', false)
$$;

-- Event visibility by role: drafts are Treasurer-only; everyone signed in sees active and closed.
create function parbon.can_see_event(p_event_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select case
    when parbon.current_user_role() is null then false
    when parbon.current_user_role() = 'treasurer_admin' then true
    else exists (select 1 from parbon.events e where e.id = p_event_id and e.status <> 'draft')
  end
$$;

-- Require an active caller with one of the roles; returns the caller's id.
create function parbon.require_user(p_roles parbon.user_role[]) returns uuid
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v_id uuid; v_role parbon.user_role;
begin
  select u.id, u.role into v_id, v_role from parbon.app_users u
  where u.auth_subject = parbon.current_auth_subject() and u.is_active;
  if v_id is null then
    raise exception 'Not signed in as an active Parbon user' using errcode = 'insufficient_privilege';
  end if;
  if not (v_role = any (p_roles)) then
    raise exception 'Role % is not allowed to do this', v_role using errcode = 'insufficient_privilege';
  end if;
  return v_id;
end $$;

-- Fixed workflow rule (NOT a setting): claims below Rs 2,000 qualify automatically;
-- Rs 2,000 or more need explicit Treasurer approval at settlement.
create function parbon.approval_threshold_paise() returns bigint
language sql immutable parallel safe as $$ select 200000::bigint $$;

-- Operation context / audit -------------------------------------------------------------------
-- One operation_id per command invocation; detail rows and business rows share it.
create function parbon.current_operation_id() returns uuid
language plpgsql volatile as $$
declare v text := nullif(current_setting('parbon.operation_id', true), '');
begin
  if v is null then
    v := gen_random_uuid()::text;
    perform set_config('parbon.operation_id', v, true);
  end if;
  return v::uuid;
end $$;

-- Start a command. Returns NULL for a fresh request, or the stored result for a matching retry.
-- Reusing a request key with different inputs is rejected.
create function parbon.begin_command(p_action text, p_request_key text, p_params jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_prior record; v_fp text := md5(p_action || '|' || coalesce(p_params::text, ''));
begin
  perform set_config('parbon.operation_id', gen_random_uuid()::text, true);
  if p_request_key is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('parbon.request:' || p_request_key, 0));
  select action, after_data into v_prior from parbon.change_history where request_key = p_request_key;
  if found then
    if v_prior.action <> p_action or v_prior.after_data ->> 'fingerprint' <> v_fp then
      raise exception 'Request key % was already used with different inputs', p_request_key
        using errcode = 'unique_violation';
    end if;
    return (v_prior.after_data -> 'result') || jsonb_build_object('replayed', true);
  end if;
  return null;
end $$;

create function parbon.finish_command(p_action text, p_request_key text, p_params jsonb,
  p_entity_kind text, p_entity_id uuid, p_reason text, p_result jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid := parbon.current_user_id();
begin
  insert into parbon.change_history(operation_id, request_key, action, entity_kind, entity_id,
                                   actor_kind, actor_user_id, reason, after_data)
  values (parbon.current_operation_id(), p_request_key, p_action, p_entity_kind, p_entity_id,
          case when v_actor is null then 'system'::parbon.actor_kind else 'user'::parbon.actor_kind end,
          v_actor, p_reason,
          jsonb_build_object('fingerprint', md5(p_action || '|' || coalesce(p_params::text, '')),
                             'result', p_result));
  return p_result;
end $$;

-- Detail row for the current operation (decisions, status changes, correction links).
create function parbon.log_detail(p_action text, p_entity_kind text, p_entity_id uuid, p_reason text,
  p_before jsonb default null, p_after jsonb default null) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_actor uuid := parbon.current_user_id();
begin
  insert into parbon.change_history(operation_id, action, entity_kind, entity_id, actor_kind, actor_user_id,
                                   reason, before_data, after_data)
  values (parbon.current_operation_id(), p_action, p_entity_kind, p_entity_id,
          case when v_actor is null then 'system'::parbon.actor_kind else 'user'::parbon.actor_kind end,
          v_actor, p_reason, p_before, p_after);
end $$;

-- Supporting files -------------------------------------------------------------------------------
-- p_files: [{"storage_key","original_filename","mime_type","size_bytes","file_kind"}, ...]
create function parbon.attach_files(p_files jsonb, p_claim uuid default null, p_expense uuid default null,
  p_donation uuid default null, p_sponsorship uuid default null, p_transfer uuid default null) returns integer
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare f jsonb; n integer := 0; v_actor uuid := parbon.current_user_id();
begin
  if p_files is null or jsonb_typeof(p_files) <> 'array' then return 0; end if;
  for f in select * from jsonb_array_elements(p_files) loop
    insert into parbon.supporting_files(created_by_user_id, storage_key, original_filename, mime_type,
      size_bytes, file_kind, reimbursement_request_id, paid_expense_id, donation_payment_id,
      sponsorship_payment_id, money_transfer_id)
    values (v_actor, f ->> 'storage_key', f ->> 'original_filename', f ->> 'mime_type',
      (f ->> 'size_bytes')::bigint, (f ->> 'file_kind')::parbon.file_kind,
      p_claim, p_expense, p_donation, p_sponsorship, p_transfer);
    n := n + 1;
  end loop;
  return n;
end $$;

create function parbon.has_file(p_claim uuid default null, p_expense uuid default null,
  p_donation uuid default null, p_sponsorship uuid default null) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select exists (select 1 from parbon.supporting_files f where f.is_current and (
       (p_claim is not null and f.reimbursement_request_id = p_claim)
    or (p_expense is not null and f.paid_expense_id = p_expense)
    or (p_donation is not null and f.donation_payment_id = p_donation)
    or (p_sponsorship is not null and f.sponsorship_payment_id = p_sponsorship)))
$$;

-- PAYMENT PROOF = evidence of the actual payment (file kind payment_proof or sponsor_proof).
-- A bill ('bill'), a reference or any other attachment is NOT payment proof.
create function parbon.files_have_payment_proof(p_files jsonb) returns boolean
language sql immutable parallel safe as $$
  select coalesce(p_files is not null and jsonb_typeof(p_files) = 'array' and exists (
    select 1 from jsonb_array_elements(p_files) f where f ->> 'file_kind' in ('payment_proof','sponsor_proof')), false)
$$;

create function parbon.has_payment_proof(p_expense uuid default null, p_donation uuid default null,
  p_sponsorship uuid default null) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select exists (select 1 from parbon.supporting_files f
    where f.is_current and f.file_kind in ('payment_proof','sponsor_proof') and (
         (p_expense is not null and f.paid_expense_id = p_expense)
      or (p_donation is not null and f.donation_payment_id = p_donation)
      or (p_sponsorship is not null and f.sponsorship_payment_id = p_sponsorship)))
$$;

-- Evidence access: decided from the LINKED record before any file is served.
-- Treasurer/Admin: all. Volunteer: files they uploaded, or attached to records they own/hold
-- (including payment proof on the settlement - and corrections of it - of their own claim).
-- Member/Auditor: none (evidence stays private).
-- file_access_for is internal (not granted); it takes the user explicitly so a trusted service can ask on a user's behalf.
create function parbon.file_access_for(p_file_id uuid, p_user_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select exists (
    select 1 from parbon.supporting_files f
    join parbon.app_users u on u.id = p_user_id and u.is_active
    where f.id = p_file_id and (
      u.role = 'treasurer_admin'
      or (u.role = 'volunteer' and (
            f.created_by_user_id = u.id
         or exists (select 1 from parbon.reimbursement_requests r where r.id = f.reimbursement_request_id
                    and r.submitted_by_user_id = u.id)
         or exists (select 1 from parbon.paid_expenses x where x.id = f.paid_expense_id
                    and (u.id in (x.created_by_user_id, x.cash_holder_user_id)
                         or exists (select 1 from parbon.reimbursement_requests r2
                                    where r2.id = x.reimbursement_request_id and r2.submitted_by_user_id = u.id)))
         or exists (select 1 from parbon.donation_payments d where d.id = f.donation_payment_id
                    and u.id in (d.created_by_user_id, d.cash_collector_user_id))
         or exists (select 1 from parbon.sponsorship_payments s where s.id = f.sponsorship_payment_id
                    and u.id in (s.created_by_user_id, s.cash_collector_user_id))
         or exists (select 1 from parbon.money_transfers t where t.id = f.money_transfer_id
                    and u.id in (t.from_cash_holder_user_id, t.to_cash_holder_user_id))))))
$$;

-- For the signed-in caller (used by v_supporting_files; boolean only, never a storage key).
create function parbon.can_access_file(p_file_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select parbon.file_access_for(p_file_id, parbon.current_user_id())
$$;

-- SERVICE-ONLY (granted to parbon_service, never to the application role).
-- The trusted file-serving service passes the attachment id and the already-verified user's
-- auth subject; the private storage key is returned only if that user may open the linked record.
-- The app itself never sees a storage key: the service answers with the file or a short-lived signed URL.
create function parbon.get_file_access(p_file_id uuid, p_auth_subject text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v_user uuid; f parbon.supporting_files;
begin
  select id into v_user from parbon.app_users where auth_subject = p_auth_subject and is_active;
  if v_user is null or not parbon.file_access_for(p_file_id, v_user) then
    raise exception 'You are not allowed to open this attachment' using errcode = 'insufficient_privilege';
  end if;
  select * into f from parbon.supporting_files where id = p_file_id;
  return jsonb_build_object('file_id', f.id, 'storage_key', f.storage_key,
                            'original_filename', f.original_filename, 'mime_type', f.mime_type);
end $$;

-- Duplicate review (warning only): same normalised reference anywhere,
-- or an expense with the same vendor, amount and date.
create function parbon.find_duplicates(p_reference text, p_amount bigint, p_date date, p_vendor uuid)
returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce(jsonb_agg(d), '[]'::jsonb) from (
    select 'paid_expenses' as record_table, id, 'same payment reference' as reason
      from parbon.paid_expenses where parbon.norm_ref(p_reference) is not null
        and payment_reference_norm = parbon.norm_ref(p_reference) and status <> 'rejected' and entry_kind <> 'reversal'
    union all
    select 'donation_payments', id, 'same payment reference'
      from parbon.donation_payments where parbon.norm_ref(p_reference) is not null
        and payment_reference_norm = parbon.norm_ref(p_reference) and status <> 'rejected' and entry_kind <> 'reversal'
    union all
    select 'sponsorship_payments', id, 'same payment reference'
      from parbon.sponsorship_payments where parbon.norm_ref(p_reference) is not null
        and payment_reference_norm = parbon.norm_ref(p_reference) and status <> 'rejected' and entry_kind <> 'reversal'
    union all
    select 'money_transfers', id, 'same payment reference'
      from parbon.money_transfers where parbon.norm_ref(p_reference) is not null
        and payment_reference_norm = parbon.norm_ref(p_reference) and entry_kind <> 'reversal'
    union all
    select 'paid_expenses', id, 'same vendor, amount and date'
      from parbon.paid_expenses
      where p_vendor is not null and vendor_contact_id = p_vendor and amount_paise = p_amount
        and paid_on = p_date and status <> 'rejected' and entry_kind <> 'reversal'
        and not exists (select 1 from parbon.paid_expenses r where r.reverses_id = paid_expenses.id)
  ) d
$$;

commit;
