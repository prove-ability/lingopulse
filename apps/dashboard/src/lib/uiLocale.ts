/**
 * Shared Dashboard UI language helper across 6 global developer markets:
 * Korean (`ko`), English (`en`), Japanese (`ja`), Simplified Chinese (`zh-Hans`),
 * Spanish (`es`), and German (`de`).
 *
 * Automatically detects the visitor's browser locale on first visit and persists
 * explicit selection in `localStorage` so Landing -> Auth -> Dashboard stay in sync.
 */
export type UiLocale = 'ko' | 'en' | 'ja' | 'zh-Hans' | 'es' | 'de';

export interface UiLocaleOption {
  code: UiLocale;
  label: string;
  short: string;
}

export const UI_LOCALE_OPTIONS: readonly UiLocaleOption[] = [
  { code: 'ko', label: '한국어', short: 'KO' },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'ja', label: '日本語', short: '日本語' },
  { code: 'zh-Hans', label: '简体中文', short: '中文' },
  { code: 'es', label: 'Español', short: 'ES' },
  { code: 'de', label: 'Deutsch', short: 'DE' },
];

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

    for (const raw of candidates) {
      const lower = raw.toLowerCase();
      if (lower.startsWith('ko')) return 'ko';
      if (lower.startsWith('ja')) return 'ja';
      if (lower.startsWith('zh')) return 'zh-Hans';
      if (lower.startsWith('es')) return 'es';
      if (lower.startsWith('de')) return 'de';
      if (lower.startsWith('en')) return 'en';
    }
  }
  return 'en';
}

export function saveUiLocale(locale: UiLocale): void {
  try {
    window.localStorage.setItem(UI_LOCALE_STORAGE_KEY, locale);
  } catch {}
}
