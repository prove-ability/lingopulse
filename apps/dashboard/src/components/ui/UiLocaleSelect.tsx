import { dashboardLocale, UI_LOCALE_OPTIONS, type UiLocale } from '../../lib/uiLocale';

interface UiLocaleSelectProps {
  value: UiLocale;
  onChange: (next: UiLocale) => void;
  dashboard?: boolean;
}

/**
 * Compact global UI switcher.
 * Uses crisp monochrome SVGs + `appearance-none` so icon, label, and chevron stay
 * pixel-centered across Windows, macOS, and CJK/Latin font metrics.
 */
export function UiLocaleSelect({ value, onChange, dashboard }: UiLocaleSelectProps) {
  return (
    <div className="relative inline-flex h-[30px] items-center rounded-lg border border-line bg-elevated text-ink transition-colors hover:border-line-strong">
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="pointer-events-none ml-2.5 shrink-0 text-ink-muted"
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M2 12h20" />
        <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </svg>

      <select
        aria-label={{ ko: '화면 언어', en: 'Interface language', 'zh-Hans': '界面语言', 'zh-Hant': '介面語言', de: 'Sprache', es: 'Idioma', ja: '表示言語' }[value]}
        value={value}
        onChange={(e) => onChange(e.target.value as UiLocale)}
        className="h-full cursor-pointer appearance-none bg-transparent pl-1.5 pr-6 text-[11px] font-medium leading-none text-ink focus-visible:outline-2 focus-visible:outline-brand"
      >
        {UI_LOCALE_OPTIONS.filter((opt) => !dashboard || dashboardLocale(opt.code) === opt.code).map((opt) => (
          <option
            key={opt.code}
            value={opt.code}
            lang={opt.code}
            className="bg-surface text-ink"
          >
            {opt.label}
          </option>
        ))}
      </select>

      <svg
        width="11"
        height="11"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="pointer-events-none absolute right-2 text-ink-muted"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </div>
  );
}
