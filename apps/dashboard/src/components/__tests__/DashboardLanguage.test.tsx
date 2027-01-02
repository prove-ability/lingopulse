import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { extractPlaceholders, runTranslationQa } from '@lingopulse/core';
import { CopyProvider } from '@lingopulse/react';
import { LingoPulseApiError, type ApiKeyRecord, type StringItem } from '../../lib/api.js';
import { APP_COPY, formatQaFinding, uiError, useDashboardCopy } from '../../lib/dashboardMessages.js';
import { OnboardingCoachmark } from '../OnboardingCoachmark.js';
import { StringsTab } from '../StringsTab.js';
import { QaTab } from '../QaTab.js';
import { ExperimentsTab } from '../ExperimentsTab.js';
import { GlossaryTab } from '../GlossaryTab.js';
import { SettingsTab } from '../SettingsTab.js';
import { UiLocaleSelect } from '../ui/UiLocaleSelect.js';

const findings = runTranslationQa({
  sourceText: 'Welcome, {name}',
  expectedPlaceholders: ['name'],
  targetLocale: 'en',
  targetText: 'Welcome',
  maxLength: 5,
  glossary: [{ sourceTerm: 'Welcome', targetTerm: 'Hello', doNotTranslate: false }],
});

const item: StringItem = {
  id: 'id',
  namespace: 'common',
  key: 'welcome',
  contextNote: null,
  maxLength: 5,
  placeholders: ['name'],
  lastSeenAt: null,
  updatedAt: '',
  translations: { en: { value: 'Welcome', version: 1, status: 'draft' } },
  qa: { findings: { en: findings }, missingPlaceholders: { en: ['name'] } },
};

const project = {
  id: '11111111-2222-4333-8444-555555555555',
  orgId: 'org',
  name: 'Example',
  slug: 'example',
  defaultLocale: 'en',
  supportedLocales: ['en', 'ar'],
  createdAt: '',
};

const cliKeys: ApiKeyRecord[] = (['cli_read', 'cli_write'] as const).map((keyType) => ({
  id: keyType,
  name: keyType === 'cli_read' ? 'Checks' : 'Sync',
  keyType,
  keyPrefix: `sk_${keyType}_demo`,
  environmentId: null,
  lastUsedAt: null,
  createdAt: '',
}));

// Rendering must never call project APIs.
async function noRequest(): Promise<never> {
  throw new Error('Unexpected request');
}

function Screens({ deliveryKey }: { deliveryKey?: string }) {
  const { t, locale } = useDashboardCopy();
  const common = { busy: false, locales: project.supportedLocales };
  return (
    <div lang={locale}>
      <UiLocaleSelect value={locale} dashboard onChange={() => {}} />
      <button>{t('app.publish', { env: 'staging' })}</button>
      <p>{t('app.imported', { count: 1, locale: 'en', namespace: 'common' })}</p>
      <OnboardingCoachmark
        hasStrings={false} hasExperiments={false} hasReleases={false} hasGlossary={false}
        onNavigate={() => {}} onDismiss={() => {}}
      />
      <StringsTab
        {...common} items={[item]} onSaveString={noRequest} onArchiveString={noRequest}
        onImportJson={noRequest} onSeedSample={noRequest}
      />
      <QaTab
        {...common} items={[item]} persistedIssues={[]}
        onLaunchInContext={noRequest} onUpdateIssueStatus={noRequest}
      />
      <ExperimentsTab
        {...common} env="staging" defaultLocale="en" strings={[item]} experiments={[]}
        onCreate={noRequest} onStatusChange={noRequest} onPromote={noRequest}
      />
      <GlossaryTab
        {...common} terms={[]} defaultLocale="en"
        onCreateTerm={noRequest} onDeleteTerm={noRequest} onAiTranslate={noRequest}
      />
      <SettingsTab
        project={{ ...project, deliveryKey }} busy={false} env="staging" releases={[]} keys={cliKeys} members={[]}
        revision={1} client={{ compareReleases: noRequest, getReleaseAudit: noRequest, slackApprovals: noRequest,
          slackInteractionUrl: '/api/v1/slack/interactions' }} canRollback canManage onRefresh={noRequest}
        onRollback={noRequest} onCreateKey={noRequest} onRevokeKey={noRequest}
        onInviteMember={noRequest} onUpdateMemberRole={noRequest} onRemoveMember={noRequest}
        onUpdateProject={noRequest} onTestSlackWebhook={noRequest}
      />
    </div>
  );
}

function render(locale: string, deliveryKey?: string) {
  return renderToStaticMarkup(
    <CopyProvider
      project="test" publishableKey="pk_test" locale={locale} defaultLocale="en"
      fallback={APP_COPY} namespaces={['landing', 'dashboard']} seenSampleRate={0}
    >
      <Screens deliveryKey={deliveryKey} />
    </CopyProvider>
  );
}

describe('LingoPulse project dashboard', () => {
  it.each(['en', 'ko', 'zh-Hans', 'zh-Hant'])('starts with only the default A/B locale and explains required variables in %s', locale => {
    const form = render(locale).match(/<form id="experiment-form".*?<\/form>/s)?.[0] ?? '';
    expect(form).toContain(APP_COPY[locale]!.dashboard!['exp.scope']!);
    expect(form).toContain('{name}');
    expect(form).toMatch(/<input(?=[^>]*checked="")[^>]*value="en"/);
    expect(form).toMatch(/<input(?![^>]*checked="")[^>]*value="ar"/);
    expect(form).toMatch(/<textarea[^>]*name="control.en"[^>]*>Welcome<\/textarea>/);
    expect(form).toContain('name="treatment.en"');
    expect(form).not.toMatch(/name="(control|treatment).ar"|aria-invalid="true"/);
  });

  it.each([
    ['en', 'CLI read', 'CLI write', 'Revoke', 'Neither can publish'],
    ['ko', 'CLI 읽기', 'CLI 쓰기', '폐기', '배포, 롤백'],
    ['zh-Hans', 'CLI 只读', 'CLI 读写', '撤销', '均不能发布'],
    ['zh-Hant', 'CLI 唯讀', 'CLI 讀寫', '撤銷', '皆無法發布'],
  ])('offers project-wide CLI keys and localized revocation in %s', (locale, read, write, revoke, limit) => {
    const html = render(locale);
    const form = html.match(/<form\b.*?<\/form>/gs)?.find((item) => item.includes('name="keyType"')) ?? '';
    expect(form).toContain('method="post"');
    expect(form).toContain('<option value="publishable" selected="">');
    expect(form).toContain('<option value="secret">');
    expect(form).not.toMatch(/envTag|environmentId/);
    for (const key of cliKeys) {
      const label = key.keyType === 'cli_read' ? read : write;
      expect(form).toContain(`<option value="${key.keyType}">${label} (sk_${key.keyType}_*)</option>`);
      expect(html).toContain(`aria-label="${revoke} · ${key.name} · ${label} · ${key.keyPrefix}"`);
      expect(html).toContain(`${key.keyPrefix}...`);
    }
    for (const text of ['init', 'pull', '--check', '--dry-run', 'push', limit, 'LINGOPULSE_SECRET_KEY']) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain(APP_COPY[locale]!.dashboard!['settings.oneTime']!);
  });

  it.each([
    ['ko', '프로젝트 별칭(슬러그)'],
    ['en', 'project slug'],
    ['zh-Hans', '项目别名（slug）'],
    ['zh-Hant', '專案別名（slug）'],
  ])('uses the delivery key for the %s SDK example and keeps the CLI project UUID', (locale, hint) => {
    const deliveryKey = 'lp-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const html = render(locale, deliveryKey);
    expect(html).toContain(hint);
    expect(html).toContain(`>${deliveryKey}</code>`);
    expect(html).toContain(`project=&quot;${deliveryKey}&quot;`);
    expect(html).not.toContain(`project=&quot;${project.slug}&quot;`);
    expect(html).toContain(`>${project.id}</code>`);
  });

  it('uses the slug for the SDK on older APIs without a delivery key', () => {
    const html = render('en');
    expect(html).toContain(`>${project.slug}</code>`);
    expect(html).toContain(`project=&quot;${project.slug}&quot;`);
  });

  it.each(['ko', 'zh-Hans', 'zh-Hant'])('keeps %s editor keys and placeholders in sync', (lang) => {
    const en = APP_COPY.en!.dashboard!;
    const translated = APP_COPY[lang]!.dashboard!;
    expect(Object.keys(en).sort()).toEqual(Object.keys(translated).sort());
    for (const [key, message] of Object.entries(en)) {
      expect(extractPlaceholders(translated[key]!).sort(), key).toEqual(extractPlaceholders(message).sort());
    }
  });

  it.each([
    ['zh-Hans', '发布到 staging', '入门指南', '导入 i18next JSON', '新建 A/B 测试', '品牌术语表', '项目 ID', '缺少必需的占位符：name'],
    ['zh-Hant', '發布至 staging', '入門指南', '匯入 i18next JSON', '建立 A/B 測試', '品牌術語表', '專案 ID', '缺少必要的預留位置：name'],
  ])('renders editor controls and diagnostics in %s', (lang, ...labels) => {
    const html = render(lang);
    expect(html).toContain('<div lang="' + lang + '">');
    for (const label of labels) expect(html).toContain(label);
    expect(html).not.toMatch(/Missing placeholders|필수 변수 누락|Getting started|Project ID/);
    expect(html).toContain('LINGOPULSE_SECRET_KEY');
    expect(html).toContain('Welcome');
  });

  it('links an invalid translation to its visible missing variable', () => {
    const html = render('en');
    expect(html).toMatch(/<input[^>]*aria-invalid="true"[^>]*aria-describedby="missing-id-en"/);
    expect(html).toMatch(/id="missing-id-en"[^>]*>[^<]*\{name\}/);
  });

  it.each(['en', 'ja', 'es', 'de'])('renders all five tabs in English for %s', (locale) => {
    const html = render(locale);
    for (const label of [
      'lang="en"', 'Publish to staging', 'Getting started', 'Import i18next JSON', 'Imported 1 key for en',
      'Missing placeholders: name', 'New A/B test (staging)', 'Brand glossary',
      'Project ID', project.id, 'LINGOPULSE_SECRET_KEY', 'Secret (sk_*',
    ]) expect(html).toContain(label);
    // Keep Korean examples and locale names, but never leak Korean dashboard chrome.
    expect(html).toContain('lang="ko"');
    expect(html).toContain('dir="rtl"');
    expect(html).not.toMatch(/시작 가이드|배포 차단|필수 변수|용어집|프로젝트 ID|키 발급|실험 생성/);
  });

  it('renders Korean onboarding, project controls and server QA findings', () => {
    const html = render('ko');
    for (const label of [
      'staging 배포', '시작 가이드', '샘플 5개 채우기', '필수 변수 누락: name',
      '새 카피 A/B 실험 만들기 (staging)', '브랜드 용어집', '프로젝트 ID',
    ]) expect(html).toContain(label);
  });

  it('translates diagnostics without changing user-entered terms', () => {
    const messages = findings.map((finding) => formatQaFinding(finding, 'en'));
    expect(messages).toContain('Use “Hello” for “Welcome”.');
    expect(messages).toContain('Translation exceeds the limit (7/5 characters).');
    const err = new LingoPulseApiError('이메일 또는 비밀번호가 올바르지 않습니다.', 401);
    expect(uiError(err, 'en', 'Failed')).toBe('Incorrect email or password.');
    expect(uiError(err, 'ko', 'Failed')).toBe(err.message);
    expect(uiError(err, 'zh-Hant', 'Failed')).toBe('電子郵件或密碼錯誤。');
    expect(uiError(err, 'zh-Hans', 'Failed')).toBe('邮箱或密码错误。');
  });
});
