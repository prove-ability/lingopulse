import { describe, expect, it, vi } from 'vitest';
import { LingoPulseClient } from '../client.js';
import { extractPlaceholders, interpolate, pickPluralForm } from '../interpolate.js';
import {
  getBaseLanguage,
  getLocaleDirection,
  getLocaleFallbackChain,
  normalizeLocale,
  resolveBestLocale,
} from '../locale.js';
import { runTranslationQa } from '../qa.js';
import type { BundlePayload, Manifest } from '../types.js';

describe('Global BCP 47 locale helpers', () => {
  it('normalizes underscores and casing cleanly', () => {
    expect(normalizeLocale('en_us')).toBe('en-US');
    expect(normalizeLocale('zh_hans_cn')).toBe('zh-Hans-CN');
    expect(normalizeLocale('  pt_br ')).toBe('pt-BR');
    expect(getBaseLanguage('ko-KR')).toBe('ko');
  });

  it('detects RTL vs LTR across regional variants', () => {
    expect(getLocaleDirection('ar')).toBe('rtl');
    expect(getLocaleDirection('ar-SA')).toBe('rtl');
    expect(getLocaleDirection('he-IL')).toBe('rtl');
    expect(getLocaleDirection('fa')).toBe('rtl');
    expect(getLocaleDirection('ko-KR')).toBe('ltr');
    expect(getLocaleDirection('en-US')).toBe('ltr');
    expect(getLocaleDirection('ja')).toBe('ltr');
  });

  it('builds BCP 47 fallback chains including zh-TW -> zh-Hant and zh-CN -> zh-Hans', () => {
    expect(getLocaleFallbackChain('en-US', 'ko')).toEqual(['en-US', 'en', 'ko']);
    expect(getLocaleFallbackChain('zh-Hant-TW', 'en')).toEqual([
      'zh-Hant-TW',
      'zh-Hant',
      'zh',
      'en',
    ]);
    expect(getLocaleFallbackChain('zh-TW', 'en')).toEqual(['zh-TW', 'zh-Hant', 'zh', 'en']);
    expect(getLocaleFallbackChain('zh-CN', 'en')).toEqual(['zh-CN', 'zh-Hans', 'zh', 'en']);
  });

  it('resolves best available locale cleanly', () => {
    const avail = ['ko', 'en', 'zh-Hant', 'pt-BR'];
    expect(resolveBestLocale('en-GB', avail, 'ko')).toBe('en');
    expect(resolveBestLocale('zh-TW', avail, 'en')).toBe('zh-Hant');
    expect(resolveBestLocale('pt_br', avail, 'en')).toBe('pt-BR');
    expect(resolveBestLocale('fr-CA', avail, 'en')).toBe('en');
  });
});

describe('CLDR Pluralization (Intl.PluralRules) & regional QA', () => {
  it('selects exact =0, one, and other English plural forms with # substitution', () => {
    const tpl = '{count|=0:No seats left/one:1 seat left/other:# seats left}';
    expect(interpolate(tpl, { count: 0 }, 'en-US')).toBe('No seats left');
    expect(interpolate(tpl, { count: 1 }, 'en-US')).toBe('1 seat left');
    expect(interpolate(tpl, { count: 5 }, 'en-US')).toBe('5 seats left');
    expect(extractPlaceholders(tpl)).toEqual(['count']);
  });

  it('handles multi-category Slavic/Arabic plural rules via Intl.PluralRules', () => {
    const spec = 'one:# plik/few:# pliki/many:# plików/other:# pliku';
    expect(pickPluralForm(1, spec, 'pl')).toBe('1 plik');
    expect(pickPluralForm(2, spec, 'pl')).toBe('2 pliki');
    expect(pickPluralForm(5, spec, 'pl')).toBe('5 plików');
  });

  it('applies Korean josa & base-language glossary QA rules to regional tags like ko-KR', () => {
    const findings = runTranslationQa({
      sourceText: 'Start with {planName} on LingoPulse',
      targetText: '{planName}으로 시작',
      targetLocale: 'ko-KR',
      expectedPlaceholders: ['planName'],
      glossary: [
        { sourceTerm: 'LingoPulse', targetLocale: 'ko', doNotTranslate: true },
      ],
    });
    expect(findings.some((f) => f.type === 'korean_josa')).toBe(true);
    expect(findings.some((f) => f.type === 'glossary_violation')).toBe(true);
  });
});

describe('LingoPulseClient regional fallback end-to-end', () => {
  it('resolves regional en-US via en fallback and loads manifest en bundle', async () => {
    const manifest: Manifest = {
      schemaVersion: 1,
      project: 'global-app',
      env: 'prod',
      releaseVersion: 3,
      publishedAt: '2026-12-26T00:00:00Z',
      defaultLocale: 'en',
      locales: {
        en: {
          common: {
            url: 'https://cdn.example/en.common.h3.json',
            hash: 'h3',
            bytes: 80,
          },
        },
      },
      activeExperiments: [],
    };
    const bundle: BundlePayload = {
      locale: 'en',
      namespace: 'common',
      version: 3,
      messages: {
        seats: '{count|one:# active seat/other:# active seats}',
      },
    };
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const s = String(url);
      return new Response(JSON.stringify(s.endsWith('manifest.json') ? manifest : bundle), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const client = new LingoPulseClient({
      project: 'global-app',
      publishableKey: 'pk_live_global',
      locale: 'en-US',
      defaultLocale: 'en',
      applyMode: 'immediate',
      seenSampleRate: 0,
      fetchImpl: fetchMock,
      fallback: {
        en: { common: { greeting: 'Hello!' } },
      },
    });

    // Synchronous regional fallback before network load
    expect(client.t('greeting')).toBe('Hello!');
    expect(client.getDirection()).toBe('ltr');

    await client.load();
    expect(client.t('seats', { count: 1 })).toBe('1 active seat');
    expect(client.t('seats', { count: 4 })).toBe('4 active seats');

    client.setLocale('ar-SA');
    expect(client.getDirection()).toBe('rtl');
    client.destroy();
  });
});
