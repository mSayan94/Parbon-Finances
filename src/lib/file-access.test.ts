import { describe, expect, it, vi } from 'vitest';
import { type Deps, handle, SIGNED_URL_SECONDS } from '../../supabase/functions/file-access/handler';

const ID = '3f1c2a7e-5b1d-4c53-9a37-0d4f6a2b8c11';
const file = { storage_key: 'user/abc.pdf', original_filename: 'receipt.pdf', mime_type: 'application/pdf' };
const deps = (over: Partial<Deps> = {}): Deps => ({
  authenticate: vi.fn().mockResolvedValue({ id: 'sub-1' }),
  fileAccess: vi.fn().mockResolvedValue(file),
  sign: vi.fn().mockResolvedValue('https://storage.example/signed?token=t'),
  ...over,
});
const post = (body: unknown, token: string | null = 'jwt') =>
  new Request('https://f.example/file-access', {
    method: 'POST',
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), origin: 'https://app.example' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('file-access', () => {
  it('returns a short-lived signed URL and never the storage key', async () => {
    const d = deps();
    const res = await handle(post({ file_id: ID }), d);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body).toEqual({
      url: 'https://storage.example/signed?token=t',
      filename: 'receipt.pdf',
      mime_type: 'application/pdf',
      expires_in: SIGNED_URL_SECONDS,
    });
    expect(JSON.stringify(body)).not.toContain('user/abc.pdf');
    expect(d.fileAccess).toHaveBeenCalledWith(ID, 'sub-1');
    expect(d.sign).toHaveBeenCalledWith('user/abc.pdf', SIGNED_URL_SECONDS, null);
  });
  it('asks storage for an attachment disposition on download', async () => {
    const d = deps();
    await handle(post({ file_id: ID, disposition: 'download' }), d);
    expect(d.sign).toHaveBeenCalledWith('user/abc.pdf', SIGNED_URL_SECONDS, 'receipt.pdf');
  });
  it('rejects a missing or invalid session before touching the database', async () => {
    const d = deps({ authenticate: vi.fn().mockResolvedValue(null) });
    expect((await handle(post({ file_id: ID }, null), d)).status).toBe(401);
    expect((await handle(post({ file_id: ID }), d)).status).toBe(401);
    expect(d.fileAccess).not.toHaveBeenCalled();
  });
  it('answers 403 when get_file_access denies the user, and signs nothing', async () => {
    const d = deps({ fileAccess: vi.fn().mockRejectedValue({ code: '42501' }) });
    const res = await handle(post({ file_id: ID }), d);
    expect(res.status).toBe(403);
    expect(d.sign).not.toHaveBeenCalled();
  });
  it('validates input and method', async () => {
    expect((await handle(post({ file_id: 'nope' }), deps())).status).toBe(400);
    expect((await handle(post('{bad'), deps())).status).toBe(400);
    expect((await handle(new Request('https://f.example', { method: 'GET' }), deps())).status).toBe(405);
    const pre = await handle(new Request('https://f.example', { method: 'OPTIONS' }), deps());
    expect(pre.status).toBe(204);
  });
  it('hides internal errors', async () => {
    const res = await handle(
      post({ file_id: ID }),
      deps({ sign: vi.fn().mockRejectedValue(new Error('secret detail')) }),
    );
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('secret');
  });
});
