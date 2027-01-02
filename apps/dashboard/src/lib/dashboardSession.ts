import { LingoPulseApiClient, LingoPulseApiError, type AuthUser, type BrowserSession } from './api';
import { loginCallback } from './loginCallback';
import { parseReleaseLink, releaseSearch, type ReleaseLink } from './releaseLink';

const TAB_TOKEN = 'lp_dashboard_token';
const TAB_BASE = 'lp_dashboard_base_url';
const GOOGLE_RELEASE = 'lp_google_release_target';
const GOOGLE_STARTED = 'lp_google_started';
const SESSION_CHANGE = 'lp_dashboard_session_change';

function tabValue(key: string) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

function removeTabValue(key: string) {
  try { sessionStorage.removeItem(key); } catch {}
}

export function publicLanding(hash: string) {
  return ['#json-qa', '#playground', '#features', '#quickstart', '#pricing'].includes(hash);
}

export function tabApiBase(defaultBase: string) {
  return tabValue(TAB_BASE) ?? defaultBase;
}

// Only the configured HTTPS API can use the shared dashboard session.
// A custom endpoint, local dev or the admin fallback stays in this tab.
export function sharedApi(base: string, defaultBase: string, dashboardOrigin: string) {
  if (!dashboardOrigin.startsWith('https://') || !defaultBase.startsWith('https://')) return false;
  return base.replace(/\/$/, '') === defaultBase.replace(/\/$/, '') &&
    new URL(defaultBase).origin !== dashboardOrigin;
}

export function restoreErrorStatus(error: unknown) {
  return error instanceof LingoPulseApiError && error.status === 429 &&
    (error.details as { code?: string } | null)?.code === 'SESSION_RESTORE_LIMITED'
    ? 'restoreLimited' : 'restoreFailed';
}

export function sessionChange() {
  try { return localStorage.getItem(SESSION_CHANGE); } catch { return null; }
}

export function signalSessionChange(action: 'login' | 'logout') {
  // This value is only an invalidation hint. It contains no identity or credential.
  try { localStorage.setItem(SESSION_CHANGE, action + ':' + crypto.randomUUID()); } catch {}
}

export function beginGoogleLogin(base: string, link: ReleaseLink | 'invalid' | null) {
  try {
    sessionStorage.setItem(TAB_BASE, base);
    if (link && link !== 'invalid') sessionStorage.setItem(GOOGLE_RELEASE, releaseSearch(link));
    else removeTabValue(GOOGLE_RELEASE);
    sessionStorage.setItem(GOOGLE_STARTED, String(Date.now()));
    return true;
  } catch {
    forgetCallback();
    return false;
  }
}

export function readLoginTarget(search: string, hash: string) {
  const callback = loginCallback(hash);
  const target = parseReleaseLink(search);
  if (!callback) return { link: target, callback: null };
  // An unsolicited fragment must never replace the browser's signed-in account.
  const started = tabValue(GOOGLE_STARTED);
  const age = Date.now() - Number(started);
  if (!started || age < 0 || age > 15 * 60_000 || !Number.isFinite(age)) {
    return { link: target, callback: { error: 'failed' as const } };
  }
  const link = target ?? parseReleaseLink(tabValue(GOOGLE_RELEASE) ?? '');
  return { link, callback };
}

export function forgetCallback() {
  removeTabValue(GOOGLE_STARTED);
  removeTabValue(GOOGLE_RELEASE);
}

export function clearTabSession() {
  removeTabValue(TAB_TOKEN);
  removeTabValue(TAB_BASE);
  forgetCallback();
}

type SessionOptions = {
  baseUrl: string;
  shared: boolean;
  onExpired: () => void;
  onProjectAccessLost?: (projectId: string) => void;
};

async function browserConnection(options: SessionOptions, session: BrowserSession, version: string | null) {
  const { user, expiresAt } = session;
  const config = { baseUrl: options.baseUrl, token: '', sessionUserId: user.id };
  // Project discovery can fail after the server has already set the cookie.
  // Keep sign-out available and never present a network failure as missing access.
  const projects = await new LingoPulseApiClient(config).listProjects().catch(error => {
    if (error instanceof LingoPulseApiError && error.status === 401) throw error;
    return null;
  });
  ensureUnchanged(version);
  const client = new LingoPulseApiClient({
    ...config, onSessionExpired: options.onExpired, onProjectAccessLost: options.onProjectAccessLost,
  });
  return { client, user, expiresAt, projects: projects ?? [], projectsFailed: !projects, version };
}

async function tabConnection(options: SessionOptions, token: string, user?: AuthUser | null) {
  const { baseUrl, onProjectAccessLost } = options;
  const client = new LingoPulseApiClient({ baseUrl, token, onProjectAccessLost });
  const identity = user ?? (token.startsWith('lp_sess_') ? await client.me() : null);
  const projects = await client.listProjects();
  return { client, user: identity, expiresAt: null, projects, projectsFailed: false, version: null };
}

function ensureUnchanged(version: string | null) {
  if (version !== sessionChange()) throw new LingoPulseApiError('Session changed', 401);
}

// Google and password sign-in converge here. Never persist a shared user's
// bearer in Web Storage or hand a bootstrap token to the cookie endpoint.
export async function connectSession(options: SessionOptions, token: string, user?: AuthUser | null) {
  const { baseUrl, shared } = options;
  if (shared && token.startsWith('lp_sess_')) {
    const auth = new LingoPulseApiClient({ baseUrl, token });
    const session = await auth.startBrowserSession();
    clearTabSession();
    signalSessionChange('login');
    return browserConnection(options, session, sessionChange());
  }
  const connection = await tabConnection(options, token, user);
  try {
    sessionStorage.setItem(TAB_BASE, baseUrl);
    sessionStorage.setItem(TAB_TOKEN, token);
  } catch { clearTabSession(); }
  return connection;
}

export async function restoreSession(options: SessionOptions) {
  const { baseUrl, shared } = options;
  const saved = tabValue(TAB_TOKEN);
  if (saved && (!shared || !saved.startsWith('lp_sess_'))) {
    try {
      return await tabConnection(options, saved);
    } catch (error) {
      if (error instanceof LingoPulseApiError && error.status === 401) clearTabSession();
      throw error;
    }
  }
  if (!shared) return null;

  const auth = new LingoPulseApiClient({ baseUrl, token: '' });
  const version = sessionChange();
  const session = await auth.restoreBrowserSession();
  ensureUnchanged(version);
  // Upgrade a pre-cookie tab once. Never resurrect an old tab after logout
  // or overwrite a newer browser identity with the tab's previous account.
  if (saved) {
    removeTabValue(TAB_TOKEN);
    if (!session && !sessionChange()) return connectSession(options, saved);
  }
  return session ? browserConnection(options, session, version) : null;
}

export type DashboardSession = Awaited<ReturnType<typeof connectSession>>;

// Access comes from one organization membership, including sibling projects.
export function dropMembership(session: DashboardSession | null, projectId: string) {
  if (!session) return null;
  const revoked = session.projects.find(p => p.id === projectId);
  if (!revoked) return session;
  const projects = session.projects.filter(p =>
    p.id !== projectId && (!revoked.orgId || p.orgId !== revoked.orgId)
  );
  return { ...session, projects };
}

// Focus and visibility events may coincide, or both be missed by an embedded
// browser. Check only an open review, never refresh the editor or its drafts.
export function watchReviewAccess(client: LingoPulseApiClient, projectId: string, onLost: () => void) {
  let timer: number | undefined;
  let pending: AbortController | undefined;

  function reset() {
    window.clearTimeout(timer);
    pending?.abort();
    pending = undefined;
  }

  function schedule() {
    if (document.visibilityState === 'visible') {
      timer = window.setTimeout(check, 30_000);
    }
  }

  async function check() {
    reset();
    if (document.visibilityState !== 'visible') return;
    // Even a stalled request must not prevent the next check.
    schedule();
    const read = new AbortController();
    pending = read;
    const projects = await client.listProjects(read.signal).catch(() => null);
    if (read.signal.aborted) return;
    pending = undefined;
    if (projects && !projects.some(p => p.id === projectId)) {
      stop();
      onLost();
    }
  }

  function onFocus() {
    if (!pending) void check();
  }

  function stop() {
    reset();
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('focus', onFocus);
  }

  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', onFocus);
  schedule();
  return stop;
}
