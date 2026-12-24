import { describe, expect, it } from 'vitest';
import { signEditSessionToken, verifyEditSessionToken } from '../editSession.js';

const SECRET = 'super-secret-edit-session-key-32bytes';

describe('editSession HMAC tokens', () => {
  it('signs and verifies a valid project-scoped token', async () => {
    const now = Date.UTC(2026, 11, 24, 12, 0, 0);
    const { token, expiresAt } = await signEditSessionToken(
      {
        projectId: 'proj_123',
        allowedOrigin: 'http://127.0.0.1:5174',
        ttlSeconds: 1800,
        nowMs: now,
      },
      SECRET
    );

    expect(expiresAt).toBe('2026-12-24T12:30:00.000Z');
    const verified = await verifyEditSessionToken(token, SECRET, now + 60_000);
    expect(verified?.projectId).toBe('proj_123');
    expect(verified?.allowedOrigin).toBe('http://127.0.0.1:5174');
  });

  it('rejects expired tokens', async () => {
    const now = Date.UTC(2026, 11, 24, 12, 0, 0);
    const { token } = await signEditSessionToken(
      { projectId: 'proj_123', ttlSeconds: 60, nowMs: now },
      SECRET
    );

    const afterExpiry = await verifyEditSessionToken(token, SECRET, now + 61_000);
    expect(afterExpiry).toBeNull();
  });

  it('rejects tampered payloads, wrong secrets, and malformed strings', async () => {
    const { token } = await signEditSessionToken({ projectId: 'proj_123' }, SECRET);
    const [, sig] = token.split('.');
    const forgedPayload = btoa(JSON.stringify({ projectId: 'proj_evil', iat: 0, exp: 9999999999 }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    expect(await verifyEditSessionToken(`${forgedPayload}.${sig}`, SECRET)).toBeNull();
    expect(await verifyEditSessionToken(token, 'wrong-secret-key-123456')).toBeNull();
    expect(await verifyEditSessionToken('not.a.valid.token', SECRET)).toBeNull();
    expect(await verifyEditSessionToken('', SECRET)).toBeNull();
  });

  it('refuses to sign with a weak secret (< 16 chars)', async () => {
    await expect(
      signEditSessionToken({ projectId: 'proj_123' }, 'short')
    ).rejects.toThrow('EDIT_SESSION_SECRET');
  });
});
