import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LingoPulseApiClient, LingoPulseApiError } from '../api.js';
import {
  beginGoogleLogin, clearTabSession, connectSession, dropMembership, forgetCallback, publicLanding,
  readLoginTarget, restoreErrorStatus, restoreSession, sharedApi, signalSessionChange, tabApiBase, watchReviewAccess,
} from '../dashboardSession.js';
import { releaseSearch } from '../releaseLink.js';

const baseUrl = 'https://api.example.test';
const options = { baseUrl, shared: true, onExpired: vi.fn() };
const user = { id: 'user-1', email: 'signed-in@example.test', name: 'Signed In' };
const session = { ok: true, user, expiresAt: '2030-01-01T00:00:00Z' };
const token = 'lp_sess_fixture.signature';
const projects = { ok: true, projects: [{ id: 'project' }] };
const route = baseUrl + '/api/v1/auth/browser-session';
const header = 'X-LingoPulse-Session';
const request = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) => Response.json(body, { status });
function storage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  };
}

beforeEach(() => {
  vi.stubGlobal('fetch', request.mockReset());
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  options.onExpired.mockClear();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('dashboard sessions', () => {
  it('shares only the configured HTTPS API and leaves local or custom endpoints tab-scoped', () => {
    const site = 'https://dashboard.example.test';
    expect(sharedApi(baseUrl + '/', baseUrl, site)).toBe(true);
    for (const url of ['', baseUrl + '.invalid', baseUrl + '/custom', 'http://localhost:8787']) {
      expect(sharedApi(url, baseUrl, site)).toBe(false);
    }
    expect(sharedApi(baseUrl, baseUrl, baseUrl)).toBe(false);
    expect(sharedApi(baseUrl, baseUrl, 'http://localhost:5173')).toBe(false);
  });

  it('avoids an extra provider preflight and still sends JSON on sign-in', async () => {
    const client = new LingoPulseApiClient({ baseUrl, token: '' });
    request.mockResolvedValueOnce(json({ ok: true, email: true, google: true }))
      .mockResolvedValueOnce(json({ ...session, token }));
    await client.getAuthProviders();
    await client.login({ email: user.email, password: 'fixture' });
    const [read, write] = request.mock.calls.map(([, init]) => new Headers(init?.headers));
    expect(read!.has('Content-Type')).toBe(false);
    expect(read!.has(header)).toBe(false);
    expect(write!.get('Content-Type')).toBe('application/json');
  });

  it('enrolls once, restores in a blank tab and pins requests and logout to the expected user', async () => {
    request.mockResolvedValueOnce(json(session)).mockResolvedValueOnce(json(projects))
      .mockResolvedValueOnce(json(session)).mockResolvedValueOnce(json(projects))
      .mockResolvedValueOnce(json({ ok: true }));
    await connectSession(options, token, user);
    expect(sessionStorage.data.size).toBe(0);
    expect([...localStorage.data.values()]).toEqual([expect.stringMatching(/^login:[0-9a-f-]+$/)]);
    vi.stubGlobal('sessionStorage', storage());
    const restored = await restoreSession(options);
    expect(restored).toMatchObject({ user, projects: projects.projects, expiresAt: session.expiresAt });
    await restored!.client.endBrowserSession();
    const list = baseUrl + '/api/v1/admin/projects';
    expect(request.mock.calls.map(([url, init]) => {
      const headers = new Headers(init?.headers);
      expect(init?.credentials).toBe('include');
      expect(init?.redirect).toBe('error');
      return [url, init?.method, headers.get(header), headers.get('Authorization')];
    })).toEqual([
      [route, 'POST', 'start', 'Bearer ' + token],
      [list, 'GET', user.id, null],
      [route + '/restore', 'POST', 'restore', null],
      [list, 'GET', user.id, null],
      [route, 'DELETE', user.id, null],
    ]);
  });

  it('keeps a throttled restore distinct from sign-out and retries only on a new check', async () => {
    const details = { code: 'SESSION_RESTORE_LIMITED' };
    request.mockResolvedValueOnce(json({ ok: false, details }, 429))
      .mockResolvedValueOnce(json(session)).mockResolvedValueOnce(json(projects));
    const error = await restoreSession(options).catch(e => e);
    expect(error).toMatchObject({ status: 429, details });
    expect(restoreErrorStatus(error)).toBe('restoreLimited');
    expect(restoreErrorStatus(new TypeError('Failed to fetch'))).toBe('restoreFailed');
    expect(restoreErrorStatus(new LingoPulseApiError('Other limit', 429))).toBe('restoreFailed');
    expect(request).toHaveBeenCalledOnce();
    expect(options.onExpired).not.toHaveBeenCalled();
    expect(localStorage.data.size).toBe(0);
    expect((await restoreSession(options))?.user).toEqual(user);
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      route + '/restore', route + '/restore', baseUrl + '/api/v1/admin/projects',
    ]);
  });

  it('upgrades a previous signed tab once but never replays it after logout', async () => {
    sessionStorage.setItem('lp_dashboard_token', token);
    request.mockResolvedValueOnce(json({ user: null })).mockResolvedValueOnce(json(session))
      .mockResolvedValueOnce(json(projects)).mockResolvedValueOnce(json({ user: null }));
    expect((await restoreSession(options))?.user).toEqual(user);
    expect(sessionStorage.getItem('lp_dashboard_token')).toBeNull();
    signalSessionChange('logout');
    sessionStorage.setItem('lp_dashboard_token', token);
    expect(await restoreSession(options)).toBeNull();
    expect(sessionStorage.getItem('lp_dashboard_token')).toBeNull();
    expect(request.mock.calls.map(([url]) => url).filter(url => url === route)).toHaveLength(1);
  });

  it('keeps a new account when a tab still contains an older login', async () => {
    sessionStorage.setItem('lp_dashboard_token', token);
    request.mockResolvedValueOnce(json(session)).mockResolvedValueOnce(json(projects));
    expect((await restoreSession(options))?.user).toEqual(user);
    expect(sessionStorage.getItem('lp_dashboard_token')).toBeNull();
    expect(request.mock.calls.every(([, init]) => !new Headers(init?.headers).has('Authorization'))).toBe(true);
  });

  it('discards project metadata returned after a concurrent logout', async () => {
    request.mockResolvedValueOnce(json(session)).mockImplementationOnce(async () => {
      signalSessionChange('logout');
      return json(projects);
    });
    await expect(restoreSession(options)).rejects.toMatchObject({ status: 401 });
  });

  it('preserves sign-out on discovery errors, and distinguishes a denied project from expiry', async () => {
    request.mockResolvedValueOnce(json(session)).mockResolvedValueOnce(json({}, 503))
      .mockResolvedValueOnce(json({}, 403)).mockResolvedValueOnce(json({}, 401));
    const connection = await connectSession(options, token, user);
    expect(connection).toMatchObject({ projectsFailed: true, user });
    await expect(connection.client.listProjects()).rejects.toMatchObject({ status: 403 });
    expect(options.onExpired).not.toHaveBeenCalled();
    await expect(connection.client.listProjects()).rejects.toMatchObject({ status: 401 });
    expect(options.onExpired).toHaveBeenCalledOnce();
  });

  it('drops all projects in the revoked organization and keeps the other organization signed in', async () => {
    const allowed = { id: 'other', orgId: 'b' };
    const list = [{ id: 'target', orgId: 'a' }, allowed, { id: 'sibling', orgId: 'a' }];
    request.mockResolvedValueOnce(json(session)).mockResolvedValueOnce(json({ ok: true, projects: list }));
    const connected = await restoreSession(options);
    const updated = dropMembership(connected, 'target');
    expect(updated).toMatchObject({ user, projects: [allowed] });
    expect(updated?.client).toBe(connected?.client);
    expect(dropMembership(updated, 'target')).toBe(updated);
    expect(connected?.projects).toEqual(list);
  });

  it.each([true, false])('only invalidates a confirmed membership loss for the requested project (shared=%s)', async shared => {
    const onProjectAccessLost = vi.fn();
    const config = { ...options, shared, onProjectAccessLost };
    if (shared) request.mockResolvedValueOnce(json(session));
    request.mockResolvedValueOnce(json(projects));
    const { client } = await connectSession(config, token, user);
    const details = { code: 'PROJECT_MEMBERSHIP_REQUIRED', projectId: 'project' };
    request.mockResolvedValueOnce(json({ error: 'Insufficient role' }, 403))
      .mockResolvedValueOnce(json({ details }, 503))
      .mockResolvedValueOnce(json({ details: { ...details, projectId: 'another' } }, 403))
      .mockResolvedValueOnce(json({ details }, 403));
    for (const status of [403, 503, 403]) {
      await expect(client.getReleases('project')).rejects.toMatchObject({ status });
      expect(onProjectAccessLost).not.toHaveBeenCalled();
    }
    await expect(client.getReleaseAudit('project', 'prod')).rejects.toMatchObject({ status: 403, details });
    expect(onProjectAccessLost).toHaveBeenCalledExactlyOnceWith('project');
    expect(options.onExpired).not.toHaveBeenCalled();
  });

  it('never enrolls an admin token or mixes a bearer with a cookie on project reads', async () => {
    expect(() => new LingoPulseApiClient({ token, sessionUserId: user.id })).toThrow();
    request.mockResolvedValueOnce(json(projects)).mockResolvedValueOnce(json(projects));
    await connectSession(options, 'lp_admin_example', null);
    expect((await restoreSession(options))?.user).toBeNull();
    expect(localStorage.data.size).toBe(0);
    expect(request.mock.calls).toHaveLength(2);
    for (const [url, init] of request.mock.calls) {
      expect(url).toBe(baseUrl + '/api/v1/admin/projects');
      expect(init?.credentials).toBe('omit');
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer lp_admin_example');
    }
    clearTabSession();
    expect(sessionStorage.data.size).toBe(0);
  });

  it('retains only a validated Google target in the initiating tab and ignores unsolicited fragments', () => {
    const link = { project: '11111111-2222-4333-8444-555555555555', env: 'prod' as const,
      request: 'aaaa1111-2222-4333-8444-555555555555' };
    const hash = '#lp_token=' + token;
    expect(readLoginTarget('', hash).callback).toEqual({ error: 'failed' });
    expect(beginGoogleLogin(baseUrl, link)).toBe(true);
    expect(readLoginTarget('', hash)).toEqual({ link, callback: { token } });
    expect(readLoginTarget('', '#lp_auth_error=cancelled')).toEqual({ link, callback: { error: 'cancelled' } });
    expect(readLoginTarget(releaseSearch(link), '').link).toEqual(link);
    sessionStorage.setItem('lp_google_started', String(Date.now() - 16 * 60_000));
    expect(readLoginTarget('', hash).callback).toEqual({ error: 'failed' });
    forgetCallback();
    expect(readLoginTarget('', hash)).toEqual({ link: null, callback: { error: 'failed' } });
    expect(publicLanding('#json-qa')).toBe(true);
    expect(publicLanding('#playground')).toBe(true);
    expect(publicLanding(hash)).toBe(false);
  });

  it('can still display the sign-in screen when the webview blocks storage', async () => {
    vi.stubGlobal('sessionStorage', undefined);
    vi.stubGlobal('localStorage', undefined);
    expect(tabApiBase(baseUrl)).toBe(baseUrl);
    expect(beginGoogleLogin(baseUrl, null)).toBe(false);
    clearTabSession();
    request.mockResolvedValueOnce(json({ user: null }));
    expect(await restoreSession(options)).toBeNull();
  });
});

describe('open Slack review membership', () => {
  const client = new LingoPulseApiClient({ baseUrl, token });
  let page: EventTarget & { visibilityState: string };
  let browser: EventTarget;

  beforeEach(() => {
    vi.useFakeTimers();
    page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    browser = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
    vi.stubGlobal('document', page);
    vi.stubGlobal('window', browser);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('rechecks a continuously visible review, tolerates a transient error and stops on removal', async () => {
    const lost = vi.fn();
    request.mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json({ projects: [] }));
    watchReviewAccess(client, 'project', lost);
    expect(request).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(lost).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(lost).toHaveBeenCalledOnce();
    browser.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('replaces an unresponsive check and ignores its late response', async () => {
    const lost = vi.fn();
    let resolve!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }))
      .mockResolvedValueOnce(json({ projects: [] }));
    watchReviewAccess(client, 'project', lost);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(request.mock.calls[0]![1]!.signal?.aborted).toBe(true);
    expect(lost).toHaveBeenCalledOnce();
    resolve(json({ projects: [] }));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(lost).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('pauses when hidden and coalesces focus and visibility checks on return', async () => {
    const lost = vi.fn();
    request.mockResolvedValueOnce(json(projects)).mockResolvedValueOnce(json({ projects: [] }));
    const stop = watchReviewAccess(client, 'project', lost);
    page.visibilityState = 'hidden';
    page.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(request).not.toHaveBeenCalled();
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    browser.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(request).toHaveBeenCalledOnce();
    expect(lost).not.toHaveBeenCalled();
    browser.dispatchEvent(new Event('focus'));
    stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(request).toHaveBeenCalledTimes(2);
    expect(lost).not.toHaveBeenCalled();
  });
});
