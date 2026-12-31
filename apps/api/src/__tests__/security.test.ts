import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import app, { resolveDashboardCorsOrigin } from '../index.js';
import {
  requireProjectRole,
  type AuthVariables,
  type OrgRole,
} from '../lib/auth.js';
import type { Env } from '../types.js';

function createRoleTestApp(setup: {
  role?: OrgRole;
  isBootstrapAdmin?: boolean;
  isSecretKey?: boolean;
}) {
  const testApp = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
  testApp.use('*', async (c, next) => {
    if (setup.isBootstrapAdmin) {
      c.set('isBootstrapAdmin', true);
    } else if (setup.isSecretKey) {
      c.set('projectKeyType', 'secret');
    } else {
      c.set('authUser', {
        userId: 'u_1',
        email: 'user@example.com',
        name: 'Test User',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      });
      if (setup.role) c.set('memberRole', setup.role);
    }
    await next();
  });

  testApp.post('/write', requireProjectRole('owner', 'admin', 'editor'), (c) =>
    c.json({ ok: true })
  );
  testApp.delete('/admin-only', requireProjectRole('owner', 'admin'), (c) =>
    c.json({ ok: true })
  );

  return testApp;
}

describe('API security hardening', () => {
  it.each([undefined, 'cli_read', 'cli_write'] as const)('does not infer admin access from %s', async (keyType) => {
    const guarded = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
    guarded.get('/admin', async (c, next) => {
      if (keyType) c.set('projectKeyType', keyType);
      await next();
    }, requireProjectRole('admin'), (c) => c.json({ ok: true }));
    expect((await guarded.request('/admin')).status).toBe(403);
  });

  it('enforces RBAC roles via requireProjectRole middleware', async () => {
    // Viewer is blocked from both editor writes and admin operations
    const viewerApp = createRoleTestApp({ role: 'viewer' });
    expect((await viewerApp.request('/write', { method: 'POST' })).status).toBe(403);
    expect((await viewerApp.request('/admin-only', { method: 'DELETE' })).status).toBe(403);

    // Editor can write copy/releases, but cannot manage members/keys
    const editorApp = createRoleTestApp({ role: 'editor' });
    expect((await editorApp.request('/write', { method: 'POST' })).status).toBe(200);
    expect((await editorApp.request('/admin-only', { method: 'DELETE' })).status).toBe(403);

    // Admin and Owner can perform all operations
    const adminApp = createRoleTestApp({ role: 'admin' });
    expect((await adminApp.request('/write', { method: 'POST' })).status).toBe(200);
    expect((await adminApp.request('/admin-only', { method: 'DELETE' })).status).toBe(200);

    const ownerApp = createRoleTestApp({ role: 'owner' });
    expect((await ownerApp.request('/admin-only', { method: 'DELETE' })).status).toBe(200);

    // Full-project keys and bootstrap admin bypass user-session role checks
    const skApp = createRoleTestApp({ isSecretKey: true });
    expect((await skApp.request('/admin-only', { method: 'DELETE' })).status).toBe(200);

    const bootstrapApp = createRoleTestApp({ isBootstrapAdmin: true });
    expect((await bootstrapApp.request('/admin-only', { method: 'DELETE' })).status).toBe(200);
  });

  it('restricts dashboard CORS origins strictly to DASHBOARD_URL and localhost', () => {
    const prodDash = 'https://lingopulse.proveailab.dev';
    expect(resolveDashboardCorsOrigin(prodDash, prodDash)).toBe(prodDash);
    expect(resolveDashboardCorsOrigin('http://localhost:5173', prodDash)).toBe(
      'http://localhost:5173'
    );
    expect(resolveDashboardCorsOrigin('http://127.0.0.1:5173', prodDash)).toBe(
      'http://127.0.0.1:5173'
    );
    expect(resolveDashboardCorsOrigin('https://evil.example', prodDash)).toBeNull();
    expect(
      resolveDashboardCorsOrigin('https://lingopulse.proveailab.dev.evil.com', prodDash)
    ).toBeNull();
    expect(resolveDashboardCorsOrigin('not-a-url', prodDash)).toBeNull();
  });

  it('attaches baseline security headers and enforces CORS on privileged API routes', async () => {
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');

    const mockEnv = { DASHBOARD_URL: 'https://lingopulse.proveailab.dev' } as Env;

    const evilRes = await app.request(
      '/api/v1/auth/providers',
      { headers: { Origin: 'https://evil.example' } },
      mockEnv
    );
    expect(evilRes.headers.get('Access-Control-Allow-Origin')).toBeFalsy();

    const goodRes = await app.request(
      '/api/v1/auth/providers',
      { headers: { Origin: 'https://lingopulse.proveailab.dev' } },
      mockEnv
    );
    expect(goodRes.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://lingopulse.proveailab.dev'
    );
  });
});
