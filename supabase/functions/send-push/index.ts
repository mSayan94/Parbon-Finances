// Sends the pending reminders to registered phones with Web Push. Run it on a schedule (hourly, a few minutes after the
// database's reminder job). Uses the service role to read the outbox; keys come from the function's secrets, never the repo:
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (a mailto: or https: contact)
// Not yet deployed or tested against a real phone.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';

Deno.serve(async () => {
  const url = Deno.env.get('SUPABASE_URL')!, key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const db = createClient(url, key, { auth: { persistSession: false } });
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT')!, Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!);

  const { data: rows, error } = await db.rpc('push_outbox', { p_limit: 200 });
  if (error) return new Response(error.message, { status: 500 });

  const sent = new Set<string>(), dead = new Set<string>();
  for (const r of rows ?? []) {
    try {
      await webpush.sendNotification(
        { endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth_secret } },
        JSON.stringify({ title: r.title, body: r.body, url: './' }), { TTL: 3600 });
      sent.add(r.notification_id);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) dead.add(r.subscription_id);   // the phone no longer accepts pushes
    }
  }
  if (sent.size) await db.rpc('mark_push_sent', { p_notification_ids: [...sent] });
  if (dead.size) await db.rpc('drop_push_subscriptions', { p_subscription_ids: [...dead] });
  return Response.json({ sent: sent.size, dropped: dead.size });
});
