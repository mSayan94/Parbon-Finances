import { describe, expect, it, vi } from 'vitest';
import { type Deps, handle } from '../../supabase/functions/create-user/handler';

const CONTACT = '3f1c2a7e-5b1d-4c53-9a37-0d4f6a2b8c11';
const APP = 'https://app.example/parbon/sign-in/';
const deps = (over: Partial<Deps> = {}): Deps => ({
  authenticate: vi.fn().mockResolvedValue({ id: 'sub-t' }),
  callerRole: vi.fn().mockResolvedValue('treasurer_admin'),
  createAccount: vi
    .fn()
    .mockResolvedValue({ id: 'auth-1', hashedToken: 'HASH', type: 'invite', created: true }),
  createAppUser: vi.fn().mockResolvedValue({ user_id: 'u-1' }),
  reissue: vi.fn().mockResolvedValue({ hashedToken: 'HASH2', signedIn: false }),
  removeAccount: vi.fn().mockResolvedValue(undefined),
  validMinutes: 60,
  ...over,
});
const post = (body: unknown, token: string | null = 'jwt', origin = 'https://app.example') =>
  new Request('https://f.example/create-user', {
    method: 'POST',
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), origin },
    body: JSON.stringify(body),
  });
const ok = { email: 'New@Example.org', contact_id: CONTACT, role: 'volunteer', name: 'Nina', app_url: APP };

describe('create-user', () => {
  it('creates the account, adds the user as the caller and returns a link to the app', async () => {
    const d = deps();
    const res = await handle(post(ok), d);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user_id).toBe('u-1');
    const link = new URL(body.link);
    expect(link.origin + link.pathname).toBe(APP);
    expect(link.searchParams.get('token_hash')).toBe('HASH');
    expect(link.searchParams.get('type')).toBe('invite');
    expect(d.createAccount).toHaveBeenCalledWith('new@example.org', 'Nina');
    expect(d.createAppUser).toHaveBeenCalledWith('jwt', 'auth-1', CONTACT, 'volunteer');
  });
  it('refuses callers who are not signed in or not Treasurers', async () => {
    expect((await handle(post(ok, null), deps())).status).toBe(401);
    expect((await handle(post(ok), deps({ authenticate: vi.fn().mockResolvedValue(null) }))).status).toBe(
      401,
    );
    const d = deps({ callerRole: vi.fn().mockResolvedValue('volunteer') });
    expect((await handle(post(ok), d)).status).toBe(403);
    expect(d.createAccount).not.toHaveBeenCalled();
  });
  it('validates the request and never links to another site', async () => {
    expect((await handle(post({ ...ok, email: 'nope' }), deps())).status).toBe(400);
    expect((await handle(post({ ...ok, role: 'owner' }), deps())).status).toBe(400);
    expect((await handle(post({ ...ok, contact_id: 'x' }), deps())).status).toBe(400);
    const d = deps();
    expect((await handle(post({ ...ok, app_url: 'https://evil.example/sign-in/' }), d)).status).toBe(400);
    expect(d.createAccount).not.toHaveBeenCalled();
  });
  it('removes a sign-in account it just created when the Parbon rules refuse the user', async () => {
    const d = deps({ createAppUser: vi.fn().mockRejectedValue(new Error('At most 3 Administrators')) });
    const res = await handle(post(ok), d);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain('Administrators');
    expect(d.removeAccount).toHaveBeenCalledWith('auth-1');
  });
  it('never removes a sign-in account that existed before', async () => {
    const d = deps({
      createAccount: vi
        .fn()
        .mockResolvedValue({ id: 'old', hashedToken: 'H', type: 'recovery', created: false }),
      createAppUser: vi.fn().mockRejectedValue(new Error('refused')),
    });
    await handle(post(ok), d);
    expect(d.removeAccount).not.toHaveBeenCalled();
  });
  it('reissues a link only for someone who has never signed in', async () => {
    const res = await handle(post({ action: 'reissue', email: 'a@b.org', app_url: APP }), deps());
    expect(res.status).toBe(200);
    expect(new URL((await res.json()).link).searchParams.get('type')).toBe('recovery');
    const signedIn = deps({ reissue: vi.fn().mockResolvedValue({ hashedToken: 'H', signedIn: true }) });
    expect((await handle(post({ action: 'reissue', email: 'a@b.org', app_url: APP }), signedIn)).status).toBe(
      409,
    );
    const none = deps({ reissue: vi.fn().mockResolvedValue(null) });
    expect((await handle(post({ action: 'reissue', email: 'a@b.org', app_url: APP }), none)).status).toBe(
      404,
    );
  });
});
