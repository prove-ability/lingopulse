import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CopyProvider } from '@lingopulse/react';
import type { TranslationChange } from '../../lib/api.js';
import { APP_COPY } from '../../lib/dashboardMessages.js';
import { ReleaseChanges } from '../ReleaseDiffPanel.js';

const changes: TranslationChange[] = [
  { namespace: 'checkout', key: 'cart.cta', locale: 'ar', kind: 'changed', before: 'شراء', after: 'ادفع' },
  { namespace: 'common', key: 'cart.cta', locale: 'en', kind: 'added', before: null, after: '' },
  { namespace: 'common', key: 'sale', locale: 'en', kind: 'removed', before: '<b>Sale</b>', after: null },
];

function render(rows: TranslationChange[], activeVersion: number | null, locale = 'en') {
  return renderToStaticMarkup(
    <CopyProvider project="test" publishableKey="pk_test" locale={locale} defaultLocale="en"
      fallback={APP_COPY} namespaces={['dashboard']} seenSampleRate={0}>
      <ReleaseChanges diff={{ env: 'staging', activeVersion, changes: rows }} />
    </CopyProvider>
  );
}

describe('saved translation comparison', () => {
  it.each([
    ['en', 'Current release', 'Saved draft', 'Absent', 'Empty string'],
    ['ko', '현재 배포본', '저장된 초안', '없음', '빈 문자열'],
    ['zh-Hans', '当前发布版本', '已保存的草稿', '不存在', '空字符串'],
    ['zh-Hant', '目前發布的版本', '已儲存的草稿', '不存在', '空字串'],
  ])('shows both sides, distinguishing absence from an empty translation in %s', (locale, ...labels) => {
    const html = render(changes, 5, locale);
    for (const label of labels) expect(html).toContain(label);
    for (const { kind, namespace, key } of changes) {
      expect(html).toContain(`data-change="${kind}"`);
      expect(html).toContain(`${namespace}:${key}`);
    }
    expect(html).toMatch(/data-side="before"[^>]*><span[^>]+lang="ar" dir="rtl">شراء</);
    expect(html).toMatch(/data-side="after"[^>]*><span[^>]+lang="ar" dir="rtl">ادفع</);
    expect(html).toContain('&lt;b&gt;Sale&lt;/b&gt;');
    expect(html).not.toContain('<b>Sale</b>');
  });

  it('distinguishes an empty project, a first release and unchanged translations', () => {
    expect(render([], null)).toContain('No release or saved translations yet.');
    expect(render([changes[1]!], null)).toContain('All saved translations are additions.');
    expect(render([], 1)).toContain('Saved translations match this release.');
  });

  it('counts all translations but renders only one page of changes', () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({ ...changes[0]!, key: 'cta.' + i }));
    const html = render(rows, 3);
    expect(html).toContain('1–10 of 11');
    expect(html.match(/data-change="changed"/g)).toHaveLength(10);
    expect(html).not.toContain('checkout:cta.10');
    expect(html).toContain('for="diff-search"');
    expect(html).toContain('for="diff-locale"');
  });
});
