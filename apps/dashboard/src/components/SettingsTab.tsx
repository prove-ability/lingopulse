import { useState, type FormEvent } from 'react';
import type { EnvironmentName } from '@lingopulse/core';
import type {
  ApiKeyRecord,
  OrgMemberRecord,
  ProjectSummary,
  ReleaseRecord,
} from '../lib/api';
import { InfoTooltip } from './InfoTooltip';

interface SettingsTabProps {
  project: ProjectSummary;
  env: EnvironmentName;
  releases: ReleaseRecord[];
  keys: ApiKeyRecord[];
  members: OrgMemberRecord[];
  busy: boolean;
  onRollback: (releaseId: string) => Promise<void>;
  onCreateKey: (input: {
    name: string;
    keyType: 'publishable' | 'secret';
  }) => Promise<string>;
  onRevokeKey: (keyId: string) => Promise<void>;
  onInviteMember: (input: {
    email: string;
    role: 'admin' | 'editor' | 'viewer';
  }) => Promise<{ pendingSignup: boolean }>;
  onUpdateMemberRole: (
    memberId: string,
    role: 'admin' | 'editor' | 'viewer'
  ) => Promise<void>;
  onRemoveMember: (memberId: string) => Promise<void>;
}

/**
 * Release history (instant pointer rollback), team members & RBAC, API keys, and SDK snippets.
 */
export function SettingsTab({
  project,
  env,
  releases,
  keys,
  members,
  busy,
  onRollback,
  onCreateKey,
  onRevokeKey,
  onInviteMember,
  onUpdateMemberRole,
  onRemoveMember,
}: SettingsTabProps) {
  const [keyName, setKeyName] = useState('');
  const [keyType, setKeyType] = useState<'publishable' | 'secret'>('publishable');
  const [freshRawKey, setFreshRawKey] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'editor' | 'viewer'>('editor');

  async function handleCreateKey(e: FormEvent) {
    e.preventDefault();
    if (!keyName.trim()) return;
    const raw = await onCreateKey({ name: keyName.trim(), keyType });
    setFreshRawKey(raw);
    setKeyName('');
  }

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    await onInviteMember({ email: inviteEmail.trim(), role: inviteRole });
    setInviteEmail('');
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">
          릴리스 이력 &amp; 원클릭 롤백 ({env})
          <InfoTooltip text="모든 릴리스는 Immutable JSON 파일로 R2에 보존됩니다. 롤백 시 manifest.json 포인터만 이전 버전으로 교체되어 1초 내 복구됩니다." />
        </h2>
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
        <h2 className="text-base font-medium">
          팀원 초대 &amp; 권한 관리 (인원 무제한)
          <InfoTooltip text="아직 가입하지 않은 팀원 이메일을 미리 초대해도 됩니다. 해당 이메일로 가입 또는 Google 로그인 시 조직에 자동 연결됩니다." />
        </h2>
        <form onSubmit={handleInvite} className="mt-3 flex flex-wrap gap-2">
          <input
            type="email"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="teammate@company.com"
            className="flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
            required
          />
          <select
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value as 'admin' | 'editor' | 'viewer')}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
          >
            <option value="editor">Editor (문구 편집·배포)</option>
            <option value="admin">Admin (관리·키·팀원)</option>
            <option value="viewer">Viewer (읽기 전용)</option>
          </select>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            팀원 초대
          </button>
        </form>

        <div className="mt-4 space-y-2">
          {members.map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-4 py-2.5 text-xs"
            >
              <div>
                <span className="font-medium text-slate-200">{m.email}</span>
                <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 font-mono uppercase text-indigo-300">
                  {m.role}
                </span>
              </div>
              {m.role !== 'owner' && (
                <div className="flex items-center gap-2">
                  <select
                    value={m.role}
                    disabled={busy}
                    onChange={(e) =>
                      void onUpdateMemberRole(
                        m.id,
                        e.target.value as 'admin' | 'editor' | 'viewer'
                      )
                    }
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px]"
                  >
                    <option value="admin">admin</option>
                    <option value="editor">editor</option>
                    <option value="viewer">viewer</option>
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onRemoveMember(m.id)}
                    className="text-rose-400 hover:underline"
                  >
                    제거
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">
          API 키 관리 (SHA-256 해시 저장)
          <InfoTooltip text="pk_* (Publishable)는 브라우저/앱 SDK용으로 읽기·텔레메트리만 허용됩니다. sk_* (Secret)는 CI/서버 전용이며 절대 프론트엔드에 노출하지 마세요." />
        </h2>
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
  cdnBaseUrl="https://lingopulse-api.sudoku.workers.dev/cdn"
  apiBaseUrl="https://lingopulse-api.sudoku.workers.dev"
>
  <T id="checkout.cta" values={{ planName: '프로' }} trackClick checkOverflow />
</CopyProvider>`}
        </pre>
      </section>
    </div>
  );
}
