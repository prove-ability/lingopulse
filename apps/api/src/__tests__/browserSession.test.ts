import { expect, it, vi } from 'vitest';
import { signUserSession } from '../lib/session.js';
import { app, bootstrap, env, pg } from './releaseFixture.js';

const origin = 'https://dashboard.example.test';
const bindings = {
  ...env, DASHBOARD_URL: origin + '/',
  SESSION_RESTORE_LIMITER: { limit: async () => ({ success: true }) },
};
const path = '/auth/browser-session';
const marker = 'X-LingoPulse-Session';
const user = { id: crypto.randomUUID(), email: 'member@example.test', name: 'Member' };

async function session(ttl = 300) {
  return signUserSession({ ...user, userId: user.id }, env.AUTH_SESSION_SECRET!, ttl);
}

function send(route: string, method: string, headers: Record<string, string>, body?: object) {
  return app.request('https://api.example.test/api/v1' + route, {
    method, headers: { 'Content-Type': 'application/json', ...headers },
    body: body && JSON.stringify(body),
  }, bindings);
}

const start = (token: string) => ({ origin, [marker]: 'start', authorization: 'Bearer ' + token });
const current = (token: string) => ({ origin, [marker]: user.id, cookie: '__Host-lp_session=' + token });

it('shares only the signed session, preserves expiry, and never returns the token on restore', async () => {
  const { token, expiresAt } = await session();
  const res = await send(path, 'POST', start(token));
  expect(res.status).toBe(200);
  const expected = { ok: true, user, expiresAt };
  expect(await res.json()).toEqual(expected);
  expect(res.headers.get('Cache-Control')).toBe('no-store');
  expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true');
  expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin);
  expect(res.headers.get('Vary')).toContain('Origin');

  const cookie = res.headers.get('Set-Cookie')!;
  expect(cookie.split(';')[0]).toBe(current(token).cookie);
  for (const flag of ['Secure', 'HttpOnly', 'SameSite=Lax', 'Path=/']) {
    expect(cookie.split('; ')).toContain(flag);
  }
  expect(cookie).not.toMatch(/Domain=/i);
  const seconds = Number(cookie.match(/Max-Age=(\d+)/)?.[1]);
  expect(seconds).toBeGreaterThan(0);
  expect(seconds).toBeLessThanOrEqual(300);

  const restore = await send(path + '/restore', 'POST', { ...current(token), [marker]: 'restore' });
  expect(await restore.json()).toEqual(expected);
  expect(restore.headers.get('Set-Cookie')).toBeNull();
  expect(restore.headers.get('Access-Control-Max-Age')).toBeNull();
  expect(restore.headers.get('Cache-Control')).toBe('no-store');
  expect(await (await send('/auth/me', 'GET', current(token))).json()).toEqual({ ok: true, user });
  const logout = await send(path, 'DELETE', current(token));
  expect(logout.status).toBe(200);
  expect(logout.headers.get('Set-Cookie')).toMatch(/^__Host-lp_session=; .*Max-Age=0/);
  expect(await (await send(path + '/restore', 'POST', { origin, [marker]: 'restore' })).json())
    .toEqual({ ok: true, user: null });
});

it('rejects expired, invalid, bootstrap and project credentials for cookie access', async () => {
  const expired = (await session(-1)).token;
  for (const token of [expired, 'lp_sess_invalid.sig', env.ADMIN_BOOTSTRAP_TOKEN!, 'sk_live_123', 'sk_cli_read_1']) {
    const res = await send(path, 'POST', start(token));
    expect(res.status).toBe(401);
    expect(res.headers.get('Set-Cookie')).toBeNull();
    const restored = await send(path + '/restore', 'POST', { ...current(token), [marker]: 'restore' });
    expect(await restored.json()).toEqual({ ok: true, user: null });
    expect((await send('/auth/me', 'GET', current(token))).status).toBe(401);
  }
});

it('limits credentialed preflights to the configured origin and supports the identity header', async () => {
  const headers = {
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'authorization,content-type,x-lingopulse-session',
  };
  for (const route of [path, '/admin/projects', '/projects/id/overview']) {
    const allowed = await send(route, 'OPTIONS', { ...headers, origin });
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    expect(allowed.headers.get('Access-Control-Allow-Headers')).toContain('x-lingopulse-session');
    expect(allowed.headers.get('Vary')).toContain('Origin');
    expect(allowed.headers.get('Access-Control-Max-Age')).toBe('600');
    const local = await send(route, 'OPTIONS', { ...headers, origin: 'http://localhost:5173' });
    expect(local.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    expect(local.headers.get('Access-Control-Max-Age')).toBeNull();
  }
});

it('keeps restore preflights outside the quota and returns a readable 429 without changing the cookie', async () => {
  const limit = vi.fn().mockResolvedValueOnce({ success: false }).mockResolvedValueOnce({ success: true });
  const url = '/api/v1' + path + '/restore';
  const request = (method: string, headers: Record<string, string>) =>
    app.request(url, { method, headers }, { ...bindings, SESSION_RESTORE_LIMITER: { limit } });
  const preflight = await request('OPTIONS', {
    origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'x-lingopulse-session',
  });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('x-lingopulse-session');
  expect(preflight.headers.get('Access-Control-Max-Age')).toBe('600');

  const { token } = await session();
  const headers = { ...current(token), [marker]: 'restore', 'CF-Connecting-IP': '192.0.2.10' };
  const denied = await request('POST', { ...headers, [marker]: 'start' });
  expect(denied.status).toBe(403);
  const foreign = await request('POST', { ...headers, origin: 'https://other.example.test' });
  expect(foreign.status).toBe(403);
  expect(foreign.headers.get('Access-Control-Allow-Origin')).toBeNull();
  expect(foreign.headers.get('Access-Control-Allow-Credentials')).toBeNull();
  expect(limit).not.toHaveBeenCalled();

  const limited = await request('POST', headers);
  expect(limit).toHaveBeenCalledExactlyOnceWith({ key: '192.0.2.10' });
  expect(limited.status).toBe(429);
  expect(limited.headers.get('Retry-After')).toBe('10');
  expect(limited.headers.get('Access-Control-Expose-Headers')).toContain('Retry-After');
  expect(await limited.json()).toMatchObject({ ok: false, details: { code: 'SESSION_RESTORE_LIMITED' } });
  const next = await request('POST', headers);
  expect(next.status).toBe(200);
  expect(await next.json()).toMatchObject({ user });
  for (const res of [preflight, denied, limited, next]) {
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(res.headers.get('Vary')).toContain('Origin');
    expect(res.headers.get('Set-Cookie')).toBeNull();
    if (res !== preflight) expect(res.headers.get('Cache-Control')).toBe('no-store');
  }
});

it('fails closed when the restore limiter is unavailable', async () => {
  const { token } = await session();
  for (const limiter of [undefined, { limit: async () => { throw new Error('unavailable'); } }]) {
    const res = await app.request('/api/v1' + path + '/restore', {
      method: 'POST', headers: { ...current(token), [marker]: 'restore' },
    }, { ...bindings, SESSION_RESTORE_LIMITER: limiter });
    expect(res.status).toBe(503);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Set-Cookie')).toBeNull();
    expect(await res.json()).not.toHaveProperty('user');
  }
});

it('rejects requests outside the configured origin even with a real cookie and custom header', async () => {
  const { token } = await session();
  const unconfigured = await app.request('/api/v1' + path, { method: 'POST', headers: start(token) });
  expect(unconfigured.status).toBe(403);
  expect(unconfigured.headers.get('Set-Cookie')).toBeNull();
  for (const from of ['', 'null', origin + '.other.test', 'http://localhost:5173', 'https://sibling.example.test']) {
    const headers: Record<string, string> = from ? { origin: from } : {};
    const attempts = [
      send(path, 'POST', { ...headers, authorization: 'Bearer ' + token, [marker]: 'start' }),
      send(path + '/restore', 'POST', { ...headers, cookie: current(token).cookie, [marker]: 'restore' }),
      send(path, 'DELETE', { ...headers, cookie: current(token).cookie, [marker]: user.id }),
      send('/admin/projects', 'GET', { ...headers, cookie: current(token).cookie, [marker]: user.id }),
    ];
    for (const result of await Promise.all(attempts)) {
      expect([401, 403]).toContain(result.status);
      expect(result.headers.get('Access-Control-Allow-Credentials')).toBeNull();
      expect(result.headers.get('Set-Cookie')).toBeNull();
    }
  }
});

it('does not mix credentials, implicitly accept a cookie or clear a different account', async () => {
  const { token } = await session();
  const { cookie } = current(token);
  const otherUser = { ...current(token), [marker]: crypto.randomUUID() };
  const conflict = await send(path, 'DELETE', otherUser);
  expect(conflict.status).toBe(409);
  expect(conflict.headers.get('Set-Cookie')).toBeNull();
  for (const headers of [
    { origin, cookie }, otherUser,
    { ...current(token), authorization: 'Bearer ' + env.ADMIN_BOOTSTRAP_TOKEN },
    { ...current(token), 'x-lp-secret': env.ADMIN_BOOTSTRAP_TOKEN! },
  ]) {
    expect((await send('/admin/projects', 'GET', headers)).status).toBe(401);
    expect((await send('/admin/bootstrap', 'POST', headers, {})).status).toBe(401);
  }
  expect((await send(path, 'POST', { origin, authorization: 'Bearer ' + token })).status).toBe(403);
  expect((await send(path, 'DELETE', { origin, cookie })).status).toBe(403);
  // Existing non-browser clients still use their own explicit credential.
  expect((await send('/admin/projects', 'GET', { cookie, authorization: 'Bearer ' + token })).status).toBe(200);
});

it('rechecks organization membership and role for cookie reads and writes', async () => {
  const { token } = await session();
  const headers = current(token);
  const { id } = await bootstrap('shared', token);
  const projects = await send('/admin/projects', 'GET', headers);
  expect(projects.headers.get('Cache-Control')).toBe('no-store');
  expect(await projects.json()).toMatchObject({ projects: [{ id }] });
  const base = '/projects/' + id;
  const save = { key: 'message', translations: { en: 'Saved' } };
  expect((await send(base + '/strings', 'PUT', headers, save)).status).toBe(200);
  expect((await send(base + '/strings', 'PUT', { ...headers, [marker]: 'stale' }, save)).status).toBe(401);
  await pg.query("UPDATE org_members SET role = 'viewer' WHERE user_id = $1", [user.id]);
  const deniedWrite = await send(base + '/strings', 'PUT', headers, save);
  expect(deniedWrite.status).toBe(403);
  expect(await deniedWrite.json()).not.toHaveProperty('details.code', 'PROJECT_MEMBERSHIP_REQUIRED');
  const read = await send(base + '/overview', 'GET', headers);
  expect(read.status).toBe(200);
  expect(read.headers.get('Cache-Control')).toBe('no-store');
  await pg.query('DELETE FROM org_members WHERE user_id = $1', [user.id]);
  const revoked = await send(base + '/overview', 'GET', headers);
  expect(revoked.status).toBe(403);
  expect(await revoked.json()).toMatchObject({
    ok: false, details: { code: 'PROJECT_MEMBERSHIP_REQUIRED', projectId: id },
  });
  expect(await (await send('/admin/projects', 'GET', headers)).json()).toEqual({ ok: true, projects: [] });
});
