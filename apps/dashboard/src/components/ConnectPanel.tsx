import { useState, type FormEvent } from 'react';
import type { BootstrapResponse, ProjectSummary } from '../lib/api';

interface ConnectPanelProps {
  token: string;
  apiBaseUrl: string;
  connected: boolean;
  loading: boolean;
  projects: ProjectSummary[];
  selectedProjectId: string | null;
  onConnect: (token: string, apiBaseUrl: string) => Promise<void>;
  onSelectProject: (projectId: string) => void;
  onBootstrap: (input: {
    orgSlug: string;
    projectSlug: string;
    projectName: string;
  }) => Promise<BootstrapResponse>;
}

/**
 * Initial connection & project bootstrap screen.
 * Stores the session token in `sessionStorage` (cleared when browser tab closes).
 */
export function ConnectPanel({
  token,
  apiBaseUrl,
  connected,
  loading,
  projects,
  selectedProjectId,
  onConnect,
  onSelectProject,
  onBootstrap,
}: ConnectPanelProps) {
  const [tokenInput, setTokenInput] = useState(token);
  const [baseUrlInput, setBaseUrlInput] = useState(apiBaseUrl);
  const [orgSlug, setOrgSlug] = useState('my-org');
  const [projectSlug, setProjectSlug] = useState('my-saas');
  const [projectName, setProjectName] = useState('My SaaS');
  const [issuedKeys, setIssuedKeys] = useState<BootstrapResponse['keys'] | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  async function handleConnectSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    if (!tokenInput.trim()) {
      setLocalError('ADMIN_BOOTSTRAP_TOKEN을 입력해 주세요.');
      return;
    }
    try {
      await onConnect(tokenInput.trim(), baseUrlInput.trim());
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
    <div className="mx-auto max-w-2xl space-y-6 py-10">
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
        <h2 className="text-lg font-semibold text-indigo-300">1. LingoPulse API 연결</h2>
        <p className="mt-1 text-xs text-slate-400">
          로컬 `apps/api/.dev.vars`의 `ADMIN_BOOTSTRAP_TOKEN`을 입력하세요. (브라우저
          `sessionStorage`에만 임시 저장됩니다.)
        </p>

        <form onSubmit={handleConnectSubmit} className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-xs text-slate-400">
              API Base URL (로컬 Vite 프록시 사용 시 비워두기)
            </label>
            <input
              value={baseUrlInput}
              onChange={(e) => setBaseUrlInput(e.target.value)}
              placeholder="(기본값: /api 프록시 -> 127.0.0.1:8787)"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">Admin Bootstrap Token</label>
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="lp_admin_..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {loading ? '연결 중...' : connected ? '재연결' : 'API 연결'}
          </button>
        </form>
      </div>

      {localError && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {localError}
        </div>
      )}

      {connected && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 space-y-5">
          {projects.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-slate-200">기존 프로젝트 선택</h3>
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
              새 프로젝트 부트스트랩 (조직 + 환경 + API 키 자동 생성)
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
    </div>
  );
}
