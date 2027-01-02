import { missingPlaceholders } from '@lingopulse/core';
import { validBundlePart } from './delivery.js';

interface Issue {
  reason: 'missing_source' | 'invalid_variant' | 'missing_locale' | 'invalid_locale' | 'empty_message' | 'missing_placeholders';
  variantKey?: string;
  locale?: string;
  missing?: string[];
}

interface ExperimentCopy {
  key: string;
  sourceText?: string | null;
  placeholders?: string[];
  supportedLocales: string[];
  variants: { variantKey: string; messages: Record<string, string> }[];
  experimentId?: string;
}

// Validate a complete locale matrix. A variant must never silently fall back
// to another language, and all arms must be eligible for the same visitors.
export function experimentQa(input: ExperimentCopy) {
  const { key, experimentId, sourceText, placeholders, supportedLocales, variants } = input;
  const issues: Issue[] = [];
  const locales = new Set<string>();
  const keys = new Set<string>();
  if (!sourceText?.trim()) issues.push({ reason: 'missing_source' });
  if (variants.length < 2) issues.push({ reason: 'invalid_variant' });

  for (const { variantKey, messages } of variants) {
    if (!variantKey.trim() || keys.has(variantKey.trim()) || !messages ||
        typeof messages !== 'object' || Array.isArray(messages) || !Object.keys(messages).length) {
      issues.push({ reason: 'invalid_variant', variantKey });
      continue;
    }
    keys.add(variantKey.trim());
    for (const [locale, value] of Object.entries(messages)) {
      const entry = { variantKey, locale };
      if (!validBundlePart(locale) || !supportedLocales.includes(locale)) {
        issues.push({ ...entry, reason: 'invalid_locale' });
        continue;
      }
      locales.add(locale);
      if (typeof value !== 'string') {
        issues.push({ ...entry, reason: 'invalid_variant' });
      } else if (!value.trim()) {
        issues.push({ ...entry, reason: 'empty_message' });
      } else if (sourceText) {
        const missing = missingPlaceholders(sourceText, value, placeholders);
        if (missing.length) issues.push({ ...entry, reason: 'missing_placeholders', missing });
      }
    }
  }

  if (!issues.length) {
    for (const { variantKey, messages } of variants) {
      for (const locale of locales) {
        if (!Object.hasOwn(messages, locale)) issues.push({ reason: 'missing_locale', variantKey, locale });
      }
    }
  }
  if (issues.length) return {
    ok: false, error: 'Experiment validation failed',
    details: {
      code: 'EXPERIMENT_QA_FAILED',
      issues: issues.map(issue => ({ key, experimentId, ...issue })),
    },
  };
}
