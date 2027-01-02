import { useId, useState, type FormEvent } from 'react';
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
  LingoPulseApiClient,
  ApiKeyRecord,
  ApiKeyType,
  OrgMemberRecord,
  ProjectSummary,
  ReleaseRecord,
} from '../lib/api';
import { SlackApprovalSettings } from './SlackApprovals';
import { ReleaseAudit } from './ReleaseAudit';
import { ReleaseHistory, type HistoryActions } from './ReleaseHistory';
import { InfoTooltip } from './InfoTooltip';
import { Badge, Button, Card, CardHeader, Input, Select } from './ui';

const SETTINGS_LABELS = {
  ko: {
    plan: '프로', default: '기준 언어', active: '사용 중',
    owner: '소유자', admin: '관리자', editor: '편집자', viewer: '열람자',
  },
  en: {
    plan: 'Pro', default: 'DEFAULT', active: 'ACTIVE',
    owner: 'Owner', admin: 'Admin', editor: 'Editor', viewer: 'Viewer',
  },
  'zh-Hans': {
    plan: '专业版', default: '默认语言', active: '当前版本',
    owner: '所有者', admin: '管理员', editor: '编辑者', viewer: '查看者',
  },
  'zh-Hant': {
    plan: '專業版', default: '預設語言', active: '目前版本',
    owner: '擁有者', admin: '管理員', editor: '編輯者', viewer: '檢視者',
  },
};

const KEY_TYPES = [
  ['publishable', 'pk_*'],
  ['cli_read', 'sk_cli_read_*'],
  ['cli_write', 'sk_cli_write_*'],
  ['secret', 'sk_*'],
] as const;

type IssuedKey = { id: string; rawKey: string };

interface SettingsTabProps extends HistoryActions {
  client: Pick<LingoPulseApiClient, 'getReleaseAudit' | 'compareReleases' | 'slackApprovals' | 'slackInteractionUrl'>;
  slackRole?: 'owner' | 'admin';
  project: ProjectSummary;
  env: EnvironmentName;
  releases: ReleaseRecord[];
  keys: ApiKeyRecord[];
  members: OrgMemberRecord[];
  busy: boolean;
  revision: number;
  canManage: boolean;
  onCreateKey: (input: Pick<ApiKeyRecord, 'name' | 'keyType'>) => Promise<IssuedKey>;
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
  client,
  revision,
  canRollback,
  canManage,
  slackRole,
  onRollback,
  onRefresh,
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
  const keyLabels: Record<ApiKeyType, string> = {
    publishable: t('settings.publishable'),
    cli_read: t('settings.cliRead'),
    cli_write: t('settings.cliWrite'),
    secret: t('settings.secret'),
  };
  const keyFormId = useId();
  const [keyName, setKeyName] = useState('');
  const [keyType, setKeyType] = useState<ApiKeyType>('publishable');
  const [freshKey, setFreshKey] = useState<(IssuedKey & { keyType: ApiKeyType }) | null>(null);
  const [keyNotice, setKeyNotice] = useState<
    'settings.keyCreateFailed' | 'settings.keyRevokeFailed' | 'app.revoked' | null
  >(null);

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
    if (!canManage || busy || !slackUrlInput.trim()) return;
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
    if (!canManage || busy || !keyName.trim()) return;
    setFreshKey(null);
    setKeyNotice(null);
    try {
      const issued = await onCreateKey({ name: keyName.trim(), keyType });
      setFreshKey({ ...issued, keyType });
      setKeyName('');
    } catch {
      setKeyNotice('settings.keyCreateFailed');
    }
  }

  async function handleRevokeKey(id: string) {
    if (!canManage) return;
    setKeyNotice(null);
    try {
      await onRevokeKey(id);
      setFreshKey((key) => key?.id === id ? null : key);
      setKeyNotice('app.revoked');
    } catch {
      setKeyNotice('settings.keyRevokeFailed');
    }
  }

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    if (!canManage || !inviteEmail.trim()) return;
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
                disabled={busy || !canManage}
                onClick={() => void onTestSlackWebhook()}
              >
                {t('settings.alert')}
              </Button>
              <Button
                variant="danger"
                size="xs"
                disabled={busy || !canManage}
                onClick={() => void onUpdateProject({ slackWebhookUrl: null })}
              >
                {t('settings.disconnect')}
              </Button>
            </div>
          </div>
        )}

        {canManage && (
          <form method="post" onSubmit={handleSaveSlack} className="mt-4 space-y-2">
            <label htmlFor="slack-webhook" className="text-sm font-medium">{t('settings.slackUrl')}</label>
            <div className="flex flex-wrap gap-2">
              <Input
                id="slack-webhook" type="password" inputMode="url" autoComplete="off" spellCheck={false}
                value={slackUrlInput} onChange={(e) => setSlackUrlInput(e.target.value)}
                placeholder="https://hooks.slack.com/services/…"
                className="min-w-0 flex-1 font-mono text-xs"
                required disabled={busy}
              />
              <Button type="submit" size="sm" disabled={busy || !slackUrlInput.trim()}>
                {project.slackWebhookMasked ? t('settings.replace') : t('settings.save')}
              </Button>
            </div>
          </form>
        )}
        {canManage && project.slackWebhookMasked && (
          <p className="mt-2 text-xs leading-relaxed text-ink-muted">{t('slack.reset')}</p>
        )}
        {slackRole && project.slackWebhookMasked && (
          <SlackApprovalSettings
            key={revision} projectId={project.id} role={slackRole} client={client}
            interactionUrl={client.slackInteractionUrl} busy={busy}
          />
        )}
      </Card>

      <Card id="release-history">
        <CardHeader
          action={revision > 0 && (
            <a className="text-xs font-semibold text-brand hover:underline" href="#release-audit">
              {t('audit.title')} <span aria-hidden="true">↓</span>
            </a>
          )}
          title={
            <>
              {t('settings.releases', { env })}
              <InfoTooltip label={t('settings.releases', { env })} text={t('settings.releasesHelp')} />
            </>
          }
        />
        <ReleaseHistory key={env + '-' + revision} env={env} project={project} client={client}
          releases={releases} activeLabel={labels.active} busy={busy} canRollback={canRollback}
          onRollback={onRollback} onRefresh={onRefresh} />
      </Card>

      {revision > 0 && (
        <ReleaseAudit key={env + '-' + revision} client={client} projectId={project.id} env={env} />
      )}

      <Card>
        <CardHeader
          title={
            <>
              {t('settings.team')}
              <InfoTooltip label={t('settings.team')} text={t('settings.teamHelp')} />
            </>
          }
        />
        {canManage && <form onSubmit={handleInvite} className="mt-4 flex flex-wrap gap-2">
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
        </form>}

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
              {canManage && m.role !== 'owner' && (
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
              <span id={keyFormId}>{t('settings.keys')}</span>
              <InfoTooltip label={t('settings.keys')} text={t('settings.keysHelp')} />
            </>
          }
        />
        <p className="mt-3 break-all text-sm">
          {t('settings.id')} · <code className="select-all font-mono">{project.id}</code>
        </p>
        <div id={`${keyFormId}-help`} className="mt-2 space-y-1 text-xs leading-relaxed text-ink-muted">
          <p>{t('settings.cli')}</p>
          <p>{t('settings.cliScope')}</p>
          <p>{t('settings.cliStorage')}</p>
        </div>
        {canManage && <form method="post" aria-labelledby={keyFormId} onSubmit={handleCreateKey} className="mt-4 flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-48">
            <label className="mb-1 block text-xs font-medium" htmlFor={`${keyFormId}-name`}>
              {t('settings.keyName')} *
            </label>
            <Input
              id={`${keyFormId}-name`}
              name="name"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              className="min-h-12 text-base"
              required
              pattern=".*\S.*"
              disabled={busy}
            />
          </div>
          <div className="min-w-0 flex-1 basis-72">
            <label className="mb-1 block text-xs font-medium" htmlFor={`${keyFormId}-type`}>
              {t('settings.keyType')}
            </label>
            <Select
              id={`${keyFormId}-type`}
              name="keyType"
              aria-describedby={`${keyFormId}-help ${keyFormId}-scope`}
              value={keyType}
              onChange={(e) => setKeyType(e.target.value as ApiKeyType)}
              className="min-h-12 max-w-full text-base"
              disabled={busy}
            >
              {KEY_TYPES.map(([type, pattern]) => (
                <option key={type} value={type}>{keyLabels[type]} ({pattern})</option>
              ))}
            </Select>
          </div>
          <Button type="submit" className="min-h-12" disabled={busy}>
            {t('settings.createKey')}
          </Button>
        </form>}

        <p id={`${keyFormId}-scope`} role="status" className="text-xs font-medium [&:not(:empty)]:mt-2">
          {keyType === 'secret' && t('settings.secretScope')}
        </p>
        <p role="status" className="text-sm [&:not(:empty)]:mt-3">
          {keyNotice && t(keyNotice)}
        </p>
        <p role="status" className="text-sm [&:not(:empty)]:mt-3">
          {freshKey && `${t('app.issued', { type: keyLabels[freshKey.keyType] })} ${t('settings.oneTime')}`}
        </p>
        {freshKey && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-amber-500/10 p-3 text-sm">
            <code className="select-all break-all font-mono">{freshKey.rawKey}</code>
            <Button variant="secondary" size="sm" className="min-h-12" onClick={() => setFreshKey(null)}>
              {t('settings.hideKey')}
            </Button>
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
                <span className="text-ink-muted">{keyLabels[k.keyType]}</span>
              </div>
              <Button
                size="xs"
                variant="danger"
                className="min-h-12"
                disabled={busy || !canManage}
                aria-label={`${t('settings.revoke')} · ${k.name} · ${keyLabels[k.keyType]} · ${k.keyPrefix}`}
                onClick={() => void handleRevokeKey(k.id)}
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
