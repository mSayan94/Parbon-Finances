// Deploy: supabase functions deploy create-user
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase and exist only on the server.
// Optional secret LOGIN_LINK_MINUTES (default 60): keep it equal to Authentication > Email > "Email OTP expiration".
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handle } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
// A client that acts as the signed-in caller, so the database sees (and checks) the real Treasurer.
const asCaller = (token: string) =>
  createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
    db: { schema: 'parbon' },
  });

Deno.serve((req) =>
  handle(req, {
    validMinutes: Number(Deno.env.get('LOGIN_LINK_MINUTES')) || 60,
    async authenticate(token) {
      const { data, error } = await admin.auth.getUser(token);
      return error || !data.user ? null : { id: data.user.id };
    },
    async callerRole(token) {
      const { data, error } = await asCaller(token).from('v_me').select('role').maybeSingle();
      if (error) throw error;
      return data?.role ?? null;
    },
    async createAccount(email, name) {
      const meta = { must_change_password: true, ...(name ? { full_name: name } : {}) };
      const fresh = await admin.auth.admin.generateLink({ type: 'invite', email, options: { data: meta } });
      if (!fresh.error && fresh.data.user) {
        return {
          id: fresh.data.user.id,
          hashedToken: fresh.data.properties.hashed_token,
          type: 'invite',
          created: true,
        };
      }
      // The e-mail already has a sign-in account: send them through a one-time recovery link instead.
      const known = await admin.auth.admin.generateLink({ type: 'recovery', email });
      if (known.error || !known.data.user)
        throw new Error(fresh.error?.message ?? 'The sign-in link could not be created.');
      await admin.auth.admin.updateUserById(known.data.user.id, {
        user_metadata: { ...known.data.user.user_metadata, ...meta },
      });
      return {
        id: known.data.user.id,
        hashedToken: known.data.properties.hashed_token,
        type: 'recovery',
        created: false,
      };
    },
    async createAppUser(token, subject, contactId, role) {
      const { data, error } = await asCaller(token).rpc('create_user', {
        p_auth_subject: subject,
        p_contact_id: contactId,
        p_role: role,
      });
      if (error) throw new Error(error.message);
      return data as { user_id: string };
    },
    async reissue(email) {
      const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email });
      if (error || !data.user) return null;
      const signedIn = !!data.user.last_sign_in_at;
      if (!signedIn)
        await admin.auth.admin.updateUserById(data.user.id, {
          user_metadata: { ...data.user.user_metadata, must_change_password: true },
        });
      return { hashedToken: data.properties.hashed_token, signedIn };
    },
    async removeAccount(id) {
      await admin.auth.admin.deleteUser(id);
    },
  }),
);
