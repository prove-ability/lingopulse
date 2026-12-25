import { useEffect, useState, type FormEvent } from 'react';
import { GLOBAL_LOCALE_PRESETS, getLocaleDirection } from '@lingopulse/core';
import type { AuthUser, BootstrapResponse, ProjectSummary } from '../lib/api';
import type { UiLocale } from '../lib/uiLocale';
import { Badge, Banner, Button, Card, Input, Select, ThemeToggle } from './ui';

interface ConnectPanelProps {
  uiLocale: UiLocale;
  onSwitchUiLocale: (next: UiLocale) => void;
  token: string;
  apiBaseUrl: string;
  connected: boolean;
  loading: boolean;
  googleEnabled: boolean;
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
 * Bilingual (KO/EN) Sign In / Sign Up screen with Google OAuth, unique orgSlug generator,
 * regional locale preset picker, and collapsible Admin Token fallback.
 */
export function ConnectPanel({
  uiLocale,
  onSwitchUiLocale,
  token,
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
  const isKo = uiLocale === 'ko';
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showAdminFallback, setShowAdminFallback] = useState(false);
  const [tokenInput, setTokenInput] = useState(token);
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
    setLocalError(null);
    try {
      if (authMode === 'login') {
        await onLogin(email.trim(), password, baseUrlInput.trim());
      } else {
        await onSignup(email.trim(), password, name.trim(), baseUrlInput.trim());
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : isKo ? '인증에 실패했습니다.' : 'Authentication failed.'
      );
    }
  }

  async function handleAdminSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    if (!tokenInput.trim()) {
      setLocalError('ADMIN_BOOTSTRAP_TOKEN을 입력해 주세요.');
      return;
    }
    try {
      await onConnectAdminToken(tokenInput.trim(), baseUrlInput.trim());
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : isKo ? '연결에 실패했습니다.' : 'Connection failed.'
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
        err instanceof Error
          ? err.message
          : isKo
            ? '프로젝트 생성에 실패했습니다.'
            : 'Failed to create project.'
      );
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-xs font-bold text-white">
            LP
          </div>
          <div>
            <div className="text-lg font-bold tracking-tight text-ink">LingoPulse</div>
            <div className="text-xs text-ink-muted">OTA i18n · Translation QA · Copy A/B</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <div
            role="group"
            aria-label="Language"
            className="inline-flex items-center rounded-lg border border-line bg-elevated p-0.5 text-[11px] font-medium"
          >
            {(['ko', 'en'] as const).map((loc) => (
              <button
                key={loc}
                type="button"
                aria-pressed={uiLocale === loc}
                onClick={() => onSwitchUiLocale(loc)}
                className={`cursor-pointer rounded-md px-2 py-1 uppercase transition-colors ${
                  uiLocale === loc
                    ? 'bg-surface font-semibold text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {loc}
              </button>
            ))}
          </div>
          <ThemeToggle compact />
        </div>
      </div>

      {!connected ? (
        <Card className="space-y-4">
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              if (!googleEnabled) {
                setLocalError(
                  isKo
                    ? '서버에 GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET 시크릿을 등록하면 바로 활성화됩니다.'
                    : 'Configure GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET on the API server to enable Google login.'
                );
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
            <span>{isKo ? 'Google로 계속하기' : 'Continue with Google'}</span>
            {!googleEnabled && (
              <Badge tone="neutral">{isKo ? '키 미설정' : 'Not configured'}</Badge>
            )}
          </button>

          <div className="flex items-center gap-3 text-[11px] text-ink-faint">
            <div className="h-px flex-1 bg-line" />
            <span>{isKo ? '또는 이메일로 계속하기' : 'or continue with email'}</span>
            <div className="h-px flex-1 bg-line" />
          </div>

          <div className="flex gap-1 rounded-lg border border-line bg-elevated p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setLocalError(null);
              }}
              className={`flex-1 cursor-pointer rounded-md py-1.5 font-medium transition ${
                authMode === 'login'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {isKo ? '로그인' : 'Sign In'}
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('signup');
                setLocalError(null);
              }}
              className={`flex-1 cursor-pointer rounded-md py-1.5 font-medium transition ${
                authMode === 'signup'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {isKo ? '회원가입' : 'Sign Up'}
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-3">
            {authMode === 'signup' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-ink-muted">
                  {isKo ? '이름' : 'Name'}
                </label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={isKo ? '홍길동' : 'Alex Kim'}
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-muted">
                {isKo ? '이메일' : 'Email'}
              </label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-muted">
                {isKo ? '비밀번호 (8자 이상)' : 'Password (min 8 chars)'}
              </label>
              <Input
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
                ? isKo
                  ? '처리 중...'
                  : 'Working...'
                : authMode === 'login'
                  ? isKo
                    ? '로그인'
                    : 'Sign In'
                  : isKo
                    ? '무료 계정 만들기'
                    : 'Create Free Account'}
            </Button>
          </form>

          <div className="border-t border-line pt-3">
            <button
              type="button"
              onClick={() => setShowAdminFallback((v) => !v)}
              className="cursor-pointer text-xs text-ink-faint hover:text-ink-muted"
            >
              {showAdminFallback
                ? isKo
                  ? '▲ 개발자 옵션 숨기기'
                  : '▲ Hide developer options'
                : isKo
                  ? '▼ 개발자용 Admin Token / API URL 설정'
                  : '▼ Developer Admin Token / API URL'}
            </button>
            {showAdminFallback && (
              <form onSubmit={handleAdminSubmit} className="mt-3 space-y-2.5">
                <Input
                  value={baseUrlInput}
                  onChange={(e) => setBaseUrlInput(e.target.value)}
                  placeholder={
                    isKo
                      ? 'API Base URL (비워두면 기본값 사용)'
                      : 'API Base URL (leave empty for default)'
                  }
                  className="text-xs"
                />
                <Input
                  type="password"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="ADMIN_BOOTSTRAP_TOKEN (lp_admin_...)"
                  className="font-mono text-xs"
                />
                <Button type="submit" variant="secondary" size="sm" disabled={loading}>
                  {isKo ? 'Admin Token으로 연결' : 'Connect with Admin Token'}
                </Button>
              </form>
            )}
          </div>
        </Card>
      ) : (
        <Card className="space-y-5">
          <div className="flex items-center justify-between border-b border-line pb-4 text-xs">
            <span className="font-semibold text-ink">
              {currentUser
                ? `${currentUser.name} (${currentUser.email})`
                : isKo
                  ? 'Admin Token 연결됨'
                  : 'Connected via Admin Token'}
            </span>
            <Button variant="secondary" size="xs" onClick={onLogout}>
              {isKo ? '로그아웃' : 'Log out'}
            </Button>
          </div>

          {projects.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-ink">
                {isKo ? '내 프로젝트' : 'Your Projects'}
              </h3>
              <div className="mt-2.5 grid gap-2">
                {projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectProject(p.id)}
                    className={`flex cursor-pointer items-center justify-between rounded-xl border px-4 py-3 text-left text-sm transition ${
                      selectedProjectId === p.id
                        ? 'border-brand bg-brand-soft'
                        : 'border-line bg-canvas hover:border-line-strong'
                    }`}
                  >
                    <div>
                      <div className="font-semibold text-ink">{p.name}</div>
                      <div className="font-mono text-xs text-ink-muted">
                        {p.slug} · {p.supportedLocales.join(', ')}
                      </div>
                    </div>
                    <span className="text-xs font-medium text-brand">
                      {isKo ? '열기 →' : 'Open →'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-line pt-5">
            <h3 className="text-sm font-semibold text-ink">
              {isKo
                ? '새 프로젝트 만들기 (조직 + 환경 + API 키 자동 생성)'
                : 'Create New Project (Auto-provisions Org, Envs & API Keys)'}
            </h3>
            <form onSubmit={handleBootstrapSubmit} className="mt-3 space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                    {isKo ? '고유 조직 슬러그' : 'Unique Org Slug'}
                  </label>
                  <Input
                    value={orgSlug}
                    onChange={(e) => setOrgSlug(e.target.value)}
                    placeholder="my-team-a1b2"
                    className="font-mono text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                    {isKo ? '프로젝트 슬러그' : 'Project Slug'}
                  </label>
                  <Input
                    value={projectSlug}
                    onChange={(e) => setProjectSlug(e.target.value)}
                    placeholder="my-saas"
                    className="font-mono text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                    {isKo ? '표시 이름' : 'Display Name'}
                  </label>
                  <Input
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="My SaaS"
                    className="text-xs"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-line bg-canvas p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink">
                    {isKo ? '글로벌 지원 언어 선택 (언제든 추가 가능)' : 'Target Regional Locales'}
                  </span>
                  <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
                    <span>{isKo ? '기준 언어:' : 'Default:'}</span>
                    <Select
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
                  {GLOBAL_LOCALE_PRESETS.slice(0, 12).map((preset) => {
                    const active = selectedLocales.includes(preset.code);
                    const isDef = preset.code === defaultLocale;
                    return (
                      <button
                        key={preset.code}
                        type="button"
                        onClick={() => toggleLocale(preset.code)}
                        className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors ${
                          active
                            ? 'border-brand/50 bg-brand-soft font-medium text-brand'
                            : 'border-line bg-surface text-ink-muted hover:text-ink'
                        }`}
                      >
                        <span className="font-mono">{preset.code}</span>{' '}
                        <span className="opacity-80">{preset.label}</span>
                        {isDef && ' ★'}
                        {getLocaleDirection(preset.code) === 'rtl' && ' RTL'}
                      </button>
                    );
                  })}
                </div>
              </div>

              <Button type="submit" variant="success" disabled={loading} className="w-full">
                {isKo ? '프로젝트 생성하기' : 'Create Project'}
              </Button>
            </form>
          </div>

          {issuedKeys && (
            <div className="space-y-1.5 rounded-xl border border-warning/40 bg-amber-500/10 p-4 text-xs text-warning">
              <div className="font-semibold">
                {isKo
                  ? '최초 1회만 표시되는 키입니다. 안전한 곳에 복사해 두세요!'
                  : 'Shown only once — copy and store these keys safely!'}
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
    </div>
  );
}
