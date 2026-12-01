-- Admin-managed users. An admin lists an email and a role; when that person signs up AND
-- confirms the email, the profile is activated and the role granted. Nobody else gets in:
-- an unlisted sign-up gets a disabled profile and no role.

create table public.user_invites (
  id               uuid primary key default gen_random_uuid(),
  email            text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  full_name        text not null default '',
  role_id          uuid not null references public.roles(id),
  status           text not null default 'pending' check (status in ('pending', 'accepted', 'cancelled')),
  invited_by       uuid references public.profiles(id),
  created_at       timestamptz not null default now(),
  accepted_at      timestamptz,
  accepted_user_id uuid references public.profiles(id),
  cancelled_reason text
);
create unique index user_invites_pending_uq on public.user_invites (email) where status = 'pending';

create trigger user_invites_audit after insert or update or delete on public.user_invites
  for each row execute function app.audit_trigger();
create trigger user_invites_no_delete before delete on public.user_invites
  for each row execute function app.forbid_delete();
create trigger user_invites_no_truncate before truncate on public.user_invites
  for each statement execute function app.forbid_truncate();

alter table public.user_invites enable row level security;
revoke all on public.user_invites from public, anon, authenticated;
grant select on public.user_invites to authenticated;
create policy user_invites_read on public.user_invites for select to authenticated
  using (app.has_permission('users.manage'));

-- ---------------------------------------------------------------- claiming an invite
-- Called when an auth user is created or its email gets confirmed. Only a CONFIRMED email may
-- claim an invite, so nobody can take a role by signing up with someone else's address.
create function app.claim_invite(p_user_id uuid, p_email text, p_confirmed boolean, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_inv public.user_invites;
begin
  insert into public.profiles (id, full_name, email, status)
  values (p_user_id, coalesce(p_name, ''), p_email, 'disabled')
  on conflict (id) do nothing;

  if not p_confirmed then return; end if;
  select * into v_inv from public.user_invites
   where email = lower(btrim(p_email)) and status = 'pending' for update;
  if not found then return; end if;

  update public.profiles
     set status = 'active', updated_at = now(),
         full_name = coalesce(nullif(v_inv.full_name, ''), full_name)
   where id = p_user_id;
  insert into public.user_roles (user_id, role_id, granted_by)
  values (p_user_id, v_inv.role_id, v_inv.invited_by);
  update public.user_invites
     set status = 'accepted', accepted_at = now(), accepted_user_id = p_user_id
   where id = v_inv.id;
end $$;

create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.claim_invite(new.id, new.email, new.email_confirmed_at is not null,
                           new.raw_user_meta_data ->> 'full_name');
  return new;
end $$;

create function app.handle_user_confirmed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.claim_invite(new.id, new.email, true, new.raw_user_meta_data ->> 'full_name');
  return new;
end $$;
create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function app.handle_user_confirmed();

-- ---------------------------------------------------------------- admin functions
create function public.invite_user(p_email text, p_full_name text, p_role_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); v_id uuid; v_uid uuid;
begin
  perform app.require_permission('users.manage');
  perform app.audit_ctx('invite_user', null);
  if position('@' in v_email) < 2 then raise exception 'a valid email is required' using errcode = '22023'; end if;
  if not exists (select 1 from public.roles where id = p_role_id and is_active) then raise exception 'unknown or inactive role'; end if;

  select id into v_uid from public.profiles where lower(email) = v_email;
  if v_uid is not null then
    -- Already known (for example, removed earlier): re-activate and grant the role now.
    if exists (select 1 from public.profiles where id = v_uid and status = 'active') then
      raise exception 'this user already exists and is active; use grant_role' using errcode = '23505';
    end if;
    update public.profiles set status = 'active', updated_at = now() where id = v_uid;
    insert into public.user_roles (user_id, role_id, granted_by) values (v_uid, p_role_id, auth.uid());
    v_id := v_uid;
  else
    insert into public.user_invites (email, full_name, role_id, invited_by)
    values (v_email, coalesce(btrim(p_full_name), ''), p_role_id, auth.uid()) returning id into v_id;
  end if;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.cancel_invite(p_invite_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_permission('users.manage');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('cancel_invite', p_reason);
  update public.user_invites set status = 'cancelled', cancelled_reason = p_reason
   where id = p_invite_id and status = 'pending';
  if not found then raise exception 'no such pending invite'; end if;
  perform app.audit_ctx(null, null);
end $$;

-- "Remove" never deletes: the person's history stays. All roles are revoked and the profile disabled,
-- so access ends at once (permissions are read from tables on every call).
create function public.remove_user(p_user_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_permission('users.manage');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  if p_user_id = auth.uid() then raise exception 'you cannot remove yourself' using errcode = '23514'; end if;
  perform app.audit_ctx('remove_user', p_reason);
  if not exists (select 1 from public.profiles where id = p_user_id) then raise exception 'unknown user'; end if;
  update public.user_roles set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = p_reason
   where user_id = p_user_id and revoked_at is null;
  update public.profiles set status = 'disabled', updated_at = now() where id = p_user_id;
  perform app.audit_ctx(null, null);
end $$;

revoke all on function public.invite_user(text, text, uuid), public.cancel_invite(uuid, text), public.remove_user(uuid, text),
  app.claim_invite(uuid, text, boolean, text), app.handle_user_confirmed(), app.sync_user_email() from public, anon, authenticated;
grant execute on function public.invite_user(text, text, uuid), public.cancel_invite(uuid, text), public.remove_user(uuid, text) to authenticated;
