import { UI_LOCALE_OPTIONS, type UiLocale } from '../../lib/uiLocale';

interface UiLocaleSelectProps {
  value: UiLocale;
  onChange: (next: UiLocale) => void;
}

/**
 * Compact 6-language global UI switcher (KO / EN / JA / 简体中文 / ES / DE).
 * Uses crisp monochrome SVGs + `appearance-none` so icon, label, and chevron stay
 * pixel-centered across Windows, macOS, and CJK/Latin font metrics.
 */
export function UiLocaleSelect({ value, onChange }: UiLocaleSelectProps) {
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
        aria-label="Interface language"
        value={value}
        onChange={(e) => onChange(e.target.value as UiLocale)}
        className="h-full cursor-pointer appearance-none bg-transparent pl-1.5 pr-6 text-[11px] font-medium leading-none text-ink outline-none"
      >
        {UI_LOCALE_OPTIONS.map((opt) => (
          <option
            key={opt.code}
            value={opt.code}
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
