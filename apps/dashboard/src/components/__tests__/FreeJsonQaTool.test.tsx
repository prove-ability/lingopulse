import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FreeJsonQaTool } from '../FreeJsonQaTool.js';

describe('FreeJsonQaTool sample', () => {
  it.each(['en', 'ko'] as const)('renders the three expected findings in %s', (locale) => {
    const html = renderToStaticMarkup(<FreeJsonQaTool locale={locale} onStartAuth={() => {}} />);
    const summary =
      locale === 'ko'
        ? ['총 3개 키', '치명 오류 2건', '경고 1건']
        : ['3 keys', '2 errors', '1 warning'];
    for (const label of summary) expect(html).toContain('>' + label + '<');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('{planName}{planName|으로/로}');
    expect(html).toContain('checkout.priceSummary');
    expect(html).toContain('checkout.cancelNote');
    expect(html).toContain('placeholder_mismatch');
    expect(html).toContain('missing_key');
    expect(html).toContain('korean_josa');
    expect(html).toContain(
      locale === 'ko' ? '필수 변수 누락' : 'Missing or changed placeholders: {amount}'
    );
    if (locale === 'en') expect(html).not.toMatch(/필수 변수|조사 감지|누락되었/);
  });
});
