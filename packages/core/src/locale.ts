/**
 * BCP 47 locale normalization, regional fallback chains, and RTL direction helpers.
 * Zero external dependencies — works identically in Edge Workers, Node 18+, and browsers.
 */

export type TextDirection = 'ltr' | 'rtl';

export interface LocalePreset {
  code: string;
  label: string;
  englishName: string;
  region: string;
  dir: TextDirection;
}

const RTL_BASE_LANGUAGES = new Set([
  'ar', // Arabic
  'he', // Hebrew
  'iw', // Legacy Hebrew tag
  'fa', // Persian / Farsi
  'ur', // Urdu
  'ps', // Pashto
  'sd', // Sindhi
  'ug', // Uyghur
  'yi', // Yiddish
  'dv', // Divehi
  'ckb', // Central Kurdish
]);

/**
 * Curated global & regional BCP 47 presets (32 locales across APAC, Americas, Europe, MENA)
 * for rapid multi-region SaaS onboarding. Any custom BCP 47 tag is also supported.
 */
export const GLOBAL_LOCALE_PRESETS: readonly LocalePreset[] = [
  // Asia-Pacific
  { code: 'ko', label: '한국어', englishName: 'Korean', region: 'KR', dir: 'ltr' },
  { code: 'en', label: 'English', englishName: 'English', region: 'Global', dir: 'ltr' },
  { code: 'ja', label: '日本語', englishName: 'Japanese', region: 'JP', dir: 'ltr' },
  { code: 'zh-Hans', label: '简体中文', englishName: 'Chinese (Simplified)', region: 'CN', dir: 'ltr' },
  { code: 'zh-Hant', label: '繁體中文', englishName: 'Chinese (Traditional)', region: 'TW', dir: 'ltr' },
  { code: 'zh-HK', label: '繁體中文 (香港)', englishName: 'Chinese (Hong Kong)', region: 'HK', dir: 'ltr' },
  { code: 'vi', label: 'Tiếng Việt', englishName: 'Vietnamese', region: 'VN', dir: 'ltr' },
  { code: 'id', label: 'Bahasa Indonesia', englishName: 'Indonesian', region: 'ID', dir: 'ltr' },
  { code: 'th', label: 'ไทย', englishName: 'Thai', region: 'TH', dir: 'ltr' },
  { code: 'ms', label: 'Bahasa Melayu', englishName: 'Malay', region: 'MY', dir: 'ltr' },
  { code: 'fil', label: 'Filipino', englishName: 'Filipino', region: 'PH', dir: 'ltr' },
  { code: 'hi', label: 'हिन्दी', englishName: 'Hindi', region: 'IN', dir: 'ltr' },
  // Americas
  { code: 'en-US', label: 'English (US)', englishName: 'English (US)', region: 'US', dir: 'ltr' },
  { code: 'en-CA', label: 'English (CA)', englishName: 'English (Canada)', region: 'CA', dir: 'ltr' },
  { code: 'es', label: 'Español', englishName: 'Spanish', region: 'ES', dir: 'ltr' },
  { code: 'es-MX', label: 'Español (MX)', englishName: 'Spanish (Mexico)', region: 'MX', dir: 'ltr' },
  { code: 'es-419', label: 'Español (LATAM)', englishName: 'Spanish (LATAM)', region: 'LATAM', dir: 'ltr' },
  { code: 'pt-BR', label: 'Português (BR)', englishName: 'Portuguese (Brazil)', region: 'BR', dir: 'ltr' },
  { code: 'fr-CA', label: 'Français (CA)', englishName: 'French (Canada)', region: 'CA', dir: 'ltr' },
  // Europe
  { code: 'en-GB', label: 'English (UK)', englishName: 'English (UK)', region: 'UK', dir: 'ltr' },
  { code: 'fr', label: 'Français', englishName: 'French', region: 'FR', dir: 'ltr' },
  { code: 'de', label: 'Deutsch', englishName: 'German', region: 'DE', dir: 'ltr' },
  { code: 'it', label: 'Italiano', englishName: 'Italian', region: 'IT', dir: 'ltr' },
  { code: 'nl', label: 'Nederlands', englishName: 'Dutch', region: 'NL', dir: 'ltr' },
  { code: 'pl', label: 'Polski', englishName: 'Polish', region: 'PL', dir: 'ltr' },
  { code: 'pt-PT', label: 'Português (PT)', englishName: 'Portuguese (Portugal)', region: 'PT', dir: 'ltr' },
  { code: 'sv', label: 'Svenska', englishName: 'Swedish', region: 'SE', dir: 'ltr' },
  { code: 'tr', label: 'Türkçe', englishName: 'Turkish', region: 'TR', dir: 'ltr' },
  { code: 'uk', label: 'Українська', englishName: 'Ukrainian', region: 'UA', dir: 'ltr' },
  // Middle East (RTL)
  { code: 'ar', label: 'العربية', englishName: 'Arabic', region: 'MENA', dir: 'rtl' },
  { code: 'ar-SA', label: 'العربية (السعودية)', englishName: 'Arabic (Saudi)', region: 'SA', dir: 'rtl' },
  { code: 'he', label: 'עברית', englishName: 'Hebrew', region: 'IL', dir: 'rtl' },
  { code: 'fa', label: 'فارسی', englishName: 'Persian', region: 'IR', dir: 'rtl' },
];

/**
 * Normalizes a locale tag to clean BCP 47 casing (`en_us` -> `en-US`, `zh_hans_cn` -> `zh-Hans-CN`).
 */
export function normalizeLocale(locale: string): string {
  const cleaned = locale.trim().replace(/_/g, '-');
  if (!cleaned) return '';
  const parts = cleaned.split('-').filter(Boolean);
  return parts
    .map((part, idx) => {
      if (idx === 0) return part.toLowerCase();
      if (part.length === 4) {
        return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
      }
      if (part.length === 2 || part.length === 3) {
        return part.toUpperCase();
      }
      return part;
    })
    .join('-');
}

/**
 * Extracts the primary language subtag (`ko-KR` -> `ko`, `zh-Hant-TW` -> `zh`).
 */
export function getBaseLanguage(locale: string): string {
  const normalized = normalizeLocale(locale);
  return normalized.split('-')[0]?.toLowerCase() ?? '';
}

/**
 * Returns text direction (`'rtl'` for Arabic/Hebrew/Persian/etc., otherwise `'ltr'`).
 */
export function getLocaleDirection(locale: string): TextDirection {
  return RTL_BASE_LANGUAGES.has(getBaseLanguage(locale)) ? 'rtl' : 'ltr';
}

/**
 * Builds an ordered BCP 47 fallback chain.
 * Examples:
 * - `getLocaleFallbackChain('zh-Hant-TW', 'en')` -> `['zh-Hant-TW', 'zh-Hant', 'zh', 'en']`
 * - `getLocaleFallbackChain('en-US', 'ko')` -> `['en-US', 'en', 'ko']`
 * - Also maps common regional Chinese aliases (`zh-TW` / `zh-HK` -> `zh-Hant`, `zh-CN` / `zh-SG` -> `zh-Hans`).
 */
export function getLocaleFallbackChain(
  locale: string,
  defaultLocale?: string
): string[] {
  const chain: string[] = [];
  const pushUnique = (tag: string) => {
    const norm = normalizeLocale(tag);
    if (norm && !chain.includes(norm)) chain.push(norm);
  };

  const normalized = normalizeLocale(locale);
  if (normalized) {
    pushUnique(normalized);

    // Common browser regional Chinese tags (`zh-CN`, `zh-TW`, `zh-HK`) -> script tags
    const lower = normalized.toLowerCase();
    if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo') {
      pushUnique('zh-Hant');
    } else if (lower === 'zh-cn' || lower === 'zh-sg') {
      pushUnique('zh-Hans');
    }

    const segments = normalized.split('-');
    while (segments.length > 1) {
      segments.pop();
      pushUnique(segments.join('-'));
    }
  }

  if (defaultLocale) {
    const normDefault = normalizeLocale(defaultLocale);
    pushUnique(normDefault);
    const baseDefault = getBaseLanguage(normDefault);
    if (baseDefault) pushUnique(baseDefault);
  }

  return chain;
}

/**
 * Resolves the best matching available locale key (case-insensitive) from a BCP 47 fallback chain.
 */
export function resolveBestLocale(
  targetLocale: string,
  availableLocales: string[],
  defaultLocale?: string
): string | null {
  if (availableLocales.length === 0) return null;

  const lookup = new Map<string, string>();
  for (const loc of availableLocales) {
    lookup.set(normalizeLocale(loc).toLowerCase(), loc);
  }

  const chain = getLocaleFallbackChain(targetLocale, defaultLocale);
  for (const candidate of chain) {
    const match = lookup.get(candidate.toLowerCase());
    if (match) return match;
  }

  return null;
}
