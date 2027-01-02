import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CopyProvider } from '@lingopulse/react';
import type { ReleaseReview, TranslationChange } from '../../lib/api.js';
import { APP_COPY } from '../../lib/dashboardMessages.js';
import { PublishSummary } from '../PublishReviewDialog.js';

const reviewToken = 'e'.repeat(64);
const key = { namespace: 'cart', key: 'submit' };
const changes: TranslationChange[] = [
  { ...key, locale: 'en', kind: 'added', before: null, after: '' },
  { ...key, locale: 'ko', kind: 'changed', before: '제출', after: '주문' },
  { ...key, locale: 'ar', kind: 'removed', before: 'أرسل', after: null },
  { ...key, locale: 'zh-Hant', kind: 'removed', before: '', after: null },
];
function render(locale: string, rows = changes, version: number | null = 7, expanded = false) {
  const review: ReleaseReview = {
    env: 'prod', reviewToken, pendingRequest: null, changes: rows, activeVersion: version,
    defaultLocale: 'en', activeDefaultLocale: version === null ? null : 'en', experimentCount: 0, experimentsChanged: false,
  };
  return renderToStaticMarkup(
    <CopyProvider project="test" publishableKey="pk_test" locale={locale} defaultLocale="en"
      fallback={APP_COPY} namespaces={['dashboard']} seenSampleRate={0}>
      <PublishSummary review={review} expanded={expanded} />
    </CopyProvider>
  );
}

describe('production release summary', () => {
  it.each([
    ['en', 'Translations to remove'],
    ['ko', '배포본에서 삭제할 번역'],
    ['zh-Hans', '将移除的翻译'],
    ['zh-Hant', '將移除的翻譯'],
  ])('counts by locale and identifies every removal in %s', (locale, label) => {
    const html = render(locale);
    expect(html).toContain(label);
    expect(html).toContain('v7');
    for (const [kind, count] of Object.entries({ total: 4, added: 1, changed: 1, removed: 2 })) {
      expect(html).toMatch(new RegExp(`data-count="${kind}"[^>]*>${count}<`));
    }
    const list = html.split('<details')[0]!;
    expect(list.match(/data-removed=/g)).toHaveLength(2);
    expect(list.match(/cart:submit/g)).toHaveLength(2);
    expect(list).toContain('>ar<');
    expect(list).toContain('>zh-Hant<');
    expect(html).not.toContain(reviewToken);
    expect(html).toContain('id="prod-diff-search"');
    expect(html).not.toContain('id="diff-search"');
  });

  it('shows the first release and no-change states without suggesting a deletion', () => {
    const first = render('en', [changes[0]!], null);
    expect(first).toContain('Unpublished');
    expect(first).not.toContain('data-removed');
    expect(render('en', [], null)).toContain('Save your first translation before publishing.');
    expect(render('en', [])).toContain('Saved translations match this release.');
  });

  it('expands the actual translations for a second review even if totals did not change', () => {
    const html = render('en', changes, 7, true);
    expect(html).toMatch(/<details[^>]* open=""/);
    expect(html).toContain('제출');
    expect(html).toContain('주문');
  });
});
