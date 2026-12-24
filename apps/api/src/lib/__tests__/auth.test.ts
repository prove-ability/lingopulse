import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../password.js';
import { signUserSession, verifyUserSession } from '../session.js';

describe('PBKDF2 password hashing', () => {
  it('hashes and verifies passwords with unique per-password salts', async () => {
    const h1 = await hashPassword('my-strong-pass-123');
    const h2 = await hashPassword('my-strong-pass-123');

    expect(h1).not.toBe(h2);
    expect(await verifyPassword('my-strong-pass-123', h1)).toBe(true);
    expect(await verifyPassword('wrong-password', h1)).toBe(false);
    expect(await verifyPassword('my-strong-pass-123', 'corrupt-hash')).toBe(false);
  });

  it('rejects passwords shorter than 8 characters', async () => {
    await expect(hashPassword('1234567')).rejects.toThrow('8자');
  });
});

describe('HMAC user session tokens', () => {
  const secret = 'session-signing-secret-key-32-chars';

  it('signs and verifies a valid session token and rejects expired/tampered ones', async () => {
    const now = Date.UTC(2026, 11, 24, 14, 0, 0);
    const { token } = await signUserSession(
      { userId: 'u_1', email: 'dev@example.com', name: 'Dev' },
      secret,
      3600,
      now
    );

    expect(token.startsWith('lp_sess_')).toBe(true);
    const valid = await verifyUserSession(token, secret, now + 1000);
    expect(valid?.userId).toBe('u_1');
    expect(valid?.email).toBe('dev@example.com');

    expect(await verifyUserSession(token, secret, now + 3601_000)).toBeNull();
    expect(await verifyUserSession(token, 'wrong-secret-key-123456', now + 1000)).toBeNull();
  });
});
