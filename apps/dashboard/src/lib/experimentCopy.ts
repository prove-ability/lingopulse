import { missingPlaceholders, placeholderLabel, requiredPlaceholders } from '@lingopulse/core';
import { LingoPulseApiError, type StringItem } from './api';
import type { useDashboardCopy } from './dashboardMessages';

type Translate = ReturnType<typeof useDashboardCopy>['t'];
const variants = ['control', 'treatment'] as const;

export function experimentDraft(
  item: StringItem, defaultLocale: string, locales: string[], edits: Record<string, string>,
) {
  const source = item.translations[defaultLocale]?.value ?? '';
  const required = requiredPlaceholders(source, item.placeholders).map(placeholderLabel);
  const rows = locales.map(locale => ({
    locale,
    fields: variants.map(variant => {
      const name = `${variant}.${locale}`;
      const value = edits[name] ?? (variant === 'control' ? item.translations[locale]?.value ?? '' : '');
      const missing = missingPlaceholders(source, value, item.placeholders).map(placeholderLabel);
      return { variant, name, value, missing, invalid: !value.trim() || !!missing.length };
    }),
  }));
  const invalid = rows.flatMap(row => row.fields).find(field => field.invalid);
  const payload = variants.map((variantKey, index) => ({
    variantKey, weight: 50, isControl: variantKey === 'control',
    messages: Object.fromEntries(rows.map(({ locale, fields }) => [locale, fields[index]!.value.trim()])),
  }));
  return { rows, required, invalid, payload, source };
}

// Preserve ordinary translation 422s. Only the structured experiment diagnostics
// can be rendered with a locale, variant and placeholder syntax.
export function experimentError(error: unknown, t: Translate): string | undefined {
  if (!(error instanceof LingoPulseApiError) || error.status !== 422) return;
  const details = error.details as { code?: unknown; issues?: unknown } | undefined;
  if (details?.code !== 'EXPERIMENT_QA_FAILED') return;
  if (!Array.isArray(details.issues)) return t('exp.invalid');
  const issue = details.issues[0];
  if (!issue || typeof issue.key !== 'string') return t('exp.invalid');
  const location = [issue.key, issue.locale, issue.variantKey].filter(v => typeof v === 'string' && v);
  let message: string;
  switch (issue.reason) {
    case 'missing_placeholders': {
      const missing: unknown[] = Array.isArray(issue.missing) ? issue.missing : [];
      const vars = missing.filter((name): name is string => typeof name === 'string').map(placeholderLabel);
      message = vars.length ? t('exp.missing', { vars: vars.join(', ') }) : t('exp.invalid');
      break;
    }
    case 'invalid_locale':
    case 'missing_locale': message = t('exp.invalidLocales'); break;
    case 'missing_source': message = t('exp.source'); break;
    case 'empty_message': message = t('exp.emptyCopy'); break;
    default: message = t('exp.invalid');
  }
  return ['A/B', ...location, message].join(' · ');
}
