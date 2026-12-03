// Creates a sign-in for a person an admin has already invited, with a one-time temporary password that is returned to
// the admin (shown once, never stored or emailed). The person must choose their own password at first sign-in.
// Safety: the caller's own token is used to read the pending invite, so the database's rules (users.manage, same
// organisation) decide whether this may happen. The service-role key stays in the function's environment, never the repo.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info, x-organisation-id', 'access-control-allow-methods': 'POST, OPTIONS' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });

// 12 characters, no look-alikes (0/O, 1/l/I), at least one letter and one digit, from the secure random source.
function tempPassword(): string {
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz', digits = '23456789', all = letters + digits;
  const pick = (set: string) => set[crypto.getRandomValues(new Uint32Array(1))[0]! % set.length]!;
  const chars = [pick(letters), pick(digits), ...Array.from({ length: 10 }, () => pick(all))];
  for (let i = chars.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0]! % (i + 1); [chars[i], chars[j]] = [chars[j]!, chars[i]!]; }
  return chars.join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405);
  const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const auth = req.headers.get('authorization') ?? '';
  const email = String((await req.json().catch(() => ({}))).email ?? '').trim().toLowerCase();
  if (!auth || !/.+@.+\..+/.test(email)) return reply({ error: 'An email address is required.' }, 400);

  const org = req.headers.get('x-organisation-id');
  const asCaller = createClient(url, anon, { auth: { persistSession: false }, global: { headers: { authorization: auth, ...(org ? { 'x-organisation-id': org } : {}) } } });
  const { data: inv, error } = await asCaller.from('user_invites').select('id,email,full_name').eq('email', email).eq('status', 'pending').maybeSingle();
  if (error) return reply({ error: error.message }, 403);
  if (!inv) return reply({ error: 'No pending invitation for this email, or you may not manage users.' }, 403);

  const password = tempPassword();
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { error: ce } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { full_name: inv.full_name ?? '', must_change_password: true },
  });
  if (ce) return reply({ error: /already|registered|exists/i.test(ce.message) ? 'This person already has a sign-in. Ask them to use "Forgot password", or add the role from their card.' : ce.message }, 409);
  return reply({ email, password });
});
