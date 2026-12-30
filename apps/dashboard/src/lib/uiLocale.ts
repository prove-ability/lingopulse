import { getLocaleFallbackChain } from '@lingopulse/core';

export type UiLocale = 'ko' | 'en' | 'ja' | 'zh-Hans' | 'zh-Hant' | 'es' | 'de';

export interface UiLocaleOption {
  code: UiLocale;
  label: string;
  short: string;
}

export const UI_LOCALE_OPTIONS: readonly UiLocaleOption[] = [
  { code: 'ko', label: '한국어', short: 'KO' },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'ja', label: '日本語', short: '日本語' },
  { code: 'zh-Hans', label: '简体中文', short: '简中' },
  { code: 'zh-Hant', label: '繁體中文', short: '繁中' },
  { code: 'es', label: 'Español', short: 'ES' },
  { code: 'de', label: 'Deutsch', short: 'DE' },
];

export type DashboardLocale = Extract<UiLocale, 'ko' | 'en' | 'zh-Hans' | 'zh-Hant'>;

export function dashboardLocale(locale: string): DashboardLocale {
  return locale === 'ko' || locale === 'zh-Hans' || locale === 'zh-Hant' ? locale : 'en';
}

export function browserLocale(languages: readonly string[]): UiLocale {
  for (const tag of languages) {
    // Strip extensions before resolving region aliases. An explicit script takes precedence.
    const base = tag.split(/[-_][a-z0-9][-_]/i)[0]!;
    for (const candidate of getLocaleFallbackChain(base)) {
      if (VALID_LOCALES.has(candidate)) return candidate as UiLocale;
      if (candidate === 'zh') return 'zh-Hans';
    }
  }
  return 'en';
}

const VALID_LOCALES = new Set<string>(UI_LOCALE_OPTIONS.map((o) => o.code));
const UI_LOCALE_STORAGE_KEY = 'lp_landing_locale';

export function detectInitialUiLocale(): UiLocale {
  try {
    const saved = window.localStorage.getItem(UI_LOCALE_STORAGE_KEY);
    if (saved && VALID_LOCALES.has(saved)) return saved as UiLocale;
  } catch {}

  if (typeof navigator !== 'undefined') {
    const candidates = [
      ...(Array.isArray(navigator.languages) ? navigator.languages : []),
      navigator.language,
    ].filter(Boolean);

    return browserLocale(candidates);
  }
  return 'en';
}

export function saveUiLocale(locale: UiLocale): void {
  try {
    window.localStorage.setItem(UI_LOCALE_STORAGE_KEY, locale);
  } catch {}
}
