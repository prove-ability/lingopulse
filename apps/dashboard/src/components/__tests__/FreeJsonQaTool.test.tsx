import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FreeJsonQaTool } from '../FreeJsonQaTool.js';

describe('FreeJsonQaTool sample', () => {
  it.each([
    ['zh-Hans', '免费工具', '目标语言', '3 个键', '2 个错误', '1 条警告', '占位符缺失', '复制'],
    ['zh-Hant', '免費工具', '目標語言', '3 個鍵', '2 個錯誤', '1 則警告', '缺少預留位置', '複製'],
  ] as const)('renders Chinese controls, counts and diagnostics in %s', (locale, ...labels) => {
    const html = renderToStaticMarkup(<FreeJsonQaTool locale={locale} onStartAuth={() => {}} />);
    for (const label of labels) expect(html).toContain(label);
    expect(html).toContain(`lang="${locale}"`);
    expect(html).toContain('>zh-Hans</button>');
    expect(html).toContain('>zh-Hant</button>');
    expect(html).toContain('{amount}');
    expect(html).toContain('{planName}{planName|으로/로}');
    expect(html).not.toMatch(/Missing or changed|Reset sample|필수 변수/);
  });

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
