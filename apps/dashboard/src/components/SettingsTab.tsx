import { useState, type FormEvent } from 'react';
import {
  GLOBAL_LOCALE_PRESETS,
  getLocaleDirection,
  normalizeLocale,
  type EnvironmentName,
} from '@lingopulse/core';
import type {
  ApiKeyRecord,
  OrgMemberRecord,
  ProjectSummary,
  ReleaseRecord,
} from '../lib/api';
import { InfoTooltip } from './InfoTooltip';
import { Badge, Button, Card, CardHeader, Input, Select } from './ui';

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
  onUpdateProject: (input: {
    defaultLocale?: string;
    supportedLocales?: string[];
    slackWebhookUrl?: string | null;
  }) => Promise<void>;
  onTestSlackWebhook: () => Promise<void>;
}

/**
 * Release history (manifest pointer rollback), team members & RBAC, API keys, and SDK snippets.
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
  onUpdateProject,
  onTestSlackWebhook,
}: SettingsTabProps) {
  const [keyName, setKeyName] = useState('');
  const [keyType, setKeyType] = useState<'publishable' | 'secret'>('publishable');
  const [freshRawKey, setFreshRawKey] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'editor' | 'viewer'>('editor');
  const [customLocale, setCustomLocale] = useState('');
  const [slackUrlInput, setSlackUrlInput] = useState('');
  const [snippetCopied, setSnippetCopied] = useState(false);

  async function handleSaveSlack(e: FormEvent) {
    e.preventDefault();
    if (!slackUrlInput.trim()) return;
    await onUpdateProject({ slackWebhookUrl: slackUrlInput.trim() });
    setSlackUrlInput('');
  }

  async function handleAddLocale(code: string) {
    const normalized = normalizeLocale(code);
    if (!normalized || project.supportedLocales.includes(normalized)) return;
    await onUpdateProject({
      supportedLocales: [...project.supportedLocales, normalized],
    });
    setCustomLocale('');
  }

  async function handleRemoveLocale(code: string) {
    if (code === project.defaultLocale) return;
    await onUpdateProject({
      supportedLocales: project.supportedLocales.filter((l) => l !== code),
    });
  }

  async function handleSetDefaultLocale(code: string) {
    await onUpdateProject({
      defaultLocale: code,
      supportedLocales: Array.from(new Set([code, ...project.supportedLocales])),
    });
  }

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
      <Card>
        <CardHeader
          title={
            <>
              글로벌 지원 언어 &amp; 지역 로케일 (BCP 47)
              <InfoTooltip text="SDK는 en-US → en, zh-TW → zh-Hant → zh 같은 지역 폴백 체인과 아랍어/히브리어 RTL 방향, Intl.PluralRules 복수형을 자동 지원합니다." />
            </>
          }
          description="전 세계 지역별 언어(예: ja, zh-Hans, zh-Hant, es, fr, de, pt-BR, ar)를 클릭 한 번으로 추가·관리하세요."
        />

        <div className="mt-4 flex flex-wrap gap-2">
          {project.supportedLocales.map((loc) => {
            const isDef = loc === project.defaultLocale;
            const isRtl = getLocaleDirection(loc) === 'rtl';
            return (
              <div
                key={loc}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-canvas px-3 py-1.5 text-xs"
              >
                <span className="font-mono font-semibold text-ink">{loc}</span>
                {isDef && <Badge tone="brand">DEFAULT</Badge>}
                {isRtl && <Badge tone="warning">RTL</Badge>}
                {!isDef && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSetDefaultLocale(loc)}
                      className="cursor-pointer text-[11px] text-ink-muted hover:text-brand"
                      title="기준 언어로 설정"
                    >
                      기준
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRemoveLocale(loc)}
                      className="cursor-pointer text-[11px] text-ink-faint hover:text-danger"
                      title="언어 제거"
                    >
                      ✕
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-4 space-y-2.5 border-t border-line pt-4">
          <div className="text-[11px] font-medium text-ink-muted">빠른 지역 언어 추가:</div>
          <div className="flex flex-wrap gap-1.5">
            {GLOBAL_LOCALE_PRESETS.filter(
              (p) => !project.supportedLocales.includes(p.code)
            ).map((preset) => (
              <button
                key={preset.code}
                type="button"
                disabled={busy}
                onClick={() => void handleAddLocale(preset.code)}
                className="cursor-pointer rounded-md border border-line bg-elevated px-2.5 py-1 text-[11px] text-ink-muted transition-colors hover:border-brand/50 hover:text-ink disabled:opacity-50"
              >
                + <span className="font-mono">{preset.code}</span> ({preset.label})
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAddLocale(customLocale);
            }}
            className="flex flex-wrap gap-2 pt-1"
          >
            <Input
              value={customLocale}
              onChange={(e) => setCustomLocale(e.target.value)}
              placeholder="직접 BCP 47 코드 입력 (예: en-AU, zh-HK, ar-EG)"
              className="max-w-xs font-mono text-xs"
            />
            <Button
              type="submit"
              variant="secondary"
              size="xs"
              disabled={busy || !customLocale.trim()}
            >
              커스텀 언어 추가
            </Button>
          </form>
        </div>
      </Card>

      <Card>
        <CardHeader
          title={
            <>
              Slack 웹훅 알림 (실시간 팀 알림)
              <InfoTooltip text="보안상 공식 Slack Incoming Webhook(https://hooks.slack.com/services/...)만 허용됩니다. OTA 배포, 롤백, 신규 DOM 잘림 QA 감지, A/B 승자 승격 시 자동으로 알림이 전송됩니다." />
            </>
          }
          description="배포 · 롤백 · 신규 DOM 잘림 QA · A/B 승자 승격 이벤트를 팀 슬랙 채널로 자동 발송합니다."
          action={
            <Badge tone={project.slackWebhookMasked ? 'success' : 'neutral'}>
              {project.slackWebhookMasked ? '연결됨' : '미연결'}
            </Badge>
          }
        />

        {project.slackWebhookMasked && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-4 py-2.5 text-xs">
            <span className="font-mono text-ink-muted break-all">
              {project.slackWebhookMasked}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="xs"
                disabled={busy}
                onClick={() => void onTestSlackWebhook()}
              >
                테스트 알림 보내기
              </Button>
              <Button
                variant="danger"
                size="xs"
                disabled={busy}
                onClick={() => void onUpdateProject({ slackWebhookUrl: null })}
              >
                연결 해제
              </Button>
            </div>
          </div>
        )}

        <form onSubmit={handleSaveSlack} className="mt-4 flex flex-wrap gap-2">
          <Input
            type="url"
            value={slackUrlInput}
            onChange={(e) => setSlackUrlInput(e.target.value)}
            placeholder="https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXXXXXXXXXX"
            className="flex-1 font-mono text-xs"
            required
          />
          <Button type="submit" size="sm" disabled={busy || !slackUrlInput.trim()}>
            {project.slackWebhookMasked ? '웹훅 URL 교체' : '웹훅 저장'}
          </Button>
        </form>
      </Card>

      <Card>
        <CardHeader
          title={
            <>
              릴리스 이력 &amp; 원클릭 롤백 ({env})
              <InfoTooltip text="모든 릴리스는 Immutable JSON 파일로 R2에 보존됩니다. 롤백 시 manifest.json 포인터가 이전 버전을 가리킵니다. 화면 반영 시점은 캐시와 SDK 적용 방식에 따라 달라집니다." />
            </>
          }
        />
        <div className="mt-4 space-y-2">
          {releases.length === 0 ? (
            <p className="text-sm text-ink-faint">아직 배포된 릴리스가 없습니다.</p>
          ) : (
            releases.map((rel) => (
              <div
                key={rel.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-4 py-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono font-semibold text-brand">v{rel.versionNumber}</span>
                  {rel.isActive && <Badge tone="success">ACTIVE</Badge>}
                  <span className="text-xs text-ink-muted">
                    {new Date(rel.publishedAt).toLocaleString()}
                  </span>
                  {rel.notes && <span className="text-xs text-ink">{rel.notes}</span>}
                </div>
                {!rel.isActive && (
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={busy}
                    onClick={() => void onRollback(rel.id)}
                  >
                    이 버전으로 롤백
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      </Card>

      <Card>
        <CardHeader
          title={
            <>
              팀원 초대 &amp; 권한 관리 (인원 무제한)
              <InfoTooltip text="아직 가입하지 않은 팀원 이메일을 미리 초대해도 됩니다. 보안상 초대된 이메일로 Google 로그인(이메일 인증 완료) 시 조직에 자동 연결됩니다." />
            </>
          }
        />
        <form onSubmit={handleInvite} className="mt-4 flex flex-wrap gap-2">
          <Input
            type="email"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="teammate@company.com"
            className="flex-1"
            required
          />
          <Select
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value as 'admin' | 'editor' | 'viewer')}
            className="w-52"
          >
            <option value="editor">Editor (문구 편집·배포)</option>
            <option value="admin">Admin (관리·키·팀원)</option>
            <option value="viewer">Viewer (읽기 전용)</option>
          </Select>
          <Button type="submit" variant="success" size="sm" disabled={busy}>
            팀원 초대
          </Button>
        </form>

        <div className="mt-4 space-y-2">
          {members.map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between rounded-lg border border-line bg-canvas px-4 py-2.5 text-xs"
            >
              <div className="flex items-center gap-2">
                <span className="font-medium text-ink">{m.email}</span>
                <Badge tone={m.role === 'owner' ? 'brand' : 'neutral'} className="uppercase">
                  {m.role}
                </Badge>
              </div>
              {m.role !== 'owner' && (
                <div className="flex items-center gap-2">
                  <Select
                    value={m.role}
                    disabled={busy}
                    onChange={(e) =>
                      void onUpdateMemberRole(
                        m.id,
                        e.target.value as 'admin' | 'editor' | 'viewer'
                      )
                    }
                    className="w-28 py-1 text-[11px]"
                  >
                    <option value="admin">admin</option>
                    <option value="editor">editor</option>
                    <option value="viewer">viewer</option>
                  </Select>
                  <Button
                    size="xs"
                    variant="danger"
                    disabled={busy}
                    onClick={() => void onRemoveMember(m.id)}
                  >
                    제거
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader
          title={
            <>
              API 키 관리 (SHA-256 해시 저장)
              <InfoTooltip text="pk_* (Publishable)는 브라우저/앱 SDK용으로 읽기·텔레메트리만 허용됩니다. sk_* (Secret)는 CI/서버 전용이며 절대 프론트엔드에 노출하지 마세요." />
            </>
          }
        />
        <form onSubmit={handleCreateKey} className="mt-4 flex flex-wrap gap-2">
          <Input
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="키 이름 (예: Production Web SDK)"
            className="flex-1"
            required
          />
          <Select
            value={keyType}
            onChange={(e) => setKeyType(e.target.value as 'publishable' | 'secret')}
            className="w-60"
          >
            <option value="publishable">Publishable (pk_* · 브라우저용)</option>
            <option value="secret">Secret (sk_* · 서버/CI용)</option>
          </Select>
          <Button type="submit" size="sm" disabled={busy}>
            키 발급
          </Button>
        </form>

        {freshRawKey && (
          <div className="mt-3 rounded-lg border border-warning/40 bg-amber-500/10 p-3 font-mono text-xs text-warning break-all">
            신규 발급 키 (1회만 표시): {freshRawKey}
          </div>
        )}

        <div className="mt-4 space-y-2">
          {keys.map((k) => (
            <div
              key={k.id}
              className="flex items-center justify-between rounded-lg border border-line bg-canvas px-4 py-2.5 text-xs"
            >
              <div className="flex items-center gap-2">
                <span className="font-medium text-ink">{k.name}</span>
                <Badge tone="brand" className="font-mono">
                  {k.keyPrefix}...
                </Badge>
                <span className="text-ink-faint">{k.keyType}</span>
              </div>
              <Button
                size="xs"
                variant="danger"
                disabled={busy}
                onClick={() => void onRevokeKey(k.id)}
              >
                폐기
              </Button>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="React SDK 빠른 연동 스니펫"
          action={
            <Button
              variant="secondary"
              size="xs"
              onClick={() => {
                const code = `import { CopyProvider, T } from '@lingopulse/react';\n\n<CopyProvider\n  project="${project.slug}"\n  env="${env}"\n  publishableKey="pk_live_YOUR_KEY"\n  locale="${project.defaultLocale}"\n  defaultLocale="${project.defaultLocale}"\n  cdnBaseUrl="https://lingopulse-cdn.proveailab.dev"\n  apiBaseUrl="https://lingopulse-api.proveailab.dev"\n>\n  <T id="checkout.cta" values={{ planName: '프로' }} trackClick checkOverflow />\n</CopyProvider>`;
                void navigator.clipboard?.writeText(code);
                setSnippetCopied(true);
                setTimeout(() => setSnippetCopied(false), 1800);
              }}
            >
              {snippetCopied ? '✓ 복사됨' : '스니펫 복사'}
            </Button>
          }
        />
        <pre className="lp-code-surface mt-4 overflow-x-auto rounded-xl p-4 font-mono text-xs leading-relaxed">
{`import { CopyProvider, T } from '@lingopulse/react';

<CopyProvider
  project="${project.slug}"
  env="${env}"
  publishableKey="pk_live_YOUR_KEY"
  locale="${project.defaultLocale}"
  defaultLocale="${project.defaultLocale}"
  cdnBaseUrl="https://lingopulse-cdn.proveailab.dev"
  apiBaseUrl="https://lingopulse-api.proveailab.dev"
>
  <T id="checkout.cta" values={{ planName: '프로' }} trackClick checkOverflow />
</CopyProvider>`}
        </pre>
      </Card>
    </div>
  );
}
