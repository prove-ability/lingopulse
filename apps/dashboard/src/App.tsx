import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CopyProvider } from '@lingopulse/react';
import { APP_COPY, uiError, useDashboardCopy } from './lib/dashboardMessages';
import type { EnvironmentName } from '@lingopulse/core';
import { ConnectPanel } from './components/ConnectPanel';
import { ExperimentsTab } from './components/ExperimentsTab';
import { GlossaryTab } from './components/GlossaryTab';
import { LandingView } from './components/LandingView';
import { LegalView, type LegalDocKind } from './components/LegalView';
import { OnboardingCoachmark } from './components/OnboardingCoachmark';
import { QaTab } from './components/QaTab';
import { SettingsTab } from './components/SettingsTab';
import { StringsTab } from './components/StringsTab';
import { Badge, Banner, Button, ThemeToggle, UiLocaleSelect } from './components/ui';
import { AUTH_UI_COPY } from './lib/landingMessages';
import {
  detectInitialUiLocale,
  saveUiLocale,
  type UiLocale,
} from './lib/uiLocale';
import {
  LingoPulseApiClient,
  LingoPulseApiError,
  type ApiKeyRecord,
  type AuthUser,
  type ExperimentRecord,
  type GlossaryTermRecord,
  type OrgMemberRecord,
  type ProjectSummary,
  type QaIssueRecord,
  type ReleaseRecord,
  type StringItem,
} from './lib/api';

type Tab = 'strings' | 'qa' | 'experiments' | 'glossary' | 'settings';

const SESSION_TOKEN_KEY = 'lp_dashboard_token';
const SESSION_BASE_KEY = 'lp_dashboard_base_url';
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
  const { t, locale } = useDashboardCopy();

  function handleSwitchUiLocale(next: UiLocale) {
    setUiLocale(next);
    setBanner((current) => current && 'loadError' in current ? current : null);
    saveUiLocale(next);
  }

  const [token, setToken] = useState<string>(
    () => sessionStorage.getItem(SESSION_TOKEN_KEY) ?? ''
  );
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(
    () => sessionStorage.getItem(SESSION_BASE_KEY) ?? DEFAULT_API_BASE
  );
  const [connected, setConnected] = useState(false);
  const [showAuthScreen, setShowAuthScreen] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocKind | null>(() => {
    const path = window.location.pathname;
    if (path === '/privacy') return 'privacy';
    if (path === '/terms') return 'terms';
    return null;
  });
  const [showGuide, setShowGuide] = useState(
    () => localStorage.getItem('lp_hide_onboarding') !== '1'
  );
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [env, setEnv] = useState<EnvironmentName>('prod');
  const [activeTab, setActiveTab] = useState<Tab>('strings');

  const [strings, setStrings] = useState<StringItem[]>([]);
  const [releases, setReleases] = useState<ReleaseRecord[]>([]);
  // Reads take their sequence when started. Mutations take it on success so older snapshots cannot replace them.
  const keySequence = useRef(0);
  const [keyList, setKeyList] = useState<{
    projectId: string;
    sequence: number;
    items: ApiKeyRecord[];
  } | null>(null);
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

  const client = useMemo(
    () => new LingoPulseApiClient({ token, baseUrl: apiBaseUrl }),
    [token, apiBaseUrl]
  );

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  const pageLanguage = legalDoc ? 'ko' : connected && selectedProject ? locale : uiLocale;
  useEffect(() => {
    document.documentElement.lang = pageLanguage;
  }, [pageLanguage]);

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
      setBusy(true);
      try {
        const [s, r, k, g, q, exps, mems] = await Promise.all([
          client.getStrings(projectId),
          client.getReleases(projectId, targetEnv),
          client.listKeys(projectId),
          client.listGlossary(projectId),
          client.listQaIssues(projectId, 'open'),
          client.listExperiments(projectId, targetEnv),
          client.listMembers(projectId),
        ]);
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
        setBanner((current) => current && 'loadError' in current ? null : current);
      } catch (err) {
        // Localize at render time. Changing language must not refetch the entire project.
        setBanner({ kind: 'err', loadError: err });
      } finally {
        setBusy(false);
      }
    },
    [client]
  );

  useEffect(() => {
    if (selectedProjectId && connected) {
      void refreshProjectData(selectedProjectId, env);
    }
  }, [selectedProjectId, env, connected, refreshProjectData]);

  // Detect Google OAuth availability and capture `#lp_token=...` callback fragment on mount
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const probeClient = new LingoPulseApiClient({ token: '', baseUrl: apiBaseUrl });
      const providers = await probeClient.getAuthProviders().catch(() => null);
      if (!cancelled && providers) {
        setGoogleEnabled(providers.google);
      }

      let initialToken = token;
      const hash = window.location.hash;
      if (hash.startsWith('#lp_token=')) {
        const fromHash = decodeURIComponent(hash.slice('#lp_token='.length));
        window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
        if (fromHash) {
          initialToken = fromHash;
          sessionStorage.setItem(SESSION_TOKEN_KEY, fromHash);
          if (!cancelled) setToken(fromHash);
        }
      }

      if (!initialToken || connected) return;
      try {
        const nextClient = new LingoPulseApiClient({
          token: initialToken,
          baseUrl: apiBaseUrl,
        });
        const list = await nextClient.listProjects();
        let user: AuthUser | null = null;
        if (initialToken.startsWith('lp_sess_')) {
          user = await nextClient.me().catch(() => null);
        }
        if (!cancelled) {
          setCurrentUser(user);
          setProjects(list);
          setConnected(true);
        }
      } catch {
        if (!cancelled) {
          sessionStorage.removeItem(SESSION_TOKEN_KEY);
          setToken('');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function handleGoogleLogin(nextBaseUrl: string) {
    const base = nextBaseUrl.replace(/\/$/, '');
    const returnTo = `${window.location.origin}${window.location.pathname}`;
    window.location.href = `${base}/api/v1/auth/google?returnTo=${encodeURIComponent(returnTo)}`;
  }

  async function finalizeSession(nextToken: string, nextBaseUrl: string, user: AuthUser | null) {
    const nextClient = new LingoPulseApiClient({ token: nextToken, baseUrl: nextBaseUrl });
    const list = await nextClient.listProjects();
    sessionStorage.setItem(SESSION_TOKEN_KEY, nextToken);
    sessionStorage.setItem(SESSION_BASE_KEY, nextBaseUrl);
    setToken(nextToken);
    setApiBaseUrl(nextBaseUrl);
    setCurrentUser(user);
    setProjects(list);
    setConnected(true);
  }

  async function handleLogin(email: string, password: string, nextBaseUrl: string) {
    setBusy(true);
    setBanner(null);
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
    setBanner(null);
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
    setBanner(null);
    try {
      await finalizeSession(nextToken, nextBaseUrl, null);
    } finally {
      setBusy(false);
    }
  }

  function handleLogout() {
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    setToken('');
    setCurrentUser(null);
    setConnected(false);
    setSelectedProjectId(null);
    setKeyList(null);
    setProjects([]);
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
      const res = await client.bootstrapProject(input);
      const list = await client.listProjects();
      setProjects(list);
      setBanner({
        kind: 'ok',
        text: t('app.projectCreated', { slug: res.project.slug }),
      });
      return res;
    } finally {
      setBusy(false);
    }
  }

  async function handlePublish() {
    if (!selectedProject) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await client.publishRelease(selectedProject.id, env);
      setBanner({
        kind: 'ok',
        text: t('app.published', { env, version: res.manifest.releaseVersion }),
      });
      await refreshProjectData(selectedProject.id, env);
    } catch (err) {
      if (err instanceof LingoPulseApiError && err.status === 422) {
        setBanner({
          kind: 'err',
          text: t('app.blocked'),
        });
      } else {
        setBanner({
          kind: 'err',
          text: uiError(err, locale, t('app.publishFailed')),
        });
      }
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

  if (!connected && !showAuthScreen) {
    return (
      <LandingView
        locale={uiLocale}
        onSwitchLocale={handleSwitchUiLocale}
        onStartAuth={() => setShowAuthScreen(true)}
        onOpenLegal={(kind) => navigateLegal(kind)}
      />
    );
  }

  if (!connected || !selectedProject) {
    return (
      <div className="min-h-screen bg-canvas px-4 text-ink">
        {!connected && (
          <div className="mx-auto max-w-lg pt-6">
            <button
              type="button"
              onClick={() => setShowAuthScreen(false)}
              className="cursor-pointer text-xs text-ink-muted hover:text-ink"
            >
              {AUTH_UI_COPY[uiLocale].backToLanding}
            </button>
          </div>
        )}
        <ConnectPanel
          uiLocale={uiLocale}
          onSwitchUiLocale={handleSwitchUiLocale}
          token={token}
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
          onSelectProject={(id) => {
            setSelectedProjectId(id);
            setKeyList({ projectId: id, sequence: ++keySequence.current, items: [] });
            setBanner(null);
          }}
          onBootstrap={handleBootstrap}
        />
      </div>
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
                onClick={() => setEnv(eName)}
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
            <UiLocaleSelect value={locale} dashboard onChange={handleSwitchUiLocale} />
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
              localStorage.removeItem('lp_hide_onboarding');
              setShowGuide(true);
            }}
          >
            {t('app.guide')}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="w-full"
            onClick={() => setSelectedProjectId(null)}
          >
            {t('nav.switch')}
          </Button>
          <Button variant="danger" size="xs" className="w-full" onClick={handleLogout}>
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
            <Button size="sm" disabled={busy} onClick={() => void handlePublish()}>
              {t('app.publish', { env })}
            </Button>
          </div>
        </header>

        {showGuide && (
          <OnboardingCoachmark
            hasStrings={strings.length > 0}
            hasReleases={releases.length > 0}
            hasGlossary={glossary.length > 0}
            hasExperiments={experiments.length > 0}
            onNavigate={(tab) => setActiveTab(tab)}
            onDismiss={() => {
              localStorage.setItem('lp_hide_onboarding', '1');
              setShowGuide(false);
            }}
          />
        )}

        {banner && (
          <div className="mb-5">
            <Banner kind={banner.kind}>
              {'loadError' in banner
                ? uiError(banner.loadError, locale, t('app.loadFailed'))
                : banner.text}
            </Banner>
          </div>
        )}

        {activeTab === 'strings' && (
          <StringsTab
            locales={selectedProject.supportedLocales}
            items={strings}
            busy={busy}
            onSaveString={async (input) => {
              setBusy(true);
              try {
                await client.upsertString(selectedProject.id, input);
                setBanner({ kind: 'ok', text: t('app.saved', { key: `${input.namespace}:${input.key}` }) });
                await refreshProjectData(selectedProject.id, env);
              } catch (err) {
                setBanner({
                  kind: 'err',
                  text: uiError(err, locale, t('app.saveFailed')),
                });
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
        )}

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
            env={env}
            defaultLocale={selectedProject.defaultLocale}
            strings={strings}
            experiments={experiments}
            busy={busy}
            onCreate={async (input) => {
              setBusy(true);
              try {
                await client.createExperiment(selectedProject.id, input);
                setBanner({ kind: 'ok', text: t('app.created', { name: input.name }) });
                await refreshProjectData(selectedProject.id, env);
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
            releases={releases}
            keys={keyList?.projectId === selectedProject.id ? keyList.items : []}
            members={members}
            busy={busy}
            onRollback={async (releaseId) => {
              setBusy(true);
              try {
                const res = await client.rollbackRelease(selectedProject.id, releaseId);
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
                setProjects((prev) =>
                  prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p))
                );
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
