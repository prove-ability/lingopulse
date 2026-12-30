import { afterEach, expect, it, vi } from 'vitest';
import { browserLocale, dashboardLocale, detectInitialUiLocale, saveUiLocale } from '../uiLocale.js';

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['zh', 'zh-Hans'], ['zh-CN', 'zh-Hans'], ['zh-SG', 'zh-Hans'], ['zh_TW', 'zh-Hant'],
  ['zh-HK', 'zh-Hant'], ['zh-MO', 'zh-Hant'], ['zh-TW-u-nu-hanidec', 'zh-Hant'],
  ['zh-Hans-HK', 'zh-Hans'], ['zh-Hant-CN', 'zh-Hant'], ['ZH-hant', 'zh-Hant'],
  ['en-US', 'en'], ['es-MX', 'es'], ['ko-KR', 'ko'], ['ja-JP', 'ja'], ['de-DE', 'de'],
])('selects the correct interface for %s', (tag, locale) => {
  expect(browserLocale(['fr-CA', tag, 'en'])).toBe(locale);
});

it('keeps a saved script preference even if the browser requests the other script', () => {
  const values = new Map();
  vi.stubGlobal('window', { localStorage: {
    getItem: (key: string) => values.get(key),
    setItem: (key: string, value: string) => values.set(key, value),
  } });
  vi.stubGlobal('navigator', { languages: ['zh-CN'] });
  expect(detectInitialUiLocale()).toBe('zh-Hans');
  saveUiLocale('zh-Hant');
  expect(detectInitialUiLocale()).toBe('zh-Hant');
  expect(dashboardLocale('zh-Hant')).toBe('zh-Hant');
  expect(dashboardLocale('ja')).toBe('en');
});
