// Deploy: supabase functions deploy file-access
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase and exist only on the server.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handle } from './handler.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve((req) =>
  handle(req, {
    async authenticate(token) {
      const { data, error } = await admin.auth.getUser(token);
      return error || !data.user ? null : { id: data.user.id };
    },
    async fileAccess(fileId, subject) {
      const { data, error } = await admin
        .schema('parbon')
        .rpc('get_file_access', { p_file_id: fileId, p_auth_subject: subject });
      if (error) throw error;
      return data;
    },
    async sign(key, seconds, download) {
      const { data, error } = await admin.storage
        .from('proofs')
        .createSignedUrl(key, seconds, download ? { download } : undefined);
      if (error) throw error;
      return data.signedUrl;
    },
  }),
);
