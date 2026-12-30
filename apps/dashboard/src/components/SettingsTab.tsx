import { useState, type FormEvent } from 'react';
import { useDashboardCopy } from '../lib/dashboardMessages';
import { useCopySnippet } from '../lib/useCopySnippet';
import { browserLocale, dashboardLocale } from '../lib/uiLocale';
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

const SETTINGS_LABELS = {
  ko: {
    plan: '프로', default: '기준 언어', active: '사용 중', publishable: '공개 키', secret: '비밀 키',
    owner: '소유자', admin: '관리자', editor: '편집자', viewer: '열람자',
  },
  en: {
    plan: 'Pro', default: 'DEFAULT', active: 'ACTIVE', publishable: 'Publishable', secret: 'Secret',
    owner: 'Owner', admin: 'Admin', editor: 'Editor', viewer: 'Viewer',
  },
  'zh-Hans': {
    plan: '专业版', default: '默认语言', active: '当前版本', publishable: '公开密钥', secret: '私有密钥',
    owner: '所有者', admin: '管理员', editor: '编辑者', viewer: '查看者',
  },
  'zh-Hant': {
    plan: '專業版', default: '預設語言', active: '目前版本', publishable: '公開金鑰', secret: '私密金鑰',
    owner: '擁有者', admin: '管理員', editor: '編輯者', viewer: '檢視者',
  },
};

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
  const { t, locale } = useDashboardCopy();
  const labels = SETTINGS_LABELS[locale];
  const samplePlan = SETTINGS_LABELS[dashboardLocale(browserLocale([project.defaultLocale]))].plan;
  const [keyName, setKeyName] = useState('');
  const [keyType, setKeyType] = useState<'publishable' | 'secret'>('publishable');
  const [freshRawKey, setFreshRawKey] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'editor' | 'viewer'>('editor');
  const [customLocale, setCustomLocale] = useState('');
  const [slackUrlInput, setSlackUrlInput] = useState('');

  const sdkProject = project.deliveryKey ?? project.slug;
  const snippet = `import { CopyProvider, T } from '@lingopulse/react';

<CopyProvider
  project="${sdkProject}"
  env="${env}"
  publishableKey="pk_live_YOUR_KEY"
  locale="${project.defaultLocale}"
  defaultLocale="${project.defaultLocale}"
  cdnBaseUrl="https://lingopulse-cdn.proveailab.dev"
  apiBaseUrl="https://lingopulse-api.proveailab.dev"
>
  <T id="checkout.cta" values={{ planName: '${samplePlan}' }} trackClick checkOverflow />
</CopyProvider>`;
  const { copy, status } = useCopySnippet(snippet);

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
    <div className="min-w-0 space-y-6 [overflow-wrap:anywhere]">
      <Card>
        <CardHeader
          title={
            <>
              {t('settings.locales')}
              <InfoTooltip label={t('settings.locales')} text={t('settings.localesHelp')} />
            </>
          }
          description={t('settings.localesDescription')}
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
                {isDef && <Badge tone="brand">{labels.default}</Badge>}
                {isRtl && <Badge tone="warning">RTL</Badge>}
                {!isDef && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSetDefaultLocale(loc)}
                      className="cursor-pointer text-[11px] text-ink-muted hover:text-brand"
                      aria-label={t('settings.setDefault', { locale: loc })}
                    >
                      {t('settings.default')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRemoveLocale(loc)}
                      className="cursor-pointer text-[11px] text-ink-faint hover:text-danger"
                      aria-label={t('settings.removeLocale', { locale: loc })}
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
          <div className="text-[11px] font-medium text-ink-muted">{t('settings.presets')}</div>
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
                + <span className="font-mono">{preset.code}</span> (<span lang={preset.code}>{preset.label}</span>)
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
              aria-label={t('settings.customLocale')}
              placeholder={t('settings.customLocale')}
              className="max-w-xs font-mono text-xs"
            />
            <Button
              type="submit"
              variant="secondary"
              size="xs"
              disabled={busy || !customLocale.trim()}
            >
              {t('settings.addLocale')}
            </Button>
          </form>
        </div>
      </Card>

      <Card>
        <CardHeader
          title={
            <>
              {t('settings.slack')}
              <InfoTooltip label={t('settings.slack')} text={t('settings.slackHelp')} />
            </>
          }
          description={t('settings.slackDescription')}
          action={
            <Badge tone={project.slackWebhookMasked ? 'success' : 'neutral'}>
              {project.slackWebhookMasked ? t('settings.connected') : t('settings.disconnected')}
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
                {t('settings.alert')}
              </Button>
              <Button
                variant="danger"
                size="xs"
                disabled={busy}
                onClick={() => void onUpdateProject({ slackWebhookUrl: null })}
              >
                {t('settings.disconnect')}
              </Button>
            </div>
          </div>
        )}

        <form onSubmit={handleSaveSlack} className="mt-4 flex flex-wrap gap-2">
          <Input
            type="url"
            aria-label={t('settings.slackUrl')}
            value={slackUrlInput}
            onChange={(e) => setSlackUrlInput(e.target.value)}
            placeholder="https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXXXXXXXXXX"
            className="min-w-0 flex-1 font-mono text-xs"
            required
          />
          <Button type="submit" size="sm" disabled={busy || !slackUrlInput.trim()}>
            {project.slackWebhookMasked ? t('settings.replace') : t('settings.save')}
          </Button>
        </form>
      </Card>

      <Card>
        <CardHeader
          title={
            <>
              {t('settings.releases', { env })}
              <InfoTooltip label={t('settings.releases', { env })} text={t('settings.releasesHelp')} />
            </>
          }
        />
        <div className="mt-4 space-y-2">
          {releases.length === 0 ? (
            <p className="text-sm text-ink-faint">{t('settings.noReleases')}</p>
          ) : (
            releases.map((rel) => (
              <div
                key={rel.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-4 py-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono font-semibold text-brand">v{rel.versionNumber}</span>
                  {rel.isActive && <Badge tone="success">{labels.active}</Badge>}
                  <span className="text-xs text-ink-muted">
                    {new Date(rel.publishedAt).toLocaleString(locale)}
                  </span>
                  {rel.notes && <span className="text-xs text-ink">{rel.notes}</span>}
                </div>
                {!rel.isActive && (
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={busy}
                    aria-label={`${t('settings.rollback')} · v${rel.versionNumber}`}
                    onClick={() => void onRollback(rel.id)}
                  >
                    {t('settings.rollback')}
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
              {t('settings.team')}
              <InfoTooltip label={t('settings.team')} text={t('settings.teamHelp')} />
            </>
          }
        />
        <form onSubmit={handleInvite} className="mt-4 flex flex-wrap gap-2">
          <Input
            type="email"
            aria-label={t('settings.email')}
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="teammate@company.com"
            className="min-w-0 flex-1 basis-40"
            required
          />
          <Select
            aria-label={t('settings.role')}
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value as 'admin' | 'editor' | 'viewer')}
            className="w-52 max-w-full"
          >
            <option value="editor">{t('settings.editor')}</option>
            <option value="admin">{t('settings.admin')}</option>
            <option value="viewer">{t('settings.viewer')}</option>
          </Select>
          <Button type="submit" variant="success" size="sm" disabled={busy}>
            {t('settings.invite')}
          </Button>
        </form>

        <div className="mt-4 space-y-2">
          {members.map((m) => (
            <div
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-4 py-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-ink">{m.email}</span>
                <Badge tone={m.role === 'owner' ? 'brand' : 'neutral'} className="uppercase">
                  {labels[m.role]}
                </Badge>
              </div>
              {m.role !== 'owner' && (
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label={`${t('settings.role')} · ${m.email}`}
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
                    <option value="admin">{labels.admin}</option>
                    <option value="editor">{labels.editor}</option>
                    <option value="viewer">{labels.viewer}</option>
                  </Select>
                  <Button
                    size="xs"
                    variant="danger"
                    disabled={busy}
                    aria-label={`${t('settings.remove')} · ${m.email}`}
                    onClick={() => void onRemoveMember(m.id)}
                  >
                    {t('settings.remove')}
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
              {t('settings.keys')}
              <InfoTooltip label={t('settings.keys')} text={t('settings.keysHelp')} />
            </>
          }
        />
        <p className="mt-3 break-all text-sm">
          {t('settings.id')} · <code className="select-all font-mono">{project.id}</code>
        </p>
        <p className="mt-1 text-xs text-ink-muted">{t('settings.cli')}</p>
        <form onSubmit={handleCreateKey} className="mt-4 flex flex-wrap gap-2">
          <Input
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            aria-label={t('settings.keyName')}
            placeholder={t('settings.keyName')}
            className="min-w-0 flex-1 basis-40"
            required
          />
          <Select
            aria-label={t('settings.keyType')}
            value={keyType}
            onChange={(e) => setKeyType(e.target.value as 'publishable' | 'secret')}
            className="w-60 max-w-full"
          >
            <option value="publishable">{t('settings.publishable')}</option>
            <option value="secret">{t('settings.secret')}</option>
          </Select>
          <Button type="submit" size="sm" disabled={busy}>
            {t('settings.createKey')}
          </Button>
        </form>

        {freshRawKey && (
          <div className="mt-3 rounded-lg border border-warning/40 bg-amber-500/10 p-3 font-mono text-xs text-warning break-all">
            {t('settings.oneTime')} {freshRawKey}
          </div>
        )}

        <div className="mt-4 space-y-2">
          {keys.map((k) => (
            <div
              key={k.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-4 py-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-ink">{k.name}</span>
                <Badge tone="brand" className="font-mono">
                  {k.keyPrefix}...
                </Badge>
                <span className="text-ink-faint">{labels[k.keyType]}</span>
              </div>
              <Button
                size="xs"
                variant="danger"
                disabled={busy}
                aria-label={`${t('settings.revoke')} · ${k.name}`}
                onClick={() => void onRevokeKey(k.id)}
              >
                {t('settings.revoke')}
              </Button>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader
          title={t('settings.sdk')}
          action={
            <Button variant="secondary" size="xs" onClick={copy}>
              {t('settings.copy')}
            </Button>
          }
        />
        <p className="mt-3 text-sm">
          {t('settings.sdkProject')} · <code className="select-all font-mono">{sdkProject}</code>
        </p>
        <p className="mt-1 text-xs text-ink-muted">{t('settings.sdkProjectHelp')}</p>
        <p role="status" className="text-xs text-ink [&:not(:empty)]:mt-2">
          {status && t(`settings.${status}`)}
        </p>
        <pre role="region" aria-label={t('settings.sdk')} tabIndex={0} className="lp-code-surface mt-4 max-w-full overflow-x-auto rounded-xl p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
          <code>{snippet}</code>
        </pre>
      </Card>
    </div>
  );
}
