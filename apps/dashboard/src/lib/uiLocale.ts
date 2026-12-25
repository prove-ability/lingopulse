/**
 * Shared Dashboard UI language helper (`ko` | `en`).
 * Automatically detects the visitor's browser locale on first visit:
 * - Korean browsers (`ko`, `ko-KR`) -> `'ko'`
 * - All other global visitors (Show HN, US/EU/JP/SEA/MENA) -> `'en'`
 * Persists explicit user choice in `localStorage` so Landing -> Auth -> Dashboard stay in sync.
 */
export type UiLocale = 'ko' | 'en';

const UI_LOCALE_STORAGE_KEY = 'lp_landing_locale';

export function detectInitialUiLocale(): UiLocale {
  try {
    const saved = window.localStorage.getItem(UI_LOCALE_STORAGE_KEY);
    if (saved === 'ko' || saved === 'en') return saved;
  } catch {}

  if (typeof navigator !== 'undefined') {
    const candidates = [
      ...(Array.isArray(navigator.languages) ? navigator.languages : []),
      navigator.language,
    ].filter(Boolean);
    const primary = candidates[0] ?? '';
    return /^ko\b/i.test(primary) ? 'ko' : 'en';
  }
  return 'ko';
}

export function saveUiLocale(locale: UiLocale): void {
  try {
    window.localStorage.setItem(UI_LOCALE_STORAGE_KEY, locale);
  } catch {}
}
