-- Append-only, hash-chained audit log. One chain for table changes and app events.

create sequence public.audit_log_id_seq;
create table public.audit_log (
  id             bigint primary key default nextval('public.audit_log_id_seq'),
  occurred_at    timestamptz not null,
  actor_user_id  uuid,
  actor_roles    text[],
  action         text not null,
  table_name     text,
  record_id      text,
  old_data       jsonb,
  new_data       jsonb,
  changed_fields text[],
  reason         text,
  request_id     text,
  ip             text,
  user_agent     text,
  prev_hash      text not null,
  row_hash       text not null
);
create index audit_log_record_idx on public.audit_log (table_name, record_id);
create index audit_log_time_idx on public.audit_log (occurred_at);
create index audit_log_actor_idx on public.audit_log (actor_user_id);

-- sha256 over the previous hash plus the row, in a fixed text form.
create function app.audit_row_hash(
  p_prev text, p_id bigint, p_at timestamptz, p_actor uuid, p_roles text[], p_action text,
  p_table text, p_record text, p_old jsonb, p_new jsonb, p_changed text[], p_reason text
) returns text language sql stable set search_path = '' as $$
  select encode(extensions.digest(
    coalesce(p_prev, '') || '|' || p_id::text || '|' ||
    to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' ||
    coalesce(p_actor::text, '') || '|' || coalesce(array_to_string(p_roles, ','), '') || '|' ||
    p_action || '|' || coalesce(p_table, '') || '|' || coalesce(p_record, '') || '|' ||
    coalesce(p_old::text, '') || '|' || coalesce(p_new::text, '') || '|' ||
    coalesce(array_to_string(p_changed, ','), '') || '|' || coalesce(p_reason, ''),
    'sha256'), 'hex');
$$;

-- Workflow functions label their changes: app.audit_ctx('verify_donation', reason).
create function app.audit_ctx(p_action text, p_reason text) returns void
language plpgsql set search_path = '' as $$
begin
  perform set_config('app.audit_action', coalesce(p_action, ''), true);
  perform set_config('app.audit_reason', coalesce(p_reason, ''), true);
end $$;

create function app.write_audit(
  p_action text, p_table text, p_record text, p_old jsonb, p_new jsonb, p_changed text[], p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_id bigint; v_at timestamptz := clock_timestamp(); v_uid uuid := auth.uid();
  v_roles text[]; v_hdr jsonb; v_req text; v_ip text; v_ua text;
begin
  -- Serialise so the chain has one order: lock first, then take the id and the tail.
  perform pg_advisory_xact_lock(hashtextextended('audit_log.chain', 0));
  select row_hash into v_prev from public.audit_log order by id desc limit 1;
  v_prev := coalesce(v_prev, 'GENESIS');
  v_id := nextval('public.audit_log_id_seq');

  select array_agg(r.name order by r.name) into v_roles
  from public.user_roles ur join public.roles r on r.id = ur.role_id
  where ur.user_id = v_uid and ur.revoked_at is null;

  begin
    v_hdr := nullif(current_setting('request.headers', true), '')::jsonb;
    v_req := v_hdr ->> 'x-request-id';
    v_ip  := btrim(split_part(coalesce(v_hdr ->> 'x-forwarded-for', ''), ',', 1));
    v_ua  := v_hdr ->> 'user-agent';
  exception when others then null;
  end;

  insert into public.audit_log
    (id, occurred_at, actor_user_id, actor_roles, action, table_name, record_id, old_data, new_data,
     changed_fields, reason, request_id, ip, user_agent, prev_hash, row_hash)
  values
    (v_id, v_at, v_uid, v_roles, p_action, p_table, p_record, p_old, p_new, p_changed,
     nullif(p_reason, ''), v_req, nullif(v_ip, ''), v_ua, v_prev,
     app.audit_row_hash(v_prev, v_id, v_at, v_uid, v_roles, p_action, p_table, p_record, p_old, p_new, p_changed, nullif(p_reason, '')));
end $$;

create function app.audit_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_new jsonb; v_rec text; v_changed text[]; v_action text;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;
  v_rec := coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'key', v_old ->> 'key',
                    v_new ->> 'code', v_old ->> 'code', v_new ->> 'kind', v_old ->> 'kind',
                    coalesce(v_new ->> 'role_id', v_old ->> 'role_id') || ':' ||
                    coalesce(v_new ->> 'permission_code', v_old ->> 'permission_code'));
  if tg_op = 'UPDATE' then
    select array_agg(n.key order by n.key) into v_changed
    from jsonb_each(v_new) n where v_old -> n.key is distinct from n.value;
  end if;
  v_action := coalesce(nullif(current_setting('app.audit_action', true), ''), tg_op);
  perform app.write_audit(v_action, tg_table_name, v_rec, v_old, v_new, v_changed,
                          current_setting('app.audit_reason', true));
  return null;
end $$;

-- App events (sign-ins, exports, denied attempts reported by the client).
create function public.log_event(p_type text, p_detail jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_active_user() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if p_type is null or p_type !~ '^[a-z][a-z0-9_.]{0,63}$' then
    raise exception 'invalid event type';
  end if;
  if length(coalesce(p_detail, '{}'::jsonb)::text) > 4000 then
    raise exception 'event detail too large';
  end if;
  perform app.write_audit('event:' || p_type, 'app_event', null, null, p_detail, null, null);
end $$;

-- Recompute the whole chain. Returns one row: ok / how many rows / first bad id.
create function public.verify_audit_chain()
returns table (ok boolean, rows_checked bigint, first_bad_id bigint, detail text)
language plpgsql security definer set search_path = '' as $$
declare r public.audit_log; v_prev text := 'GENESIS'; v_n bigint := 0; v_expect text;
begin
  perform app.require_permission('audit.read');
  for r in select * from public.audit_log order by id loop
    v_n := v_n + 1;
    if r.prev_hash is distinct from v_prev then
      return query select false, v_n, r.id, 'previous hash does not match the row before it'; return;
    end if;
    v_expect := app.audit_row_hash(r.prev_hash, r.id, r.occurred_at, r.actor_user_id, r.actor_roles, r.action,
                                   r.table_name, r.record_id, r.old_data, r.new_data, r.changed_fields, r.reason);
    if r.row_hash is distinct from v_expect then
      return query select false, v_n, r.id, 'row content does not match its hash'; return;
    end if;
    v_prev := r.row_hash;
  end loop;
  return query select true, v_n, null::bigint, 'chain intact';
end $$;

-- Nobody changes or removes audit rows, not even the owner.
create function app.forbid_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% is append-only: % is not allowed', tg_table_name, tg_op using errcode = '42501';
end $$;

create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function app.forbid_change();
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function app.forbid_change();
create trigger ledger_no_update before update or delete on public.ledger_entries
  for each row execute function app.forbid_change();
create trigger ledger_no_truncate before truncate on public.ledger_entries
  for each statement execute function app.forbid_change();
