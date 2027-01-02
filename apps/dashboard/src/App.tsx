import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CopyProvider } from '@lingopulse/react';
import { APP_COPY, uiError, useDashboardCopy } from './lib/dashboardMessages';
import type { EnvironmentName } from '@lingopulse/core';
import { ConnectPanel } from './components/ConnectPanel';
import { ExperimentsTab } from './components/ExperimentsTab';
import { experimentError } from './lib/experimentCopy';
import { GlossaryTab } from './components/GlossaryTab';
import { LandingView } from './components/LandingView';
import { LegalView, type LegalDocKind } from './components/LegalView';
import { OnboardingCoachmark } from './components/OnboardingCoachmark';
import { LinkedRelease } from './components/LinkedRelease';
import { releaseSearch, type ReleaseLink } from './lib/releaseLink';
import { ReleaseNote } from './components/ReleaseNote';
import { releaseAccess, RequestInfo } from './components/ReleaseApproval';
import { PublishReviewDialog, type ReleaseAction } from './components/PublishReviewDialog';
import { QaTab } from './components/QaTab';
import { ReleaseDiffPanel } from './components/ReleaseDiffPanel';
import { SettingsTab } from './components/SettingsTab';
import { StringsTab } from './components/StringsTab';
import { Badge, Banner, Button, ThemeToggle, UiLocaleSelect } from './components/ui';
import type { GoogleError } from './lib/loginCallback';
import { ReleaseAccessNotice } from './components/ReleaseAccessNotice';
import {
  beginGoogleLogin, clearTabSession, connectSession, dropMembership, forgetCallback, publicLanding, readLoginTarget,
  restoreErrorStatus, restoreSession, sessionChange, sharedApi, signalSessionChange, tabApiBase, watchReviewAccess, type DashboardSession,
} from './lib/dashboardSession';
import { AUTH_UI_COPY } from './lib/landingMessages';
import {
  detectInitialUiLocale,
  saveUiLocale,
  type UiLocale,
} from './lib/uiLocale';
import {
  deliveryUnconfirmed,
  LingoPulseApiClient,
  LingoPulseApiError,
  type ApiKeyRecord,
  type AuthUser,
  type ExperimentRecord,
  type GlossaryTermRecord,
  type OrgMemberRecord,
  type ProjectSummary,
  type PendingRequest,
  type QaIssueRecord,
  type ReleaseRecord,
  type StringItem,
} from './lib/api';

type Tab = 'strings' | 'qa' | 'experiments' | 'glossary' | 'settings';

const DEFAULT_API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

const NAV_ITEMS = ['strings', 'qa', 'experiments', 'glossary', 'settings'] as const;
const offlineNoopFetch: typeof fetch = async () => new Response(null, { status: 304 });

export function App() {
  const [uiLocale, setUiLocale] = useState<UiLocale>(() => detectInitialUiLocale());

  return (
    <CopyProvider
      project="lingopulse-landing"
      publishableKey="pk_live_dogfood"
      locale={uiLocale}
      defaultLocale="en"
      namespaces={['landing', 'dashboard']}
      fallback={APP_COPY}
      seenSampleRate={0}
      fetchImpl={offlineNoopFetch}
    >
      <AppContent uiLocale={uiLocale} setUiLocale={setUiLocale} />
    </CopyProvider>
  );
}

function AppContent({
  uiLocale,
  setUiLocale,
}: {
  uiLocale: UiLocale;
  setUiLocale: (locale: UiLocale) => void;
}) {
  const { locale, t } = useDashboardCopy();

  function handleSwitchUiLocale(next: UiLocale) {
    setUiLocale(next);
    saveUiLocale(next);
  }

  const [apiBaseUrl, setApiBaseUrl] = useState(() => tabApiBase(DEFAULT_API_BASE));
  const generation = useRef(0);
  const [session, setSession] = useState<DashboardSession | null>(null);
  const [sessionStatus, setSessionStatus] =
    useState<'checking' | 'restoreFailed' | 'restoreLimited' | 'logoutFailed' | 'cookieFailed' | null>('checking');
  const [initial, setInitial] = useState(() => readLoginTarget(window.location.search, window.location.hash));
  const [link, setLink] = useState(initial.link);
  const [showAuthScreen, setShowAuthScreen] = useState(!!link || !!initial.callback);
  const [legalDoc, setLegalDoc] = useState<LegalDocKind | null>(() => {
    const path = window.location.pathname;
    if (path === '/privacy') return 'privacy';
    if (path === '/terms') return 'terms';
    return null;
  });
  const [busy, setBusy] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState<boolean | null>(null);
  const [googleError, setGoogleError] = useState<GoogleError | null>(null);
  const connected = !!session;
  const projects = session?.projects ?? [];
  const currentUser = session?.user ?? null;
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [env, setEnv] = useState<EnvironmentName>('prod');
  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  const pageLanguage = legalDoc ? 'ko' : connected && (selectedProject || link) ? locale : uiLocale;
  useEffect(() => {
    document.documentElement.lang = pageLanguage;
  }, [pageLanguage]);

  // A new Slack tab only needs a session restore. Look up providers once
  // the sign-in form is actually needed, after the session check finishes.
  const needsProviders = showAuthScreen && !sessionStatus && !connected && !legalDoc && link !== 'invalid';
  useEffect(() => {
    if (!needsProviders) return;
    let cancelled = false;
    const probe = new LingoPulseApiClient({ token: '', baseUrl: apiBaseUrl });
    void probe.getAuthProviders().then(
      providers => { if (!cancelled) setGoogleEnabled(providers.google); },
      () => { if (!cancelled) setGoogleEnabled(false); }
    );
    return () => { cancelled = true; };
  }, [apiBaseUrl, needsProviders]);

  function leaveSession() {
    ++generation.current;
    clearTabSession();
    setSession(null);
    setApiBaseUrl(DEFAULT_API_BASE);
    setSelectedProjectId(null);
    setEnv('prod');
    setGoogleError(null);
    setShowAuthScreen(current => current || !publicLanding(window.location.hash));
    setBusy(false);
    setSessionStatus(null);
  }

  function sessionOptions(baseUrl: string, attempt: number) {
    return {
      baseUrl, shared: sharedApi(baseUrl, DEFAULT_API_BASE, window.location.origin),
      onExpired: () => { if (generation.current === attempt) leaveSession(); },
      onProjectAccessLost: (projectId: string) => {
        if (generation.current !== attempt) return;
        setSession(prev => dropMembership(prev, projectId));
        setSelectedProjectId(id => id === projectId ? null : id);
      },
    };
  }

  // Strip the fragment synchronously. Defer the exchange until after Strict
  // Mode's effect replay so a callback can only start one browser session.
  useEffect(() => {
    const { callback } = initial;
    forgetCallback();
    if (callback) {
      setInitial({ callback: null, link: null });
      const search = link && link !== 'invalid' ? releaseSearch(link) : window.location.search;
      window.history.replaceState(window.history.state, '', window.location.pathname + search);
      if ('error' in callback) setGoogleError(callback.error);
    }

    const attempt = ++generation.current;
    const options = sessionOptions(apiBaseUrl, attempt);
    let cancelled = false;
    async function restore() {
      if (cancelled) return;
      try {
        const connection = callback && 'token' in callback
          ? await connectSession(options, callback.token)
          : await restoreSession(options);
        if (cancelled || attempt !== generation.current) return;
        setSession(connection);
        setSessionStatus(null);
      } catch (error) {
        if (cancelled || attempt !== generation.current) return;
        if (error instanceof LingoPulseApiError && error.status === 401) {
          leaveSession();
          if (callback && 'token' in callback) setSessionStatus('cookieFailed');
        } else {
          setSessionStatus(restoreErrorStatus(error));
        }
      }
    }
    void Promise.resolve().then(restore);
    return () => { cancelled = true; };
  }, []);

  // A tab must never continue working as a different account. Invalidate
  // the old workspace on logout/login, including a page returned from bfcache.
  const expiresAt = session?.expiresAt;
  const version = session?.version;
  useEffect(() => {
    if (!expiresAt) return;
    const expiry = Date.parse(expiresAt);
    const timer = window.setTimeout(leaveSession, Math.max(0, expiry - Date.now()));
    const check = () => {
      if (Date.now() >= expiry || version !== sessionChange()) leaveSession();
    };
    check();
    window.addEventListener('storage', check);
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('storage', check);
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [expiresAt, version]);

  // Returning to a Slack review should not require a manual reload to notice revocation.
  // Only remove access confirmed missing by the server. Never restore a stale project list.
  useEffect(() => {
    if (!session?.user || !link || link === 'invalid' || !session.projects.some(p => p.id === link.project)) return;
    return watchReviewAccess(session.client, link.project, () => {
      setSession(prev => prev === session ? dropMembership(prev, link.project) : prev);
    });
  }, [session, link]);

  function handleGoogleLogin(nextBaseUrl: string) {
    const base = nextBaseUrl.replace(/\/$/, '');
    if (!beginGoogleLogin(base, link)) {
      setSessionStatus('cookieFailed');
      return;
    }
    const returnTo = `${window.location.origin}${window.location.pathname}`;
    window.location.href = `${base}/api/v1/auth/google?returnTo=${encodeURIComponent(returnTo)}`;
  }

  async function finalizeSession(nextToken: string, baseUrl: string, user: AuthUser | null) {
    const attempt = ++generation.current;
    const options = sessionOptions(baseUrl, attempt);
    try {
      const connection = await connectSession(options, nextToken, user);
      if (generation.current !== attempt) return;
      setApiBaseUrl(baseUrl);
      setSession(connection);
    } catch (error) {
      if (user && options.shared && error instanceof LingoPulseApiError && error.status === 401) {
        setSessionStatus('cookieFailed');
        return;
      }
      throw error;
    }
  }

  async function handleLogin(email: string, password: string, nextBaseUrl: string) {
    setBusy(true);
    try {
      const anonClient = new LingoPulseApiClient({ token: '', baseUrl: nextBaseUrl });
      const res = await anonClient.login({ email, password });
      await finalizeSession(res.token, nextBaseUrl, res.user);
    } finally {
      setBusy(false);
    }
  }

  async function handleSignup(
    email: string,
    password: string,
    name: string,
    nextBaseUrl: string
  ) {
    setBusy(true);
    try {
      const anonClient = new LingoPulseApiClient({ token: '', baseUrl: nextBaseUrl });
      const res = await anonClient.signup({ email, password, name: name || undefined });
      await finalizeSession(res.token, nextBaseUrl, res.user);
    } finally {
      setBusy(false);
    }
  }

  async function handleConnectAdminToken(nextToken: string, nextBaseUrl: string) {
    setBusy(true);
    try {
      await finalizeSession(nextToken, nextBaseUrl, null);
    } finally {
      setBusy(false);
    }
  }

  function closeLink() {
    setLink(null);
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }

  async function handleLogout() {
    if (session?.expiresAt) {
      setSessionStatus('checking');
      try {
        await session.client.endBrowserSession();
        signalSessionChange('logout');
      } catch (error) {
        // A different account has already replaced this one. Leave it intact.
        if (!(error instanceof LingoPulseApiError && error.status === 409)) {
          setSessionStatus('logoutFailed');
          return;
        }
      }
    }
    leaveSession();
  }

  async function handleBootstrap(input: {
    orgSlug: string;
    projectSlug: string;
    projectName: string;
    defaultLocale?: string;
    supportedLocales?: string[];
  }) {
    setBusy(true);
    try {
      if (!session) throw new Error('Sign in first');
      const res = await session.client.bootstrapProject(input);
      // The response includes the only copy of the keys. A second request
      // must not turn a successful creation into an apparent failure.
      setSession(prev => prev?.client === session.client
        ? { ...prev, projects: [res.project, ...prev.projects.filter(p => p.id !== res.project.id)] }
        : prev);
      return res;
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname;
      if (path === '/privacy') setLegalDoc('privacy');
      else if (path === '/terms') setLegalDoc('terms');
      else setLegalDoc(null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function navigateLegal(kind: LegalDocKind | null) {
    setLegalDoc(kind);
    const targetPath = kind ? `/${kind}` : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }

  if (legalDoc) {
    return (
      <LegalView
        kind={legalDoc}
        onBack={() => navigateLegal(null)}
        onSwitch={(next) => navigateLegal(next)}
      />
    );
  }

  const publicTool = !showAuthScreen && !link && publicLanding(window.location.hash);
  if (!publicTool && ((sessionStatus && (showAuthScreen || session || link)) || session?.projectsFailed)) {
    return (
      <main lang={locale} className="mx-auto max-w-lg space-y-4 px-4 py-10 text-ink">
        <h1 className="text-xl font-semibold">LingoPulse</h1>
        {sessionStatus === 'checking' ? (
          <p role="status">{t('session.checking')}</p>
        ) : (
          <>
            <p role="alert">{t(`session.${sessionStatus ?? 'projectsFailed'}`)}</p>
            <Button onClick={sessionStatus === 'logoutFailed' ? handleLogout : () => window.location.reload()}>
              {t('session.retry')}
            </Button>
            {session?.projectsFailed && !sessionStatus && (
              <Button variant="secondary" onClick={handleLogout}>{t('nav.logout')}</Button>
            )}
          </>
        )}
      </main>
    );
  }

  if (link === 'invalid' || (link && connected && !projects.some(project => project.id === link.project))) {
    return (
      <ReleaseAccessNotice invalid={link === 'invalid'} email={currentUser?.email} busy={busy}
        onExit={closeLink} onSwitchAccount={handleLogout} />
    );
  }

  if ((!connected && !showAuthScreen) || publicTool) {
    return (
      <LandingView
        locale={uiLocale}
        onSwitchLocale={handleSwitchUiLocale}
        onStartAuth={() => setShowAuthScreen(true)}
        onOpenLegal={(kind) => navigateLegal(kind)}
      />
    );
  }

  const project = link ? projects.find(p => p.id === link.project) : selectedProject;
  if (!connected || !project) {
    return (
      <div className="min-h-screen bg-canvas px-4 text-ink">
        {!connected && (
          <div className="mx-auto max-w-lg pt-6">
            <button
              type="button"
              onClick={() => {
                if (link) closeLink();
                setShowAuthScreen(false);
              }}
              className="cursor-pointer text-xs text-ink-muted hover:text-ink"
            >
              {AUTH_UI_COPY[uiLocale].backToLanding}
            </button>
          </div>
        )}
        <ConnectPanel
          releaseEnv={link?.env}
          uiLocale={uiLocale}
          onSwitchUiLocale={handleSwitchUiLocale}
          key={connected ? 'projects' : 'sign-in'}
          googleError={googleError}
          apiBaseUrl={apiBaseUrl}
          connected={connected}
          loading={busy}
          googleEnabled={googleEnabled}
          currentUser={currentUser}
          projects={projects}
          selectedProjectId={selectedProjectId}
          onLogin={handleLogin}
          onSignup={handleSignup}
          onGoogleLogin={handleGoogleLogin}
          onConnectAdminToken={handleConnectAdminToken}
          onLogout={handleLogout}
          onSelectProject={setSelectedProjectId}
          onBootstrap={handleBootstrap}
        />
      </div>
    );
  }

  return (
    <ProjectWorkspace
      key={link ? link.request : project.id}
      selectedProject={project}
      link={link}
      onExitLink={() => {
        if (!link) return;
        setSelectedProjectId(link.project);
        setEnv(link.env);
        closeLink();
      }}
      env={link?.env ?? env}
      setEnv={setEnv}
      currentUser={currentUser}
      client={session.client}
      onSwitch={() => setSelectedProjectId(null)}
      onLogout={handleLogout}
      onSwitchLocale={handleSwitchUiLocale}
      onUpdate={updated => setSession(prev => prev?.client === session.client
        ? { ...prev, projects: prev.projects.map(p => p.id === updated.id ? { ...p, ...updated } : p) }
        : prev)}
    />
  );
}

// Keep editor data and in-flight responses scoped to one open project.
function ProjectWorkspace({
  selectedProject, link, onExitLink, env, setEnv, currentUser, client, onSwitch, onLogout, onSwitchLocale, onUpdate,
}: {
  selectedProject: ProjectSummary;
  link: ReleaseLink | null;
  onExitLink: () => void;
  env: EnvironmentName;
  setEnv: (next: EnvironmentName) => void;
  currentUser: AuthUser | null;
  client: LingoPulseApiClient;
  onSwitch: () => void;
  onLogout: () => void;
  onSwitchLocale: (next: UiLocale) => void;
  onUpdate: (updated: ProjectSummary) => void;
}) {
  const { t, locale } = useDashboardCopy();
  const [dirty, setDirty] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [publishNote, setPublishNote] = useState('');
  const [comparedToken, setComparedToken] = useState<string>();
  const [review, setReview] = useState<{ comparedToken?: string } | null>(null);
  const [loaded, setLoaded] = useState<{
    env: EnvironmentName;
    revision: number;
    pending: PendingRequest | null | undefined;
  } | null>(null);
  const loadedEnv = loaded?.env;
  const latestRead = useRef(0);
  const [showGuide, setShowGuide] = useState(
    () => {
      try { return localStorage.getItem('lp_hide_onboarding') !== '1'; } catch { return true; }
    }
  );
  const [activeTab, setActiveTab] = useState<Tab>('strings');

  const [strings, setStrings] = useState<StringItem[]>([]);
  const [releases, setReleases] = useState<ReleaseRecord[]>([]);
  // Reads take their sequence when started. Mutations take it on success so older snapshots cannot replace them.
  const keySequence = useRef(0);
  const [keyList, setKeyList] = useState<{
    projectId: string;
    sequence: number;
    items: ApiKeyRecord[];
  }>({ projectId: selectedProject.id, sequence: 0, items: [] });
  const [glossary, setGlossary] = useState<GlossaryTermRecord[]>([]);
  const [qaIssues, setQaIssues] = useState<QaIssueRecord[]>([]);
  const [experiments, setExperiments] = useState<ExperimentRecord[]>([]);
  const [members, setMembers] = useState<OrgMemberRecord[]>([]);
  const [projectBusy, setBusy] = useState(false);
  // A concurrent environment refresh must not re-enable issuance before the key arrives.
  const [keyBusy, setKeyBusy] = useState(false);
  const busy = projectBusy || keyBusy;
  const [banner, setBanner] = useState<
    { kind: 'ok' | 'err'; text: string } | { kind: 'err'; loadError: unknown } | null
  >(null);

  const activeRelease = useMemo(
    () => releases.find((r) => r.isActive) ?? null,
    [releases]
  );

  const qaErrorCount = useMemo(
    () =>
      qaIssues.length +
      strings.reduce(
        (sum, item) =>
          sum +
          Object.values(item.qa.findings ?? {}).reduce((inner, list) => inner + list.length, 0),
        0
      ),
    [strings, qaIssues]
  );

  const refreshProjectData = useCallback(
    async (projectId: string, targetEnv: EnvironmentName) => {
      const sequence = ++keySequence.current;
      const read = ++latestRead.current;
      setBusy(true);
      try {
        const [s, r, k, g, q, exps, mems, pending] = await Promise.all([
          link ? [] : client.getStrings(projectId),
          client.getReleases(projectId, targetEnv),
          link ? [] : client.listKeys(projectId),
          link ? [] : client.listGlossary(projectId),
          link ? [] : client.listQaIssues(projectId, 'open'),
          link ? [] : client.listExperiments(projectId, targetEnv),
          client.listMembers(projectId),
          // Keep editing available on failure, but never infer a clear queue.
          client.getPendingRequest(projectId, targetEnv).catch(() => undefined),
        ]);
        if (read !== latestRead.current) return false;
        setStrings(s);
        setReleases(r);
        setKeyList((list) => list?.projectId === projectId && sequence > list.sequence
          ? { projectId, sequence, items: k }
          : list
        );
        setGlossary(g);
        setQaIssues(q);
        setExperiments(exps);
        setMembers(mems);
        setLoaded({ env: targetEnv, revision: read, pending });
        setBanner((current) => current && 'loadError' in current ? null : current);
        return true;
      } catch (err) {
        if (read !== latestRead.current) return false;
        setLoaded(null);
        // Localize at render time. Changing language must not refetch the entire project.
        setBanner({ kind: 'err', loadError: err });
        return false;
      } finally {
        if (read === latestRead.current) setBusy(false);
      }
    },
    [client, link]
  );

  useEffect(() => {
    void refreshProjectData(selectedProject.id, env);
  }, [selectedProject.id, env, refreshProjectData]);

  const pending = loaded?.env === env ? loaded.pending : undefined;
  const role = currentUser ? members.find(m => m.userId === currentUser.id)?.role : 'token';
  const access = releaseAccess(role, currentUser?.id, pending);
  const mode = access.request ? 'request' : access.decide ? 'approval' : 'prod';
  const publishHint = dirty ? t('app.unsaved')
    : loadedEnv === env && !pending && !strings.length && !releases.length ? t('app.emptyProject') : null;
  const canPublish = !busy && loadedEnv === env && !publishHint && (access.direct || access.request || access.decide);

  async function handleRelease(command: ReleaseAction) {
    if (!canPublish) return;
    if (link && (pending?.id !== link.request || !access.decide)) return;
    setBusy(true);
    setBanner(null);
    try {
      let message: string;
      if (command.action === 'request') {
        if (!access.request) return;
        await client.requestRelease(selectedProject.id, env, command.reviewToken, command.notes);
        message = t('approval.sent', { env });
      } else if (command.action === 'reject') {
        if (!access.decide || pending?.id !== command.requestId) return;
        await client.rejectRelease(selectedProject.id, command.requestId, command.notes);
        message = t('approval.rejected', { env });
      } else {
        const { input } = command;
        if (input.env !== env || (input.requestId
          ? !access.decide || pending?.id !== input.requestId || pending.stale
          : !access.direct)) return;
        const res = await client.publishRelease(selectedProject.id, input);
        message = t('app.published', { env, version: res.manifest.releaseVersion });
      }
      setPublishNote('');
      setReview(null);
      setComparedToken(undefined);
      setBanner({ kind: 'ok', text: message });
      await refreshProjectData(selectedProject.id, env);
    } catch (err) {
      const conflict = err instanceof LingoPulseApiError && err.status === 409 && !deliveryUnconfirmed(err);
      const direct = command.action === 'publish' && !command.input.requestId;
      if (conflict && direct && env === 'prod' && (err.details as { code?: string })?.code !== 'REQUEST_PENDING') {
        return 'stale' as const;
      }
      setReview(null);
      setComparedToken(undefined);
      setBanner({
        kind: 'err',
        text: deliveryUnconfirmed(err) ? t('audit.delivery')
          : conflict ? t('approval.changed')
          : err instanceof LingoPulseApiError && err.status === 422 ? experimentError(err, t) ?? t('app.blocked')
          : uiError(err, locale, t(direct ? 'app.publishFailed' : 'approval.failed')),
      });
      // A decision may have reached the server. Refresh only, never replay.
      await refreshProjectData(selectedProject.id, env);
    } finally {
      setBusy(false);
    }
  }

  const notice = banner && (
    <Banner kind={banner.kind}>
      {'loadError' in banner
        ? uiError(banner.loadError, locale, t('app.loadFailed'))
        : banner.text}
    </Banner>
  );

  if (link) {
    return (
      <LinkedRelease
        email={currentUser?.email}
        link={link} client={client} project={selectedProject} pending={pending} revision={loaded?.revision ?? 0}
        activeVersion={activeRelease?.versionNumber ?? null} busy={busy} banner={notice} canDecide={access.decide}
        onConfirm={handleRelease} onRefresh={() => void refreshProjectData(selectedProject.id, env)}
        onExit={onExitLink} onLogout={onLogout}
      />
    );
  }

  return (
    <div className="flex min-h-screen flex-col lg:flex-row bg-canvas text-ink">
      <aside className="flex w-full lg:w-64 shrink-0 flex-col justify-between border-r border-line bg-surface p-4">
        <div>
          <div className="mb-5 flex items-start justify-between [overflow-wrap:anywhere]">
            <div>
              <div className="flex items-center gap-2">
                <div className="flex h-6 w-6 items-center justify-center rounded-md bg-brand text-[10px] font-bold text-white">
                  LP
                </div>
                <span className="text-base font-bold tracking-tight text-ink">LingoPulse</span>
              </div>
              <div className="mt-2 text-xs font-medium text-ink">{selectedProject.name}</div>
              <div className="font-mono text-[11px] text-ink-faint">
                {selectedProject.slug} · {env} ·{' '}
                {activeRelease ? `v${activeRelease.versionNumber}` : t('app.unpublished')}
              </div>
            </div>
          </div>

          <div className="mb-4 flex gap-1 rounded-lg border border-line bg-elevated p-1 text-xs">
            {(['dev', 'staging', 'prod'] as const).map((eName) => (
              <button
                key={eName}
                type="button"
                disabled={projectBusy}
                onClick={() => {
                  if (eName === env) return;
                  setPublishNote('');
                  setComparedToken(undefined);
                  setReview(null);
                  setReleases([]);
                  setExperiments([]);
                  setBanner(null);
                  setEnv(eName);
                }}
                aria-pressed={env === eName}
                className={`flex-1 rounded-md py-1 font-medium transition cursor-pointer ${
                  env === eName
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {eName}
              </button>
            ))}
          </div>

          <nav aria-label={t('app.navigation')} className="flex flex-wrap gap-1 lg:block lg:space-y-1">
            {NAV_ITEMS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setActiveTab(item)}
                aria-current={activeTab === item ? 'page' : undefined}
                className={`flex lg:w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition ${
                  activeTab === item
                    ? 'bg-brand-soft font-medium text-brand'
                    : 'text-ink-muted hover:bg-elevated hover:text-ink'
                }`}
              >
                <span>{t(`nav.${item}`)}</span>
                {item === 'qa' && qaErrorCount > 0 && (
                  <Badge tone="danger">{qaErrorCount}</Badge>
                )}
              </button>
            ))}
          </nav>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:block lg:space-y-2.5 border-t border-line pt-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-ink-faint">{t('nav.language')}</span>
            <UiLocaleSelect value={locale} dashboard onChange={(next) => {
              setBanner(current => current && 'loadError' in current ? current : null);
              onSwitchLocale(next);
            }} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-ink-faint">{t('nav.theme')}</span>
            <ThemeToggle compact locale={locale} />
          </div>
          {currentUser && (
            <div className="truncate px-1 text-[11px] text-ink-muted">
              {currentUser.name} ({currentUser.email})
            </div>
          )}
          <Button
            variant="secondary"
            size="xs"
            className="w-full"
            onClick={() => {
              try { localStorage.removeItem('lp_hide_onboarding'); } catch {}
              setShowGuide(true);
            }}
          >
            {t('app.guide')}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="w-full"
            onClick={onSwitch}
          >
            {t('nav.switch')}
          </Button>
          <Button variant="danger" size="xs" className="w-full" onClick={onLogout}>
            {t('nav.logout')}
          </Button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 p-4 sm:p-8">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-line pb-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">
              {t(`nav.${activeTab}`)}
            </h1>
            <p className="mt-1 text-xs text-ink-muted">
              Neon PostgreSQL · Cloudflare R2 Edge CDN · Hono Workers API
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void refreshProjectData(selectedProject.id, env)}
            >
              {t('app.refresh')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              aria-expanded={showDiff}
              aria-controls="release-diff"
              disabled={!showDiff && (projectBusy || loadedEnv !== env)}
              onClick={() => setShowDiff(open => !open)}
            >
              {t('diff.toggle')}
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none"
                className={showDiff ? 'rotate-180' : ''}>
                <path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </Button>
            {(access.direct || access.request || access.decide) && (
              <Button
                id={access.request ? 'request-release' : access.decide ? 'review-request' : 'publish-release'}
                size="sm"
                disabled={!canPublish}
                aria-describedby={publishHint ? 'publish-hint' : pending ? 'pending-request' : undefined}
                aria-haspopup={!access.direct || env === 'prod' ? 'dialog' : undefined}
                onClick={() => {
                  if (!access.direct || env === 'prod') setReview({ comparedToken });
                  else void handleRelease({ action: 'publish', input: { env, notes: publishNote.trim() || undefined } });
                }}
              >
                {access.decide ? t('approval.review')
                  : access.request ? t(pending ? 'approval.resubmit' : 'approval.request', { env })
                  : t('app.publish', { env })}
              </Button>
            )}
          </div>
          {loadedEnv === env && pending === undefined && (
            <p className="w-full text-sm text-danger" role="alert">{t('approval.unavailable')}</p>
          )}
          {pending && (
            <div id="pending-request" className="w-full min-w-0" data-stale={pending.stale}>
              <RequestInfo request={pending} env={env} />
            </div>
          )}
          {access.direct && env !== 'prod' && (
            <details id="publish-note-options" key={env} className="w-full">
              <summary className="ml-auto w-fit cursor-pointer text-xs font-medium text-brand">
                {t(publishNote.trim() ? 'audit.edit' : 'audit.add')}
              </summary>
              <div className="ml-auto mt-2 max-w-lg">
                <ReleaseNote id="publish-notes" value={publishNote} onChange={setPublishNote} disabled={busy} />
              </div>
            </details>
          )}
          {publishHint && (
            <p id="publish-hint" role="status" className="w-full text-sm text-ink-muted">
              {publishHint}
            </p>
          )}
        </header>

        {review && pending !== undefined && (
          <PublishReviewDialog
            reviewerEmail={currentUser?.email}
            env={env}
            mode={mode}
            pending={pending}
            client={client}
            project={selectedProject}
            comparedToken={review.comparedToken}
            activeVersion={activeRelease?.versionNumber ?? null}
            busy={busy}
            canPublish={canPublish}
            onDismiss={refresh => {
              setReview(null);
              if (refresh) {
                setComparedToken(undefined);
                void refreshProjectData(selectedProject.id, env);
              }
            }}
            onConfirm={handleRelease}
          />
        )}

        {notice && <div className="mb-5">{notice}</div>}

        <div id="release-diff" hidden={!showDiff}>
          {showDiff && loaded?.env === env && (
            <ReleaseDiffPanel
              key={loaded.revision}
              onCompared={setComparedToken}
              client={client}
              projectId={selectedProject.id}
              env={env}
              activeVersion={activeRelease?.versionNumber ?? null}
              onRefresh={() => void refreshProjectData(selectedProject.id, env)}
              busy={projectBusy}
            />
          )}
        </div>

        {showGuide && (
          <OnboardingCoachmark
            hasStrings={strings.length > 0}
            hasReleases={releases.length > 0}
            hasGlossary={glossary.length > 0}
            hasExperiments={experiments.length > 0}
            onNavigate={(tab) => setActiveTab(tab)}
            onDismiss={() => {
              try { localStorage.setItem('lp_hide_onboarding', '1'); } catch {}
              setShowGuide(false);
            }}
          />
        )}

        <div hidden={activeTab !== 'strings'}>
          <StringsTab
            onDirtyChange={setDirty}
            locales={selectedProject.supportedLocales}
            items={strings}
            busy={busy}
            onSaveString={async (input) => {
              setBusy(true);
              try {
                await client.upsertString(selectedProject.id, input);
                setBanner({ kind: 'ok', text: t('app.saved', { key: `${input.namespace}:${input.key}` }) });
                return await refreshProjectData(selectedProject.id, env);
              } catch (err) {
                setBanner({
                  kind: 'err',
                  text: uiError(err, locale, t('app.saveFailed')),
                });
                return false;
              } finally {
                setBusy(false);
              }
            }}
            onArchiveString={async (keyId) => {
              setBusy(true);
              try {
                await client.archiveString(selectedProject.id, keyId);
                setBanner({ kind: 'ok', text: t('app.archived') });
                await refreshProjectData(selectedProject.id, env);
              } finally {
                setBusy(false);
              }
            }}
            onImportJson={async (input) => {
              setBusy(true);
              try {
                const res = await client.importJson(selectedProject.id, input);
                setBanner({
                  kind: 'ok',
                  text: t('app.imported', { locale: input.locale, namespace: input.namespace, count: res.imported }),
                });
                await refreshProjectData(selectedProject.id, env);
              } finally {
                setBusy(false);
              }
            }}
            onSeedSample={async () => {
              setBusy(true);
              try {
                const res = await client.seedSampleStrings(selectedProject.id);
                setBanner({
                  kind: 'ok',
                  text: t('app.seeded', { count: res.seededCount }),
                });
                await refreshProjectData(selectedProject.id, env);
              } finally {
                setBusy(false);
              }
            }}
          />
        </div>

        {activeTab === 'qa' && (
          <QaTab
            items={strings}
            locales={selectedProject.supportedLocales}
            persistedIssues={qaIssues}
            busy={busy}
            onLaunchInContext={async (targetUrl) => {
              setBusy(true);
              try {
                const parsed = new URL(targetUrl);
                const session = await client.createEditSession(selectedProject.id, {
                  allowedOrigin: parsed.origin,
                });
                parsed.searchParams.set('lp_edit_token', session.token);
                window.open(parsed.toString(), '_blank', 'noopener,noreferrer');
                setBanner({
                  kind: 'ok',
                  text: t('app.session', { time: new Date(session.expiresAt).toLocaleTimeString(locale) }),
                });
              } catch (err) {
                setBanner({
                  kind: 'err',
                  text: uiError(err, locale, t('app.sessionFailed')),
                });
              } finally {
                setBusy(false);
              }
            }}
            onUpdateIssueStatus={async (issueId, status) => {
              setBusy(true);
              try {
                await client.updateQaIssueStatus(selectedProject.id, issueId, status);
                setBanner({
                  kind: 'ok',
                  text: status === 'resolved' ? t('app.resolved') : t('app.ignored'),
                });
                await refreshProjectData(selectedProject.id, env);
              } finally {
                setBusy(false);
              }
            }}
          />
        )}

        {activeTab === 'experiments' && (
          <ExperimentsTab
            key={env}
            env={env}
            defaultLocale={selectedProject.defaultLocale}
            locales={selectedProject.supportedLocales}
            strings={strings}
            experiments={experiments}
            busy={busy}
            onCreate={async (input) => {
              setBusy(true);
              try {
                await client.createExperiment(selectedProject.id, input);
                setBanner({ kind: 'ok', text: t('app.created', { name: input.name }) });
                await refreshProjectData(selectedProject.id, env);
                return true;
              } catch (err) {
                setBanner({ kind: 'err', text: experimentError(err, t) ?? uiError(err, locale, t('exp.failed')) });
                return false;
              } finally {
                setBusy(false);
              }
            }}
            onStatusChange={async (expId, status) => {
              setBusy(true);
              try {
                await client.updateExperimentStatus(selectedProject.id, expId, status);
                setBanner({
                  kind: 'ok',
                  text: t('app.status', { status, env }),
                });
                await refreshProjectData(selectedProject.id, env);
              } catch (err) {
                setBanner({ kind: 'err', text: experimentError(err, t) ?? uiError(err, locale, t('exp.failed')) });
              } finally {
                setBusy(false);
              }
            }}
            onPromote={async (expId, variantKey) => {
              setBusy(true);
              try {
                await client.promoteExperimentWinner(selectedProject.id, expId, variantKey);
                setBanner({
                  kind: 'ok',
                  text: t('app.promoted', { key: variantKey, env }),
                });
                await refreshProjectData(selectedProject.id, env);
              } catch (err) {
                setBanner({ kind: 'err', text: experimentError(err, t) ?? uiError(err, locale, t('exp.failed')) });
              } finally {
                setBusy(false);
              }
            }}
          />
        )}

        {activeTab === 'glossary' && (
          <GlossaryTab
            locales={selectedProject.supportedLocales}
            defaultLocale={selectedProject.defaultLocale}
            terms={glossary}
            busy={busy}
            onCreateTerm={async (input) => {
              setBusy(true);
              try {
                await client.createGlossaryTerm(selectedProject.id, input);
                setBanner({ kind: 'ok', text: t('app.termAdded', { term: input.sourceTerm }) });
                await refreshProjectData(selectedProject.id, env);
              } finally {
                setBusy(false);
              }
            }}
            onDeleteTerm={async (termId) => {
              setBusy(true);
              try {
                await client.deleteGlossaryTerm(selectedProject.id, termId);
                setBanner({ kind: 'ok', text: t('app.termRemoved') });
                await refreshProjectData(selectedProject.id, env);
              } finally {
                setBusy(false);
              }
            }}
            onAiTranslate={async (input) => {
              setBusy(true);
              try {
                const res = await client.aiTranslate(selectedProject.id, input);
                if (!input.dryRun && res.translatedCount > 0) {
                  await refreshProjectData(selectedProject.id, env);
                }
                return res;
              } finally {
                setBusy(false);
              }
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsTab
            key={selectedProject.id}
            project={selectedProject}
            env={env}
            client={client}
            revision={loadedEnv === env ? loaded?.revision ?? 0 : 0}
            releases={loadedEnv === env ? releases : []}
            canRollback={access.canManage}
            canManage={access.canManage}
            slackRole={role === 'owner' || role === 'admin' ? role : undefined}
            onRefresh={() => { void refreshProjectData(selectedProject.id, env); }}
            keys={keyList?.projectId === selectedProject.id ? keyList.items : []}
            members={members}
            busy={busy}
            onRollback={async (releaseId, reviewToken, notes) => {
              setBusy(true);
              setBanner(null);
              try {
                const res = await client.rollbackRelease(selectedProject.id, releaseId, reviewToken, notes);
                setComparedToken(undefined);
                setBanner({ kind: 'ok', text: t('app.rolledBack', { version: res.rolledBackTo }) });
                await refreshProjectData(selectedProject.id, env);
              } finally {
                setBusy(false);
              }
            }}
            onCreateKey={async (input) => {
              setKeyBusy(true);
              try {
                const { key, rawKey } = await client.createKey(selectedProject.id, input);
                // Keep only key metadata in project state. A late response can belong to a previous project.
                const record = { ...key, environmentId: null, lastUsedAt: null };
                const sequence = ++keySequence.current;
                setKeyList((list) => list?.projectId === selectedProject.id
                  ? { ...list, sequence, items: [record, ...list.items.filter((item) => item.id !== key.id)] }
                  : list
                );
                return { id: key.id, rawKey };
              } finally {
                setKeyBusy(false);
              }
            }}
            onRevokeKey={async (keyId) => {
              setKeyBusy(true);
              try {
                await client.revokeKey(selectedProject.id, keyId);
                const sequence = ++keySequence.current;
                setKeyList((list) => list?.projectId === selectedProject.id
                  ? { ...list, sequence, items: list.items.filter((item) => item.id !== keyId) }
                  : list
                );
              } finally {
                setKeyBusy(false);
              }
            }}
            onInviteMember={async (input) => {
              setBusy(true);
              try {
                const res = await client.inviteMember(selectedProject.id, input);
                setBanner({
                  kind: 'ok',
                  text: res.pendingSignup
                    ? t('app.invited', { email: input.email })
                    : t('app.added', { email: input.email }),
                });
                await refreshProjectData(selectedProject.id, env);
                return { pendingSignup: res.pendingSignup };
              } finally {
                setBusy(false);
              }
            }}
            onUpdateMemberRole={async (memberId, role) => {
              setBusy(true);
              try {
                await client.updateMemberRole(selectedProject.id, memberId, role);
                setBanner({ kind: 'ok', text: t('app.role', { role }) });
                await refreshProjectData(selectedProject.id, env);
              } finally {
                setBusy(false);
              }
            }}
            onRemoveMember={async (memberId) => {
              setBusy(true);
              try {
                await client.removeMember(selectedProject.id, memberId);
                setBanner({ kind: 'ok', text: t('app.removed') });
                await refreshProjectData(selectedProject.id, env);
              } finally {
                setBusy(false);
              }
            }}
            onUpdateProject={async (input) => {
              setBusy(true);
              try {
                const updated = await client.updateProject(selectedProject.id, input);
                onUpdate(updated);
                const msg = input.slackWebhookUrl !== undefined
                  ? t(input.slackWebhookUrl ? 'app.slackSaved' : 'app.slackDisconnected')
                  : t('app.localesUpdated', { locales: updated.supportedLocales.join(', ') });
                setBanner({ kind: 'ok', text: msg });
                await refreshProjectData(selectedProject.id, env);
              } catch (err) {
                setBanner({
                  kind: 'err',
                  text: uiError(err, locale, t('app.projectFailed')),
                });
              } finally {
                setBusy(false);
              }
            }}
            onTestSlackWebhook={async () => {
              setBusy(true);
              try {
                await client.testSlackWebhook(selectedProject.id);
                setBanner({
                  kind: 'ok',
                  text: t('app.slackSent'),
                });
              } catch (err) {
                setBanner({
                  kind: 'err',
                  text: uiError(err, locale, t('app.slackFailed')),
                });
              } finally {
                setBusy(false);
              }
            }}
          />
        )}
      </main>
    </div>
  );
}
