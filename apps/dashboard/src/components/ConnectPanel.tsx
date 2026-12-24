import { useState, type FormEvent } from 'react';
import type { AuthUser, BootstrapResponse, ProjectSummary } from '../lib/api';

interface ConnectPanelProps {
  token: string;
  apiBaseUrl: string;
  connected: boolean;
  loading: boolean;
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
  onConnectAdminToken: (token: string, apiBaseUrl: string) => Promise<void>;
  onLogout: () => void;
  onSelectProject: (projectId: string) => void;
  onBootstrap: (input: {
    orgSlug: string;
    projectSlug: string;
    projectName: string;
  }) => Promise<BootstrapResponse>;
}

/**
 * Email + Password Sign In / Sign Up screen with an optional collapsible Admin Token fallback.
 */
export function ConnectPanel({
  token,
  apiBaseUrl,
  connected,
  loading,
  currentUser,
  projects,
  selectedProjectId,
  onLogin,
  onSignup,
  onConnectAdminToken,
  onLogout,
  onSelectProject,
  onBootstrap,
}: ConnectPanelProps) {
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showAdminFallback, setShowAdminFallback] = useState(false);
  const [tokenInput, setTokenInput] = useState(token);
  const [baseUrlInput, setBaseUrlInput] = useState(apiBaseUrl);

  const [orgSlug, setOrgSlug] = useState('my-org');
  const [projectSlug, setProjectSlug] = useState('my-saas');
  const [projectName, setProjectName] = useState('My SaaS');
  const [issuedKeys, setIssuedKeys] = useState<BootstrapResponse['keys'] | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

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
      setLocalError(err instanceof Error ? err.message : '인증에 실패했습니다.');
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
      setLocalError(err instanceof Error ? err.message : '연결에 실패했습니다.');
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
      });
      setIssuedKeys(res.keys);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '프로젝트 생성에 실패했습니다.');
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6 py-10">
      <div className="text-center">
        <div className="text-2xl font-bold tracking-tight text-indigo-400">LingoPulse</div>
        <p className="mt-1 text-xs text-slate-400">
          동적 다국어 OTA 배포 · 번역 QA · 카피 A/B 테스트 대시보드
        </p>
      </div>

      {!connected ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-4">
          <div className="flex gap-2 rounded-lg bg-slate-950 p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setLocalError(null);
              }}
              className={`flex-1 rounded py-2 font-medium transition ${
                authMode === 'login'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              로그인
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('signup');
                setLocalError(null);
              }}
              className={`flex-1 rounded py-2 font-medium transition ${
                authMode === 'signup'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              회원가입
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-3">
            {authMode === 'signup' && (
              <div>
                <label className="mb-1 block text-xs text-slate-400">이름</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="홍길동"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs text-slate-400">이메일</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">비밀번호 (8자 이상)</label>
              <input
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                required
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {loading ? '처리 중...' : authMode === 'login' ? '로그인' : '무료 계정 만들기'}
            </button>
          </form>

          <div className="border-t border-slate-800 pt-3">
            <button
              type="button"
              onClick={() => setShowAdminFallback((v) => !v)}
              className="text-xs text-slate-500 hover:text-slate-300"
            >
              {showAdminFallback ? '▲ 개발자 옵션 숨기기' : '▼ 개발자용 Admin Token / API URL 설정'}
            </button>
            {showAdminFallback && (
              <form onSubmit={handleAdminSubmit} className="mt-3 space-y-2.5">
                <input
                  value={baseUrlInput}
                  onChange={(e) => setBaseUrlInput(e.target.value)}
                  placeholder="API Base URL (비워두면 기본값 사용)"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs"
                />
                <input
                  type="password"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="ADMIN_BOOTSTRAP_TOKEN (lp_admin_...)"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                >
                  Admin Token으로 연결
                </button>
              </form>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-4 text-xs">
            <div>
              <span className="font-semibold text-indigo-300">
                {currentUser ? `${currentUser.name} (${currentUser.email})` : 'Admin Token 연결됨'}
              </span>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:bg-slate-800"
            >
              로그아웃
            </button>
          </div>

          {projects.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-slate-200">내 프로젝트</h3>
              <div className="mt-2 grid gap-2">
                {projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectProject(p.id)}
                    className={`flex items-center justify-between rounded-lg border px-4 py-3 text-left text-sm transition ${
                      selectedProjectId === p.id
                        ? 'border-indigo-500 bg-indigo-500/10'
                        : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <div className="font-medium text-slate-100">{p.name}</div>
                      <div className="font-mono text-xs text-slate-400">
                        {p.slug} · {p.supportedLocales.join(', ')}
                      </div>
                    </div>
                    <span className="text-xs text-indigo-400">열기 →</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-slate-800 pt-5">
            <h3 className="text-sm font-semibold text-slate-200">
              새 프로젝트 만들기 (조직 + 환경 + API 키 자동 생성)
            </h3>
            <form onSubmit={handleBootstrapSubmit} className="mt-3 grid grid-cols-3 gap-3">
              <input
                value={orgSlug}
                onChange={(e) => setOrgSlug(e.target.value)}
                placeholder="org-slug"
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                required
              />
              <input
                value={projectSlug}
                onChange={(e) => setProjectSlug(e.target.value)}
                placeholder="project-slug"
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                required
              />
              <input
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="프로젝트 표시 이름"
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={loading}
                className="col-span-3 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                프로젝트 생성하기
              </button>
            </form>
          </div>

          {issuedKeys && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200 space-y-2">
              <div className="font-semibold">
                최초 1회만 표시되는 키입니다. 안전한 곳에 복사해 두세요!
              </div>
              <div className="font-mono break-all">Publishable: {issuedKeys.publishableKey}</div>
              <div className="font-mono break-all">Secret: {issuedKeys.secretKey}</div>
            </div>
          )}
        </div>
      )}

      {localError && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {localError}
        </div>
      )}
    </div>
  );
}
