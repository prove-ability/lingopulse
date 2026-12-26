import { UI_LOCALE_OPTIONS, type UiLocale } from '../../lib/uiLocale';

interface UiLocaleSelectProps {
  value: UiLocale;
  onChange: (next: UiLocale) => void;
}

/**
 * Compact 6-language global UI switcher (KO / EN / JA / 简体中文 / ES / DE).
 */
export function UiLocaleSelect({ value, onChange }: UiLocaleSelectProps) {
  return (
    <label className="inline-flex items-center gap-1 rounded-lg border border-line bg-elevated px-2 py-1 text-[11px] font-medium text-ink">
      <span aria-hidden="true" className="text-xs leading-none">
        🌐
      </span>
      <select
        aria-label="Interface language"
        value={value}
        onChange={(e) => onChange(e.target.value as UiLocale)}
        className="cursor-pointer bg-transparent pr-0.5 text-[11px] font-medium text-ink outline-none"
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
    </label>
  );
}
