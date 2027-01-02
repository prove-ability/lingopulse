import { describe, expect, it } from 'vitest';
import { interpolate } from '@lingopulse/core';
import { LingoPulseApiError, type StringItem } from '../api.js';
import { APP_COPY } from '../dashboardMessages.js';
import { experimentDraft, experimentError } from '../experimentCopy.js';

const item: StringItem = {
  id: 'id', namespace: 'common', key: 'price', contextNote: null, maxLength: null,
  // Legacy metadata omitted the SDK variable and stored the i18next inner name.
  placeholders: ['price'], lastSeenAt: null, updatedAt: '',
  translations: {
    en: { value: 'Hello {name}, {{price, number}}', version: 1, status: 'draft' },
    ko: { value: '{name}님 {{price}}', version: 1, status: 'draft' },
  },
  qa: { findings: {}, missingPlaceholders: {} },
};

describe('A/B copy', () => {
  it('prefills only the matching translation and keeps both variants on the selected locales', () => {
    const draft = experimentDraft(item, 'en', ['ko', 'es'], {
      'control.en': 'stale', 'treatment.en': 'stale',
      'treatment.ko': '  {name}님, {{price}}  ',
      'control.es': '{name} {{price}}', 'treatment.es': 'Hola {name}, {{- price}}',
    });
    expect(draft.invalid).toBeUndefined();
    expect(draft.payload).toEqual([
      { variantKey: 'control', weight: 50, isControl: true, messages: { ko: '{name}님 {{price}}', es: '{name} {{price}}' } },
      { variantKey: 'treatment', weight: 50, isControl: false, messages: { ko: '{name}님, {{price}}', es: 'Hola {name}, {{- price}}' } },
    ]);
  });

  it('validates all fields against the default source even when it is not targeted', () => {
    const draft = experimentDraft(item, 'en', ['ko', 'es'], {
      'treatment.ko': '{name|이/가} {price}', 'treatment.es': '   ',
    });
    expect(draft.required).toEqual(['{{price}}', '{name}']);
    expect(draft.invalid).toMatchObject({ name: 'treatment.ko', missing: draft.required });
    expect(draft.rows[1]!.fields[0]).toMatchObject({ name: 'control.es', value: '', invalid: true });
    expect(draft.rows[1]!.fields[1]).toMatchObject({ name: 'treatment.es', invalid: true });
  });

  it('preserves edits when reselecting a locale and checks them again after a source refresh', () => {
    const edits = { 'treatment.en': 'Hi {name}, {{price}}', 'treatment.ko': '{name}님' };
    const initial = experimentDraft(item, 'en', ['en', 'ko'], edits);
    expect(initial.invalid).toMatchObject({ name: 'treatment.ko', missing: ['{{price}}'] });
    const english = experimentDraft(item, 'en', ['en'], edits);
    expect(english.invalid).toBeUndefined();
    expect(english.payload[1]!.messages).toEqual({ en: edits['treatment.en'] });
    const refreshed = { ...item, translations: {
      ...item.translations, en: { ...item.translations.en!, value: '{name}, {{price}} {currency}', version: 2 },
    } };
    const draft = experimentDraft(refreshed, 'en', ['en', 'ko'], edits);
    expect(draft.payload[0]!.messages.en).toBe(refreshed.translations.en.value);
    expect(draft.payload[1]!.messages.ko).toBe(edits['treatment.ko']);
    expect(draft.invalid).toMatchObject({ name: 'treatment.en', value: edits['treatment.en'], missing: ['{currency}'] });
  });

  it.each(['en', 'ko', 'zh-Hans', 'zh-Hant'])('translates server diagnostics in %s without changing variable syntax', locale => {
    const t: Parameters<typeof experimentError>[1] = (key, values) =>
      interpolate(APP_COPY[locale]!.dashboard![key]!, values, locale);
    const error = (reason: string) => new LingoPulseApiError('raw error', 422, {
      code: 'EXPERIMENT_QA_FAILED', issues: [
        { key: 'common:price', locale: 'es', variantKey: 'treatment', reason, missing: ['name', '{{price}}'] },
      ],
    });
    const location = 'A/B · common:price · es · treatment · ';
    expect(experimentError(error('missing_placeholders'), t))
      .toBe(location + t('exp.missing', { vars: '{name}, {{price}}' }));
    expect(experimentError(error('missing_source'), t)).toBe(location + t('exp.source'));
    expect(experimentError(error('invalid_locale'), t)).toBe(location + t('exp.invalidLocales'));
    expect(experimentError(error('empty_message'), t)).toBe(location + t('exp.emptyCopy'));
    expect(experimentError(new LingoPulseApiError('Ordinary QA', 422, []), t)).toBeUndefined();
  });
});
