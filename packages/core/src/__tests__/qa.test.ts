import { describe, expect, it } from 'vitest';
import { placeholderCases } from '../../../../tests/placeholder-cases.js';
import { missingPlaceholders, requiredPlaceholders, runTranslationQa } from '../qa.js';

describe('source-aware placeholder QA', () => {
  it.each(placeholderCases)('compares %s with %s', (sourceText, targetText, expected) => {
    expect(missingPlaceholders(sourceText, targetText)).toEqual(expected);
    const errors = runTranslationQa({ sourceText, targetText, expectedPlaceholders: [], targetLocale: 'en' })
      .filter(f => f.type === 'placeholder_mismatch');
    expect(errors.map(f => f.metadata?.missing)).toEqual(expected.length ? [expected] : []);
  });

  it('recovers i18next syntax from source while retaining extra stored requirements', () => {
    const source = '{{price}} {{user.name}}';
    const stored = ['price', 'ref', 'ref'];
    expect(requiredPlaceholders(source, stored)).toEqual(['{{price}}', '{{user.name}}', 'ref']);
    expect(missingPlaceholders(source, '{{ price, number }} {{user.name}}', stored)).toEqual(['ref']);
    expect(missingPlaceholders('', '{{ref}}', ['ref'])).toEqual(['ref']);
  });
});

describe('runTranslationQa', () => {
  it('flags missing placeholders as release-blocking errors', () => {
    const findings = runTranslationQa({
      sourceText: 'Start with {planName} ({seats} seats)',
      targetText: '{planName} 시작하기',
      targetLocale: 'ko',
      expectedPlaceholders: ['planName', 'seats'],
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]?.type).toBe('placeholder_mismatch');
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.metadata).toEqual({ missing: ['seats'] });
  });

  it('enforces doNotTranslate and fixed targetTerm glossary rules', () => {
    const findings = runTranslationQa({
      sourceText: 'Open LingoPulse Workspace settings',
      targetText: '링고펄스 작업공간 설정 열기',
      targetLocale: 'ko',
      expectedPlaceholders: [],
      glossary: [
        { sourceTerm: 'LingoPulse', doNotTranslate: true },
        {
          sourceTerm: 'Workspace',
          targetLocale: 'ko',
          targetTerm: '워크스페이스',
          doNotTranslate: false,
        },
        {
          sourceTerm: 'Workspace',
          targetLocale: 'ja',
          targetTerm: 'ワークスペース',
          doNotTranslate: false,
        },
      ],
    });

    const types = findings.map((f) => f.type);
    expect(types).toEqual(['glossary_violation', 'glossary_violation']);
    expect(findings[0]?.message).toContain('LingoPulse');
    expect(findings[1]?.message).toContain('워크스페이스');
  });

  it('flags explicit maxLength violations and heuristic UI expansion warnings', () => {
    const explicit = runTranslationQa({
      sourceText: 'Save',
      targetText: '변경 사항 모두 저장하기',
      targetLocale: 'ko',
      expectedPlaceholders: [],
      maxLength: 8,
    });
    expect(explicit.some((f) => f.type === 'length_overflow')).toBe(true);

    const heuristic = runTranslationQa({
      sourceText: '요금제 안내',
      targetText: 'Comprehensive Subscription Pricing & Enterprise Plans Overview',
      targetLocale: 'en',
      expectedPlaceholders: [],
    });
    expect(heuristic.some((f) => f.type === 'length_overflow')).toBe(true);
  });

  it('detects hardcoded Korean particles immediately after dynamic variables', () => {
    const findings = runTranslationQa({
      sourceText: 'Start with {planName}',
      targetText: '{planName}으로 시작하기',
      targetLocale: 'ko',
      expectedPlaceholders: ['planName'],
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]?.type).toBe('korean_josa');
    expect(findings[0]?.severity).toBe('warning');
  });

  it('returns zero findings when dynamic Korean josa syntax is used properly', () => {
    const findings = runTranslationQa({
      sourceText: 'Start with {planName}',
      targetText: '{planName} {planName|으로/로} 시작하기',
      targetLocale: 'ko',
      expectedPlaceholders: ['planName'],
    });

    expect(findings).toEqual([]);
  });
});
