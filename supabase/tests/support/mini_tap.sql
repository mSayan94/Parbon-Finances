-- A tiny assertion helper (pgTAP-style output). Lives in schema "t"; test-only.
create schema t;
grant usage on schema t to anon, authenticated;

create function t.ok(p_cond boolean, p_desc text) returns text language plpgsql as $$
begin
  perform set_config('t.n', (coalesce(nullif(current_setting('t.n', true), ''), '0')::int + 1)::text, false);
  if coalesce(p_cond, false) then return 'ok ' || current_setting('t.n') || ' - ' || p_desc; end if;
  return 'not ok ' || current_setting('t.n') || ' - ' || p_desc;
end $$;

create function t.is(p_got anyelement, p_want anyelement, p_desc text) returns text language plpgsql as $$
declare r text;
begin
  r := t.ok(p_got is not distinct from p_want, p_desc);
  if r like 'not ok%' then r := r || E'\n#   got:  ' || coalesce(p_got::text, 'NULL') || E'\n#   want: ' || coalesce(p_want::text, 'NULL'); end if;
  return r;
end $$;

-- Runs the statement; passes if it raises an error whose message contains p_like (and, if given, the sqlstate).
create function t.throws(p_sql text, p_like text, p_desc text) returns text language plpgsql as $$
declare v_msg text; v_state text;
begin
  begin
    execute p_sql;
    return t.ok(false, p_desc) || E'\n#   expected an error containing: ' || p_like || E'\n#   but it succeeded';
  exception when others then
    get stacked diagnostics v_msg = message_text, v_state = returned_sqlstate;
    if v_msg ilike '%' || p_like || '%' then return t.ok(true, p_desc); end if;
    return t.ok(false, p_desc) || E'\n#   expected an error containing: ' || p_like || E'\n#   got: ' || v_state || ' ' || v_msg;
  end;
end $$;

create function t.lives(p_sql text, p_desc text) returns text language plpgsql as $$
declare v_msg text;
begin
  begin
    execute p_sql; return t.ok(true, p_desc);
  exception when others then
    get stacked diagnostics v_msg = message_text;
    return t.ok(false, p_desc) || E'\n#   raised: ' || v_msg;
  end;
end $$;

-- Act as a signed-in user (RLS applies); t.as_owner() goes back to the superuser.
create function t.as_user(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function t.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role anon';
end $$;
create function t.as_owner() returns void language plpgsql as $$
begin
  execute 'reset role';
end $$;
grant execute on all functions in schema t to anon, authenticated;

-- Test helper: validate every pending donation (as the Treasurer would, in bulk). Used by older tests that only care
-- about what happens to money once it counts. Run as owner.
create function t.settle() returns int language plpgsql security definer as $$
declare r record; n int := 0;
begin
  for r in select id, organisation_id from public.donation_payments where status = 'pending_verification' order by doc_no loop
    perform set_config('app.org_id', r.organisation_id::text, true);
    perform app.validate_donation(r.id, false);
    n := n + 1;
  end loop;
  perform set_config('app.org_id', '', true);
  return n;
end $$;
