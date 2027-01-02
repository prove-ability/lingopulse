import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CopyProvider, T, useT } from '../index.js';

function SampleHookConsumer() {
  const { t, locale } = useT('common');
  return <div data-locale={locale}>{t('cta', { planName: '팀플랜' })}</div>;
}

describe('@lingopulse/react SSR & bindings', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders <CopyProvider>, <T />, and useT() with Korean josa and data attributes', () => {
    const html = renderToStaticMarkup(
      <CopyProvider
        project="test-app"
        publishableKey="pk_live_test"
        locale="ko"
        seenSampleRate={0}
        fallback={{
          ko: {
            common: {
              cta: '{planName}{planName|으로/로} 시작하기',
            },
          },
        }}
      >
        <T id="cta" values={{ planName: '프로' }} className="cta-span" />
        <SampleHookConsumer />
      </CopyProvider>
    );

    expect(html).toContain('프로로 시작하기');
    expect(html).toContain('팀플랜으로 시작하기');
    expect(html).toContain('data-lp-ns="common"');
    expect(html).toContain('data-lp-key="cta"');
    expect(html).toContain('data-locale="ko"');
  });

  it('keeps initial render identical to SSR fallback even when localStorage has cached OTA copy', () => {
    const store = new Map<string, string>([
      [
        'lp_cache_v2:https%3A%2F%2Flingopulse-cdn.proveailab.dev:ssr-app:prod',
        JSON.stringify({
          releaseVersion: 9, defaultLocale: 'ko', activeExperiments: [],
          bundles: [{ locale: 'ko', namespace: 'common', version: 9, hash: 'h9', messages: { title: '캐시된 v9 제목' } }],
        }),
      ],
    ]);
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    });

    const html = renderToStaticMarkup(
      <CopyProvider
        project="ssr-app"
        publishableKey="pk_live_test"
        locale="ko"
        seenSampleRate={0}
        fallback={{
          ko: { common: { title: 'SSR 초기 제목' } },
        }}
      >
        <T id="title" />
      </CopyProvider>
    );

    // Default ssrSafe=true ensures zero hydration mismatch on Next.js / SSR apps
    expect(html).toContain('SSR 초기 제목');
    expect(html).not.toContain('캐시된 v9 제목');
  });

  it('throws a clear error when <T /> is rendered outside <CopyProvider>', () => {
    expect(() => renderToStaticMarkup(<T id="missing.provider" />)).toThrow(/CopyProvider/);
  });
});
