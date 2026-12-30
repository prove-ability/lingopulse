import { useEffect, useState } from 'react';
import { dashboardLocale } from '../../lib/uiLocale';

export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'color-scheme';

const THEME_COPY = {
  ko: { label: '테마 선택', system: '시스템', compact: '시스템', light: '라이트', dark: '다크' },
  en: { label: 'Theme', system: 'System', compact: 'Auto', light: 'Light', dark: 'Dark' },
  'zh-Hans': { label: '选择主题', system: '跟随系统', compact: '自动', light: '浅色', dark: '深色' },
  'zh-Hant': { label: '選擇主題', system: '依照系統設定', compact: '自動', light: '淺色', dark: '深色' },
};

function readStoredPreference(): ThemePreference {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // Ignore storage access errors
  }
  return 'system';
}

function applyPreferenceToMeta(pref: ThemePreference): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = pref === 'system' ? 'light dark' : pref;
  }
}

/**
 * Three-state theme switcher (`System / Light / Dark`) powered by `<meta name="color-scheme">`.
 * Syncs across browser tabs via the `storage` event and never pins System against future OS changes.
 */
export function ThemeToggle({ compact = false, locale = 'ko' }: { compact?: boolean; locale?: string }) {
  const copy = THEME_COPY[dashboardLocale(locale)];
  const [pref, setPref] = useState<ThemePreference>(() =>
    typeof window !== 'undefined' ? readStoredPreference() : 'system'
  );

  useEffect(() => {
    applyPreferenceToMeta(pref);
  }, [pref]);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        const next = readStoredPreference();
        setPref(next);
        applyPreferenceToMeta(next);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  function select(next: ThemePreference) {
    setPref(next);
    applyPreferenceToMeta(next);
    try {
      if (next === 'system') {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, next);
      }
    } catch {
      // Theme still applies to current page even if persistence is blocked
    }
  }

  const options: Array<{ id: ThemePreference; label: string }> = [
    { id: 'system', label: compact ? copy.compact : copy.system },
    { id: 'light', label: copy.light },
    { id: 'dark', label: copy.dark },
  ];

  return (
    <div
      role="group"
      aria-label={copy.label}
      className="inline-flex rounded-lg border border-line bg-elevated p-0.5 text-[11px]"
    >
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          aria-pressed={pref === opt.id}
          onClick={() => select(opt.id)}
          className={`rounded-md px-2 py-1 font-medium transition-colors cursor-pointer ${
            pref === opt.id
              ? 'bg-surface text-ink shadow-xs'
              : 'text-ink-muted hover:text-ink'
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
