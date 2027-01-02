import { useEffect, useState, type FormEvent } from 'react';
import { GLOBAL_LOCALE_PRESETS, getLocaleDirection, type EnvironmentName } from '@lingopulse/core';
import type { AuthUser, BootstrapResponse, ProjectSummary } from '../lib/api';
import { AUTH_UI_COPY } from '../lib/landingMessages';
import type { UiLocale } from '../lib/uiLocale';
import { uiError, useDashboardCopy } from '../lib/dashboardMessages';
import { Badge, Banner, Button, Card, Input, Select, ThemeToggle, UiLocaleSelect } from './ui';

interface ConnectPanelProps {
  uiLocale: UiLocale;
  onSwitchUiLocale: (next: UiLocale) => void;
  googleError?: 'cancelled' | 'failed' | null;
  releaseEnv?: EnvironmentName;
  apiBaseUrl: string;
  connected: boolean;
  loading: boolean;
  googleEnabled: boolean | null;
  currentUser: AuthUser | null;
  projects: ProjectSummary[];
  selectedProjectId: string | null;
  onLogin: (email: string, password: string, apiBaseUrl: string) => Promise<void>;
  onSignup: (
    email: string,
    password: string,
    name: string,
    apiBaseUrl: string
  ) => Promise<void>;
  onGoogleLogin: (apiBaseUrl: string) => void;
  onConnectAdminToken: (token: string, apiBaseUrl: string) => Promise<void>;
  onLogout: () => void;
  onSelectProject: (projectId: string) => void;
  onBootstrap: (input: {
    orgSlug: string;
    projectSlug: string;
    projectName: string;
    defaultLocale: string;
    supportedLocales: string[];
  }) => Promise<BootstrapResponse>;
}

function generateDefaultOrgSlug(email?: string): string {
  const prefix = (email?.split('@')[0] ?? 'team')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 14) || 'team';
  const suffix = Math.random().toString(16).slice(2, 6);
  return `${prefix}-${suffix}`;
}

/**
 * Sign In / Sign Up screen with Google OAuth, unique orgSlug generator,
 * regional locale preset picker, and collapsible Admin Token fallback.
 */
export function ConnectPanel({
  uiLocale,
  onSwitchUiLocale,
  googleError,
  releaseEnv,
  apiBaseUrl,
  connected,
  loading,
  googleEnabled,
  currentUser,
  projects,
  selectedProjectId,
  onLogin,
  onSignup,
  onGoogleLogin,
  onConnectAdminToken,
  onLogout,
  onSelectProject,
  onBootstrap,
}: ConnectPanelProps) {
  const { t } = useDashboardCopy();
  const isKo = uiLocale === 'ko';
  const copy = AUTH_UI_COPY[uiLocale];
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showAdminFallback, setShowAdminFallback] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [baseUrlInput, setBaseUrlInput] = useState(apiBaseUrl);

  const [orgSlug, setOrgSlug] = useState(() => generateDefaultOrgSlug(currentUser?.email));
  const [projectSlug, setProjectSlug] = useState('my-app');
  const [projectName, setProjectName] = useState('My App');
  const [defaultLocale, setDefaultLocale] = useState<string>(isKo ? 'ko' : 'en');
  const [selectedLocales, setSelectedLocales] = useState<string[]>(
    isKo ? ['ko', 'en', 'ja'] : ['en', 'ko', 'ja', 'es']
  );
  const [issuedKeys, setIssuedKeys] = useState<BootstrapResponse['keys'] | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [dismissedGoogleError, setDismissedGoogleError] = useState(false);

  // Refresh default unique orgSlug when a user signs in so two users never collide on `my-org`
  useEffect(() => {
    if (currentUser?.email) {
      setOrgSlug(generateDefaultOrgSlug(currentUser.email));
    }
  }, [currentUser?.email]);

  function toggleLocale(code: string) {
    if (code === defaultLocale) return;
    setSelectedLocales((prev) =>
      prev.includes(code) ? prev.filter((l) => l !== code) : [...prev, code]
    );
  }

  function handleDefaultLocaleChange(nextDefault: string) {
    setDefaultLocale(nextDefault);
    setSelectedLocales((prev) =>
      prev.includes(nextDefault) ? prev : [nextDefault, ...prev]
    );
  }

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setDismissedGoogleError(true);
    setLocalError(null);
    try {
      if (authMode === 'login') {
        await onLogin(email.trim(), password, baseUrlInput.trim());
      } else {
        await onSignup(email.trim(), password, name.trim(), baseUrlInput.trim());
      }
    } catch (err) {
      setLocalError(
        uiError(err, uiLocale, t('auth.failed'))
      );
    }
  }

  async function handleAdminSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    if (!tokenInput.trim()) {
      setLocalError(t('auth.token'));
      return;
    }
    try {
      await onConnectAdminToken(tokenInput.trim(), baseUrlInput.trim());
    } catch (err) {
      setLocalError(
        uiError(err, uiLocale, t('auth.connection'))
      );
    }
  }

  async function handleBootstrapSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    try {
      const res = await onBootstrap({
        orgSlug: orgSlug.trim(),
        projectSlug: projectSlug.trim(),
        projectName: projectName.trim() || projectSlug.trim(),
        defaultLocale,
        supportedLocales: Array.from(new Set([defaultLocale, ...selectedLocales])),
      });
      setIssuedKeys(res.keys);
    } catch (err) {
      setLocalError(
        uiError(err, uiLocale, t('auth.projectFailed'))
      );
    }
  }

  return (
    <main className="mx-auto max-w-lg space-y-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-xs font-bold text-white">
            LP
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-ink">LingoPulse</h1>
            <p className="text-xs text-ink-muted">
              {uiLocale === 'zh-Hans' ? 'OTA 多语言 · 翻译质检 · 文案 A/B 测试'
                : uiLocale === 'zh-Hant' ? 'OTA 多語系 · 翻譯品管 · 文案 A/B 測試'
                : 'OTA i18n · Translation QA · Copy A/B'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <UiLocaleSelect value={uiLocale} onChange={onSwitchUiLocale} />
          <ThemeToggle compact locale={uiLocale} />
        </div>
      </header>

      {!connected ? (
        <Card className="space-y-4">
          {releaseEnv && (
            <div id="linked-release-sign-in" className="space-y-1.5 border-b border-line pb-4">
              <h2 className="flex flex-wrap items-center gap-2 font-semibold">
                {copy.releaseRequest}<Badge tone="brand">{releaseEnv}</Badge>
              </h2>
              <p id="linked-release-hint" className="text-sm leading-relaxed text-ink-muted">
                {copy.releaseSignIn}
              </p>
              <p className="text-xs leading-relaxed text-ink-muted">{copy.releaseProfile}</p>
            </div>
          )}
          {googleError && !dismissedGoogleError && (
            <Banner kind={googleError === 'cancelled' ? 'warn' : 'err'}>
              {googleError === 'cancelled' ? copy.googleCancelled : copy.googleFailed}
            </Banner>
          )}
          <button
            type="button"
            aria-describedby={releaseEnv ? 'linked-release-hint' : undefined}
            disabled={loading || googleEnabled === null}
            onClick={() => {
              if (!googleEnabled) {
                setLocalError(t('auth.configure'));
                return;
              }
              onGoogleLogin(baseUrlInput.trim());
            }}
            className="flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg border border-line-strong bg-elevated px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-subtle disabled:opacity-50"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.09A12 12 0 0 0 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.29A7.18 7.18 0 0 1 4.9 12c0-.79.14-1.57.38-2.29V6.62H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.09C6.23 6.87 8.88 4.76 12 4.76z"
              />
            </svg>
            <span>{copy.googleCta}</span>
            {googleEnabled === false && (
              <Badge tone="neutral">{t('auth.disabled')}</Badge>
            )}
          </button>

          <div className="flex items-center gap-3 text-[11px] text-ink-faint">
            <div className="h-px flex-1 bg-line" />
            <span>{copy.orEmail}</span>
            <div className="h-px flex-1 bg-line" />
          </div>

          <div className="flex gap-1 rounded-lg border border-line bg-elevated p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setDismissedGoogleError(true);
                setLocalError(null);
              }}
              className={`flex-1 cursor-pointer rounded-md py-1.5 font-medium transition ${
                authMode === 'login'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {copy.signIn}
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('signup');
                setDismissedGoogleError(true);
                setLocalError(null);
              }}
              className={`flex-1 cursor-pointer rounded-md py-1.5 font-medium transition ${
                authMode === 'signup'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {copy.signUp}
            </button>
          </div>

          <form method="post" onSubmit={handleAuthSubmit} className="space-y-3">
            {authMode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="mb-1 block text-xs font-medium text-ink-muted">
                  {copy.name}
                </label>
                <Input
                  id="auth-name"
                  name="name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('auth.name')}
                />
              </div>
            )}
            <div>
              <label htmlFor="auth-email" className="mb-1 block text-xs font-medium text-ink-muted">
                {copy.email}
              </label>
              <Input
                id="auth-email"
                aria-describedby={releaseEnv ? 'linked-release-hint' : undefined}
                name="email"
                autoComplete="username"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </div>
            <div>
              <label htmlFor="auth-password" className="mb-1 block text-xs font-medium text-ink-muted">
                {copy.password}
              </label>
              <Input
                id="auth-password"
                name="password"
                autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
            </div>
            <Button type="submit" disabled={loading} className="w-full py-2.5">
              {loading
                ? copy.working
                : authMode === 'login'
                  ? copy.signIn
                  : copy.createAccount}
            </Button>
          </form>

          <div className="border-t border-line pt-3">
            <button
              type="button"
              onClick={() => setShowAdminFallback((v) => !v)}
              className="cursor-pointer text-xs text-ink-faint hover:text-ink-muted"
            >
              {showAdminFallback ? copy.devOptionsHide : copy.devOptionsShow}
            </button>
            {showAdminFallback && (
              <form method="post" onSubmit={handleAdminSubmit} className="mt-3 space-y-2.5">
                <Input
                  value={baseUrlInput}
                  onChange={(e) => setBaseUrlInput(e.target.value)}
                  aria-label={t('auth.url')}
                  placeholder={t('auth.url')}
                  className="text-xs"
                />
                <Input
                  type="password"
                  autoComplete="off"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  aria-label="ADMIN_BOOTSTRAP_TOKEN"
                  placeholder="ADMIN_BOOTSTRAP_TOKEN (lp_admin_...)"
                  className="font-mono text-xs"
                />
                <Button type="submit" variant="secondary" size="sm" disabled={loading}>
                  {t('auth.connect')}
                </Button>
              </form>
            )}
          </div>
        </Card>
      ) : (
        <Card className="space-y-5">
          <div className="flex items-center justify-between border-b border-line pb-4 text-xs">
            <span className="min-w-0 font-semibold text-ink [overflow-wrap:anywhere]">
              {currentUser
                ? `${currentUser.name} (${currentUser.email})`
                : t('auth.connected')}
            </span>
            <Button variant="secondary" size="xs" disabled={loading} onClick={onLogout}>
              {copy.logOut}
            </Button>
          </div>

          {projects.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-ink">{copy.yourProjects}</h2>
              <div className="mt-2.5 grid gap-2">
                {projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={loading}
                    onClick={() => onSelectProject(p.id)}
                    className={`flex cursor-pointer items-center justify-between rounded-xl border px-4 py-3 text-left text-sm transition ${
                      selectedProjectId === p.id
                        ? 'border-brand bg-brand-soft'
                        : 'border-line bg-canvas hover:border-line-strong'
                    }`}
                  >
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <div className="font-semibold text-ink">{p.name}</div>
                      <div className="font-mono text-xs text-ink-muted">
                        {p.slug} · {p.supportedLocales.join(', ')}
                      </div>
                    </div>
                    <span className="text-xs font-medium text-brand">{copy.open}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-line pt-5">
            <h2 className="text-sm font-semibold text-ink">{copy.createProjectTitle}</h2>
            <form onSubmit={handleBootstrapSubmit} className="mt-3 space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="bootstrap-org-slug"
                    className="mb-1 block text-[11px] font-medium text-ink-muted"
                  >
                    {copy.orgSlugLabel}
                  </label>
                  <Input
                    id="bootstrap-org-slug"
                    value={orgSlug}
                    onChange={(e) => setOrgSlug(e.target.value)}
                    placeholder="my-team-a1b2"
                    className="font-mono text-xs"
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="bootstrap-project-slug"
                    className="mb-1 block text-[11px] font-medium text-ink-muted"
                  >
                    {copy.projectSlugLabel}
                  </label>
                  <Input
                    id="bootstrap-project-slug"
                    value={projectSlug}
                    onChange={(e) => setProjectSlug(e.target.value)}
                    placeholder="my-saas"
                    className="font-mono text-xs"
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="bootstrap-project-name"
                    className="mb-1 block text-[11px] font-medium text-ink-muted"
                  >
                    {copy.displayNameLabel}
                  </label>
                  <Input
                    id="bootstrap-project-name"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="My SaaS"
                    className="text-xs"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-line bg-canvas p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink">{copy.localesLabel}</span>
                  <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
                    <label htmlFor="bootstrap-default-locale">{copy.defaultLocaleLabel}</label>
                    <Select
                      id="bootstrap-default-locale"
                      value={defaultLocale}
                      onChange={(e) => handleDefaultLocaleChange(e.target.value)}
                      className="w-28 py-1 font-mono text-[11px]"
                    >
                      {GLOBAL_LOCALE_PRESETS.map((p) => (
                        <option key={p.code} value={p.code}>
                          {p.code} ({p.region})
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {GLOBAL_LOCALE_PRESETS.map((preset) => {
                    const active = selectedLocales.includes(preset.code);
                    const isDef = preset.code === defaultLocale;
                    return (
                      <button
                        key={preset.code}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleLocale(preset.code)}
                        className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors ${
                          active
                            ? 'border-brand/50 bg-brand-soft font-medium text-brand'
                            : 'border-line bg-surface text-ink-muted hover:text-ink'
                        }`}
                      >
                        <span className="font-mono">{preset.code}</span>{' '}
                        <span lang={preset.code} className="opacity-80">{preset.label}</span>
                        {isDef && ' ★'}
                        {getLocaleDirection(preset.code) === 'rtl' && ' RTL'}
                      </button>
                    );
                  })}
                </div>
              </div>

              <Button type="submit" variant="success" disabled={loading} className="w-full">
                {copy.createProjectCta}
              </Button>
            </form>
          </div>

          {issuedKeys && (
            <div className="space-y-1.5 rounded-xl border border-warning/40 bg-amber-500/10 p-4 text-xs text-warning">
              <div className="font-semibold">
                {t('auth.once')}
              </div>
              <div className="font-mono break-all text-ink">
                Publishable: {issuedKeys.publishableKey}
              </div>
              <div className="font-mono break-all text-ink">Secret: {issuedKeys.secretKey}</div>
            </div>
          )}
        </Card>
      )}

      {localError && <Banner kind="err">{localError}</Banner>}
    </main>
  );
}
