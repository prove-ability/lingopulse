import { useState, type FormEvent } from 'react';
import type { EnvironmentName } from '@lingopulse/core';
import type { ApiKeyRecord, ProjectSummary, ReleaseRecord } from '../lib/api';

interface SettingsTabProps {
  project: ProjectSummary;
  env: EnvironmentName;
  releases: ReleaseRecord[];
  keys: ApiKeyRecord[];
  busy: boolean;
  onRollback: (releaseId: string) => Promise<void>;
  onCreateKey: (input: {
    name: string;
    keyType: 'publishable' | 'secret';
  }) => Promise<string>;
  onRevokeKey: (keyId: string) => Promise<void>;
}

/**
 * Release history (instant pointer rollback), API key management (`pk_*` / `sk_*`),
 * and copy-paste SDK integration snippets.
 */
export function SettingsTab({
  project,
  env,
  releases,
  keys,
  busy,
  onRollback,
  onCreateKey,
  onRevokeKey,
}: SettingsTabProps) {
  const [keyName, setKeyName] = useState('');
  const [keyType, setKeyType] = useState<'publishable' | 'secret'>('publishable');
  const [freshRawKey, setFreshRawKey] = useState<string | null>(null);

  async function handleCreateKey(e: FormEvent) {
    e.preventDefault();
    if (!keyName.trim()) return;
    const raw = await onCreateKey({ name: keyName.trim(), keyType });
    setFreshRawKey(raw);
    setKeyName('');
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">릴리스 이력 & 원클릭 롤백 ({env})</h2>
        <p className="mt-1 text-xs text-slate-400">
          롤백 시 R2의 `manifest.json` 포인터만 이전 Immutable 버전으로 즉시 교체합니다.
        </p>
        <div className="mt-4 space-y-2">
          {releases.length === 0 ? (
            <p className="text-sm text-slate-500">아직 배포된 릴리스가 없습니다.</p>
          ) : (
            releases.map((rel) => (
              <div
                key={rel.id}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-4 py-3 text-sm"
              >
                <div>
                  <span className="font-mono font-semibold text-indigo-300">
                    v{rel.versionNumber}
                  </span>
                  {rel.isActive && (
                    <span className="ml-2 rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                      ACTIVE
                    </span>
                  )}
                  <span className="ml-3 text-xs text-slate-400">
                    {new Date(rel.publishedAt).toLocaleString()}
                  </span>
                  {rel.notes && <span className="ml-3 text-xs text-slate-300">{rel.notes}</span>}
                </div>
                {!rel.isActive && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onRollback(rel.id)}
                    className="rounded border border-slate-700 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                  >
                    이 버전으로 롤백
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">API 키 관리 (SHA-256 해시 저장)</h2>
        <form onSubmit={handleCreateKey} className="mt-3 flex flex-wrap gap-2">
          <input
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="키 이름 (예: Production Web SDK)"
            className="flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
            required
          />
          <select
            value={keyType}
            onChange={(e) => setKeyType(e.target.value as 'publishable' | 'secret')}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
          >
            <option value="publishable">Publishable (pk_* · 브라우저용)</option>
            <option value="secret">Secret (sk_* · 서버/CI용)</option>
          </select>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            키 발급
          </button>
        </form>

        {freshRawKey && (
          <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 font-mono text-xs text-amber-200 break-all">
            신규 발급 키 (1회만 표시): {freshRawKey}
          </div>
        )}

        <div className="mt-4 space-y-2">
          {keys.map((k) => (
            <div
              key={k.id}
              className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-4 py-2.5 text-xs"
            >
              <div>
                <span className="font-medium text-slate-200">{k.name}</span>
                <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-indigo-300">
                  {k.keyPrefix}...
                </span>
                <span className="ml-2 text-slate-500">{k.keyType}</span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onRevokeKey(k.id)}
                className="text-rose-400 hover:underline"
              >
                폐기
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">React SDK 빠른 연동 스니펫</h2>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-950 p-4 font-mono text-xs text-slate-300">
{`import { CopyProvider, T } from '@lingopulse/react';

<CopyProvider
  project="${project.slug}"
  env="${env}"
  publishableKey="pk_live_YOUR_KEY"
  locale="${project.defaultLocale}"
  cdnBaseUrl="http://127.0.0.1:8787/cdn"
  apiBaseUrl="http://127.0.0.1:8787"
>
  <T id="checkout.cta" values={{ planName: '프로' }} />
</CopyProvider>`}
        </pre>
      </section>
    </div>
  );
}
