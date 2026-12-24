import { describe, expect, it, vi } from 'vitest';
import {
  buildGoogleAuthUrl,
  exchangeGoogleCodeForProfile,
  resolveSafeReturnUrl,
  signOAuthState,
  verifyOAuthState,
} from '../googleOAuth.js';

const SECRET = 'oauth-state-signing-secret-32chars';

describe('Google OAuth helpers', () => {
  it('allows only whitelisted dashboard origins and blocks open redirects', () => {
    expect(resolveSafeReturnUrl('http://127.0.0.1:5173/')).toBe('http://127.0.0.1:5173/');
    expect(resolveSafeReturnUrl('https://evil.example.com/steal')).toBe(
      'https://lingopulse-dashboard.sudoku.workers.dev/'
    );
    expect(
      resolveSafeReturnUrl('https://app.custom.com/login', 'https://app.custom.com/')
    ).toBe('https://app.custom.com/login');
  });

  it('signs and verifies CSRF OAuth state and rejects expired/tampered states', async () => {
    const now = Date.UTC(2026, 11, 24, 14, 30, 0);
    const state = await signOAuthState('http://127.0.0.1:5173/', SECRET, 600, now);

    const ok = await verifyOAuthState(state, SECRET, now + 60_000);
    expect(ok?.returnUrl).toBe('http://127.0.0.1:5173/');

    expect(await verifyOAuthState(state, SECRET, now + 601_000)).toBeNull();
    expect(await verifyOAuthState(state, 'wrong-secret-key-123456', now + 1000)).toBeNull();
  });

  it('builds Google OAuth URL and exchanges code for verified profile', async () => {
    const authUrl = buildGoogleAuthUrl({
      clientId: 'cid-123',
      redirectUri: 'https://api.example.com/callback',
      state: 'signed.state',
    });
    expect(authUrl).toContain('client_id=cid-123');
    expect(authUrl).toContain('scope=openid+email+profile');

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'ya29.test' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          sub: '1001',
          email: 'User@Example.com',
          email_verified: true,
          name: 'Test User',
        }),
        { status: 200 }
      );
    });

    const profile = await exchangeGoogleCodeForProfile({
      code: 'auth-code',
      clientId: 'cid-123',
      clientSecret: 'csec-123',
      redirectUri: 'https://api.example.com/callback',
      fetchImpl: fetchMock,
    });

    expect(profile.email).toBe('user@example.com');
    expect(profile.name).toBe('Test User');
  });
});
