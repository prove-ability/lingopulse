import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import app from '../index.js';
import { signOAuthState } from '../lib/googleOAuth.js';
import type { Env } from '../types.js';

// Exercise the real callback, sessions and project memberships. Only Google is external.
const pg = new PGlite();
vi.mock('../lib/db.js', () => ({ createDb: () => drizzle(pg) }));
const google = vi.fn<typeof fetch>();
const env = {
  AUTH_SESSION_SECRET: 'local-google-session-test',
  GOOGLE_CLIENT_ID: 'test-client',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
  DASHBOARD_URL: 'https://dashboard.example.test',
} as Env;
const returnTo = env.DASHBOARD_URL + '/';
const email = 'person@example.test';

beforeAll(async () => {
  const schema = await readFile(new URL('../../../../packages/db/schema.sql', import.meta.url), 'utf8');
  await pg.exec(schema.replace('CREATE EXTENSION IF NOT EXISTS pgcrypto;', ''));
}, 30_000);

beforeEach(async () => {
  await pg.exec('TRUNCATE users, organizations CASCADE');
  vi.stubGlobal('fetch', google.mockReset());
});
afterEach(() => { vi.unstubAllGlobals(); });
afterAll(() => pg.close());

function api(path: string, body?: object, token?: string) {
  return app.request('/api/v1' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body && JSON.stringify(body),
  }, env);
}

async function start() {
  const res = await api('/auth/google?returnTo=' + encodeURIComponent(returnTo));
  expect(res.status).toBe(302);
  const url = new URL(res.headers.get('location')!);
  expect(url.origin).toBe('https://accounts.google.com');
  return url.searchParams.get('state')!;
}

function callback(state: string, params: string) {
  return api('/auth/google/callback?state=' + encodeURIComponent(state) + '&' + params);
}

function googleProfile(verified: boolean) {
  google.mockResolvedValueOnce(Response.json({ access_token: 'mock-provider-token' }))
    .mockResolvedValueOnce(Response.json({
      sub: '123', email: email.toUpperCase(), name: 'Google Name', email_verified: verified,
    }));
}

async function signIn() {
  googleProfile(true);
  const response = await callback(await start(), 'code=mock-code');
  expect(response.status).toBe(302);
  expect(response.headers.get('cache-control')).toBe('no-store');
  const url = new URL(response.headers.get('location')!);
  expect(url.origin + url.pathname + url.search).toBe(returnTo);
  const token = new URLSearchParams(url.hash.slice(1)).get('lp_token')!;
  expect(token).toMatch(/^lp_sess_/);
  return token;
}

it('returns the existing account and its original project after Google sign-in', async () => {
  const signup = await api('/auth/signup', { email, name: 'Original', password: 'local-password' });
  expect(signup.status).toBe(201);
  const { token, user } = await signup.json() as { token: string; user: { id: string } };
  const created = await api('/admin/bootstrap', { orgSlug: 'team', projectSlug: 'shop' }, token);
  expect(created.status).toBe(201);
  const { project } = await created.json() as { project: { id: string; orgId: string } };
  const nextToken = await signIn();
  expect(await (await api('/auth/me', undefined, nextToken)).json()).toMatchObject({ user });
  expect(await (await api('/admin/projects', undefined, nextToken)).json()).toMatchObject({
    projects: [{ id: project.id, orgId: project.orgId }],
  });
});

it('creates an OAuth-only account once and starts it with an empty project list', async () => {
  const token = await signIn();
  expect(await (await api('/auth/me', undefined, token)).json()).toMatchObject({
    user: { email, name: 'Google Name' },
  });
  expect(await (await api('/admin/projects', undefined, token)).json()).toEqual({ ok: true, projects: [] });
  await signIn();
  expect((await pg.query('SELECT email FROM users')).rows).toEqual([{ email }]);
  expect((await api('/auth/login', { email, password: 'local-password' })).status).toBe(401);
});

it.each([
  ['access_denied', 'cancelled'],
  ['temporarily_unavailable', 'failed'],
])('returns %s to the dashboard without echoing provider data', async (error, reason) => {
  const res = await callback(await start(), 'error=' + error + '&error_description=private');
  expect(res.status).toBe(302);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(res.headers.get('location')).toBe(returnTo + '#lp_auth_error=' + reason);
  expect(google).not.toHaveBeenCalled();
});

it.each(['exchange', 'unverified'])('returns a generic error on %s failure without creating a user', async mode => {
  if (mode === 'exchange') google.mockRejectedValueOnce(new Error('private provider response'));
  else googleProfile(false);
  const res = await callback(await start(), 'code=mock-code');
  expect(res.status).toBe(302);
  expect(res.headers.get('location')).toBe(returnTo + '#lp_auth_error=failed');
  expect((await pg.query('SELECT email FROM users')).rows).toEqual([]);
});

it('rejects missing parameters, invalid state and untrusted destinations before redirecting', async () => {
  const secret = env.AUTH_SESSION_SECRET!;
  const expired = await signOAuthState(returnTo, secret, -1);
  const untrusted = await signOAuthState('https://outside.example.test/', secret);
  for (const [state, params] of [
    [await start(), ''],
    ['', 'error=access_denied'],
    ['invalid', 'error=access_denied'],
    [expired, 'error=access_denied'],
    [untrusted, 'error=access_denied'],
    [untrusted, 'code=mock-code'],
  ] as const) {
    const res = await callback(state, params);
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
  }
  expect(google).not.toHaveBeenCalled();
});
