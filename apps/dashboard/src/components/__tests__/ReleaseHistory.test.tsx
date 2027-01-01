import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CopyProvider } from '@lingopulse/react';
import type { ReleaseRecord, VersionComparison } from '../../lib/api.js';
import { APP_COPY } from '../../lib/dashboardMessages.js';
import { ReleaseHistory, VersionImpact } from '../ReleaseHistory.js';
import { ReleaseChanges } from '../ReleaseDiffPanel.js';

const diff: VersionComparison = {
  env: 'prod',
  from: { id: 'latest', versionNumber: 9, defaultLocale: 'en', experimentCount: 1 },
  to: { id: 'earlier', versionNumber: 3, defaultLocale: 'ko', experimentCount: 1 },
  experimentsChanged: true,
  changes: [
    { namespace: 'cart', key: 'cta', locale: 'en', kind: 'removed', before: 'Buy', after: null },
    { namespace: 'cart', key: 'cta', locale: 'ko', kind: 'removed', before: '', after: null },
    { namespace: 'home', key: 'sale', locale: 'ar', kind: 'changed', before: 'خصم', after: 'عرض' },
  ],
};

function render(locale: string, comparison: VersionComparison, rollback: boolean) {
  return renderToStaticMarkup(
    <CopyProvider project="test" publishableKey="pk_test" locale={locale} defaultLocale="en"
      fallback={APP_COPY} namespaces={['dashboard']} seenSampleRate={0}>
      <VersionImpact diff={comparison} rollback={rollback} />
      <ReleaseChanges diff={comparison} prefix="history" />
    </CopyProvider>
  );
}

describe('published version comparison and rollback impact', () => {
  it.each([
    ['en', 'Saved drafts stay unchanged', 'A/B test settings differ'],
    ['ko', '저장된 초안은 그대로 유지', 'A/B 실험 구성이 다릅니다'],
    ['zh-Hans', '已保存的草稿保持不变', 'A/B 测试配置不同'],
    ['zh-Hant', '已儲存的草稿維持不變', 'A/B 測試設定不同'],
  ])('shows live-to-target changes and manifest differences separately in %s', (locale, drafts, experiments) => {
    const html = render(locale, diff, true);
    expect(html).toContain('prod · v9 → v3');
    expect(html).toContain(drafts);
    expect(html).toContain(experiments);
    expect(html).toContain('en');
    expect(html).toContain('ko');
    expect(html).toMatch(/data-count="total"[^>]*>3</);
    expect(html).toMatch(/data-count="removed"[^>]*>2</);
    expect(html.match(/data-removed=/g)).toHaveLength(2);
    expect(html).toMatch(/>v9<\/dt><dd data-side="before"/);
    expect(html).toMatch(/>v3<\/dt><dd data-side="after"/);
    expect(html).toContain('dir="rtl">عرض');
    expect(html).not.toContain('Saved draft</dt>');
  });

  it('distinguishes identical translations from identical manifest settings', () => {
    const html = render('en', { ...diff, changes: [] }, false);
    expect(html).toContain('Both versions have the same translations.');
    expect(html).toContain('Default locale changes from en to ko.');
    expect(html).toContain('Active tests 1 → 1');
    expect(html).not.toContain('data-removed');
  });

  it('uses the actual active release as the default even after a deep rollback', () => {
    const releases: ReleaseRecord[] = [9, 8, 3].map(versionNumber => ({
      id: 'r' + versionNumber, versionNumber, environmentName: 'prod', environmentId: 'env',
      isActive: versionNumber === 3, notes: null, bundleHashes: {}, publishedAt: '2027-01-01T00:00:00Z',
    }));
    const noRequest = async (): Promise<never> => { throw new Error('Unexpected request'); };
    const history = (canRollback: boolean) => renderToStaticMarkup(
      <CopyProvider project="test" publishableKey="pk_test" locale="en" defaultLocale="en"
        fallback={APP_COPY} namespaces={['dashboard']} seenSampleRate={0}>
        <ReleaseHistory env="prod" releases={releases} activeLabel="Active" busy={false}
          project={{ id: 'p', orgId: 'o', name: 'Demo', slug: 'demo', defaultLocale: 'en', supportedLocales: ['en'], createdAt: '' }}
          client={{ compareReleases: noRequest }} canRollback={canRollback} onRefresh={noRequest} onRollback={noRequest} />
      </CopyProvider>
    );
    const html = history(true);
    expect(html.split('id="history-to"')[1]).toContain('value="r3" selected=""');
    expect(html).toContain('id="rollback-v9"');
    expect(html).not.toContain('id="rollback-v3"');
    expect(history(false)).not.toContain('id="rollback-v');
    expect(history(false)).toContain('id="history-compare"');
  });
});
