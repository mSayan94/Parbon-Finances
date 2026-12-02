-- Push notifications to phones only. A phone registers a Web Push subscription (the installed app on Android or iOS);
-- desktop browsers are refused. Reminders from the notifications table are delivered by a small sender (an Edge Function
-- running with the service role), which reads the outbox, sends, and reports back. There is no email.

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) default auth.uid(),
  platform    text not null check (platform in ('android', 'ios')),
  endpoint    text not null unique,
  p256dh      text not null,
  auth_secret text not null,
  device_label text,
  created_at  timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at  timestamptz
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id) where revoked_at is null;

alter table public.notifications add column push_sent_at timestamptz;

create function public.register_push_subscription(p_platform text, p_endpoint text, p_p256dh text, p_auth text, p_device_label text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if p_platform is null or p_platform not in ('android', 'ios') then
    raise exception 'push notifications are only sent to phones' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_endpoint, '')), '') is null or nullif(btrim(coalesce(p_p256dh, '')), '') is null or nullif(btrim(coalesce(p_auth, '')), '') is null then
    raise exception 'incomplete push subscription' using errcode = '22004';
  end if;
  insert into public.push_subscriptions (user_id, platform, endpoint, p256dh, auth_secret, device_label)
  values (auth.uid(), p_platform, p_endpoint, p_p256dh, p_auth, p_device_label)
  on conflict (endpoint) do update
    set user_id = auth.uid(), platform = excluded.platform, p256dh = excluded.p256dh, auth_secret = excluded.auth_secret,
        device_label = excluded.device_label, last_seen_at = now(), revoked_at = null
  returning id into v_id;
  return v_id;
end $$;

create function public.remove_push_subscription(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  update public.push_subscriptions set revoked_at = now() where endpoint = p_endpoint and user_id = auth.uid() and revoked_at is null;
$$;

-- The sender's three calls (service role only).
create function public.push_outbox(p_limit int default 200)
returns table (notification_id uuid, subscription_id uuid, title text, body text, endpoint text, p256dh text, auth_secret text)
language sql stable security definer set search_path = '' as $$
  select n.id, s.id, n.title, n.body, s.endpoint, s.p256dh, s.auth_secret
  from public.notifications n
  join public.push_subscriptions s on s.user_id = n.user_id and s.revoked_at is null
  where n.push_sent_at is null and n.read_at is null and n.dismissed_at is null and n.created_at > now() - interval '1 day'
  order by n.created_at limit p_limit;
$$;
create function public.mark_push_sent(p_notification_ids uuid[]) returns void
language sql security definer set search_path = '' as $$
  update public.notifications set push_sent_at = now() where id = any (p_notification_ids) and push_sent_at is null;
$$;
create function public.drop_push_subscriptions(p_subscription_ids uuid[]) returns void
language sql security definer set search_path = '' as $$
  update public.push_subscriptions set revoked_at = now() where id = any (p_subscription_ids) and revoked_at is null;
$$;

-- ------------------------------------------------------------------ security
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select on public.push_subscriptions to authenticated;
create policy push_subscriptions_own on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
revoke all on function public.register_push_subscription(text, text, text, text, text), public.remove_push_subscription(text),
  public.push_outbox(int), public.mark_push_sent(uuid[]), public.drop_push_subscriptions(uuid[]) from public, anon, authenticated;
grant execute on function public.register_push_subscription(text, text, text, text, text), public.remove_push_subscription(text) to authenticated;
grant execute on function public.push_outbox(int), public.mark_push_sent(uuid[]), public.drop_push_subscriptions(uuid[]) to service_role;
