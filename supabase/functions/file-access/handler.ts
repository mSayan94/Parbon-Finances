// Evidence file access. Pure request handling: every dependency is injected, so it runs
// unchanged under Deno (Supabase Edge Functions) and under the unit tests.
//
// Flow: verify the caller's JWT -> ask parbon.get_file_access (the single source of truth for who
// may open which file) -> mint a short-lived signed URL from the PRIVATE bucket. The storage key
// and the service credentials never leave the server.

export const SIGNED_URL_SECONDS = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type FileAccess = { storage_key: string; original_filename: string; mime_type: string };
export type Deps = {
  /** Resolves the authenticated user's id (JWT `sub`) from a bearer token, or null when invalid. */
  authenticate(token: string): Promise<{ id: string } | null>;
  /** parbon.get_file_access. Rejects with { code: '42501' } when the user may not open the file. */
  fileAccess(fileId: string, subject: string): Promise<FileAccess>;
  /** Signed URL for an object in the private bucket. */
  sign(storageKey: string, seconds: number, download: string | null): Promise<string>;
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
  const h = headers(req.headers.get('origin'));
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: h });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });

  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return reply(401, { error: 'Sign in to open files.' });
  const user = await deps.authenticate(token).catch(() => null);
  if (!user) return reply(401, { error: 'Your session has expired. Sign in again.' });

  let body: { file_id?: unknown; disposition?: unknown };
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: 'Send a JSON body.' });
  }
  if (typeof body.file_id !== 'string' || !UUID.test(body.file_id))
    return reply(400, { error: 'file_id is required.' });
  const download = body.disposition === 'download';

  let file: FileAccess;
  try {
    file = await deps.fileAccess(body.file_id, user.id);
  } catch (e) {
    const code = (e as { code?: string }).code;
    // get_file_access answers "not allowed" for unknown files too, so the caller learns nothing about other files.
    if (code === '42501') return reply(403, { error: 'You cannot open this file.' });
    return reply(500, { error: 'The file could not be opened. Try again.' });
  }
  try {
    const url = await deps.sign(
      file.storage_key,
      SIGNED_URL_SECONDS,
      download ? file.original_filename : null,
    );
    return reply(200, {
      url,
      filename: file.original_filename,
      mime_type: file.mime_type,
      expires_in: SIGNED_URL_SECONDS,
    });
  } catch {
    return reply(500, { error: 'The file could not be opened. Try again.' });
  }
}
