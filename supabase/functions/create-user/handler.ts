// Create an app user and a one-time sign-in link. Pure request handling: every dependency is injected, so it
// runs unchanged under Deno (Supabase Edge Functions) and under the unit tests.
//
// Flow: verify the caller's JWT -> require an active Treasurer -> create the sign-in account (no e-mail is sent)
// -> create the Parbon user through parbon.create_user AS THE CALLER (so every database rule and the audit trail
// apply) -> return a link to the app's own sign-in page carrying the one-time token. If the Parbon step fails, an
// account created a moment ago is removed again. The service credentials never leave the server.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = ['volunteer', 'member_auditor', 'treasurer_admin'];

export type Account = {
  id: string;
  /** One-time token for the sign-in page. */
  hashedToken: string;
  /** 'invite' for a brand-new account, 'recovery' for an e-mail that already has one. */
  type: 'invite' | 'recovery';
  created: boolean;
};
export type Deps = {
  /** Resolves the signed-in user's id from a bearer token, or null when invalid. */
  authenticate(token: string): Promise<{ id: string } | null>;
  /** The caller's Parbon role (v_me, read with the caller's own token), or null. */
  callerRole(token: string): Promise<string | null>;
  /** Creates (or finds) the sign-in account and returns a one-time token. Sends no e-mail. */
  createAccount(email: string, name: string): Promise<Account>;
  /** parbon.create_user, executed with the caller's token. Rejects with the database's message. */
  createAppUser(
    token: string,
    subject: string,
    contactId: string,
    role: string,
  ): Promise<{ user_id: string }>;
  /**
   * A fresh one-time link for an EXISTING account that has never signed in (a lost or expired first link).
   * Returns null when no such account exists. Refuses accounts that have signed in: those use "Forgot password?".
   */
  reissue(email: string): Promise<{ hashedToken: string; signedIn: boolean } | null>;
  /** Removes a sign-in account created by this request. */
  removeAccount(id: string): Promise<void>;
  /** How long the link stays valid (minutes), shown to the Treasurer. Mirrors the Supabase OTP expiry setting. */
  validMinutes: number;
};

const headers = (origin: string | null): Record<string, string> => ({
  'Access-Control-Allow-Origin': origin ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json',
});

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const origin = req.headers.get('origin');
  const h = headers(origin);
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: h });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });

  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return reply(401, { error: 'Sign in to add users.' });
  const caller = await deps.authenticate(token).catch(() => null);
  if (!caller) return reply(401, { error: 'Your session has expired. Sign in again.' });
  const role = await deps.callerRole(token).catch(() => null);
  if (role !== 'treasurer_admin') return reply(403, { error: 'Only a Treasurer can add users.' });

  let body: {
    action?: unknown;
    email?: unknown;
    contact_id?: unknown;
    role?: unknown;
    name?: unknown;
    app_url?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: 'Send a JSON body.' });
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email)) return reply(400, { error: 'Enter a valid login e-mail.' });
  const reissue = body.action === 'reissue';
  if (!reissue && (typeof body.contact_id !== 'string' || !UUID.test(body.contact_id)))
    return reply(400, { error: 'contact_id is required.' });
  if (!reissue && (typeof body.role !== 'string' || !ROLES.includes(body.role)))
    return reply(400, { error: 'Choose a role.' });
  let appUrl: URL;
  try {
    appUrl = new URL(String(body.app_url));
  } catch {
    return reply(400, { error: 'app_url is required.' });
  }
  // The link must point at the app that is calling, never somewhere else.
  if (!origin || appUrl.origin !== origin || !/^https?:$/.test(appUrl.protocol))
    return reply(400, { error: 'The sign-in address does not match this app.' });
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const linkTo = (hashedToken: string, type: Account['type']) => {
    appUrl.search = '';
    appUrl.hash = '';
    appUrl.searchParams.set('token_hash', hashedToken);
    appUrl.searchParams.set('type', type);
    return appUrl.toString();
  };

  if (reissue) {
    const again = await deps.reissue(email).catch(() => null);
    if (!again) return reply(404, { error: 'No sign-in account exists for this e-mail. Check the address.' });
    if (again.signedIn)
      return reply(409, {
        error: 'This person has already signed in. They can use “Forgot password?” on the sign-in page.',
      });
    return reply(200, { link: linkTo(again.hashedToken, 'recovery'), valid_minutes: deps.validMinutes });
  }

  let account: Account;
  try {
    account = await deps.createAccount(email, name);
  } catch (e) {
    return reply(502, {
      error: e instanceof Error ? e.message : 'The sign-in account could not be created.',
    });
  }
  let created: { user_id: string };
  try {
    created = await deps.createAppUser(token, account.id, String(body.contact_id), String(body.role));
  } catch (e) {
    // Do not leave an orphaned sign-in account behind; never remove one that existed before this request.
    if (account.created) await deps.removeAccount(account.id).catch(() => undefined);
    return reply(409, { error: e instanceof Error ? e.message : 'The user could not be added.' });
  }
  return reply(200, {
    user_id: created.user_id,
    link: linkTo(account.hashedToken, account.type),
    valid_minutes: deps.validMinutes,
  });
}
