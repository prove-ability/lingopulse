import { extractPlaceholders } from './interpolate.js';
import { getBaseLanguage, normalizeLocale } from './locale.js';

export type QaIssueType =
  | 'placeholder_mismatch'
  | 'glossary_violation'
  | 'length_overflow'
  | 'korean_josa';

export type QaSeverity = 'error' | 'warning';

export interface GlossaryRule {
  sourceTerm: string;
  targetLocale?: string | null;
  targetTerm?: string | null;
  doNotTranslate: boolean;
  toneRule?: string | null;
}

export interface QaFinding {
  type: QaIssueType;
  severity: QaSeverity;
  message: string;
  metadata?: Record<string, unknown>;
}

export interface TranslationQaInput {
  sourceText: string;
  targetText: string;
  targetLocale: string;
  expectedPlaceholders: string[];
  maxLength?: number | null;
  glossary?: GlossaryRule[];
}

/**
 * Matches a plain placeholder immediately followed by a hardcoded Korean particle
 * (e.g. `{name}이 `, `{planName}으로 `, `{item}을.`), suggesting `{var|이/가}` instead.
 */
const HARDCODED_KO_JOSA_PATTERN =
  /\{([a-zA-Z0-9_]+)\}(으로|로|이|가|을|를|은|는|과|와)(?=\s|[.,!?)\]}"']|$)/g;

// The wire format keeps bare SDK names. Keep i18next braces so the two
// syntaxes remain distinct even if the same name occurs in both forms.
function qaTokens(text: string, target: boolean): Set<string> {
  const found = new Set<string>();
  const sdk = text.replace(/\{\{([^{}]+)\}\}/g, (_, body: string) => {
    const name = body.split(',', 1)[0]!.trim().replace(/^-\s*/, '');
    if (name) found.add(`{{${name}}}`);
    return ' ';
  });
  // A particle selector alone emits only a particle. Plurals carry the value.
  const values = target ? sdk.replace(/\{\w+\|[^:{}|/]+\/[^:{}|/]+\}/g, ' ') : sdk;
  for (const name of extractPlaceholders(values)) found.add(name);
  return found;
}

/** Read the actual source, including variables absent from older stored lists. */
export function requiredPlaceholders(sourceText: string, expected: readonly string[] = []): string[] {
  const required = qaTokens(sourceText, false);
  for (const name of expected) {
    // Legacy extraction stored the inner name of {{name}} as an SDK variable.
    // If the source also uses {name}, it is already in the set independently.
    if (!required.has(`{{${name}}}`)) required.add(name);
  }
  return [...required];
}

export function missingPlaceholders(
  sourceText: string, targetText: string, expected: readonly string[] = []
): string[] {
  const required = requiredPlaceholders(sourceText, expected);
  if (!required.length) return [];
  const actual = qaTokens(targetText, true);
  return required.filter(name => !actual.has(name));
}

export function placeholderLabel(name: string): string {
  return name.startsWith('{{') ? name : `{${name}}`;
}

/**
 * Zero-cost deterministic translation QA engine shared by both the API and Dashboard.
 *
 * Checks:
 * 1. Missing placeholders (`error`, blocks production release)
 * 2. Glossary enforcement (`warning`: doNotTranslate terms & fixed target terms)
 * 3. Length overflow (`warning`: explicit `maxLength` or heuristic UI expansion > 2.2x)
 * 4. Hardcoded Korean josa after dynamic variables (`warning`: recommends `{var|이/가}` syntax)
 */
export function runTranslationQa(input: TranslationQaInput): QaFinding[] {
  const findings: QaFinding[] = [];
  const {
    sourceText,
    targetText,
    targetLocale,
    expectedPlaceholders,
    maxLength,
    glossary = [],
  } = input;

  // 1. Placeholder validation (release-blocking error)
  const missing = missingPlaceholders(sourceText, targetText, expectedPlaceholders);
  if (missing.length > 0) {
    findings.push({
      type: 'placeholder_mismatch',
      severity: 'error',
      message: `필수 변수 누락: ${missing.join(', ')}`,
      metadata: { missing },
    });
  }

  // 2. Glossary rules (case-insensitive substring match against sourceText)
  const sourceLower = sourceText.toLowerCase();
  const targetLower = targetText.toLowerCase();

  for (const rule of glossary) {
    const term = rule.sourceTerm.trim();
    if (!term) continue;
    if (rule.targetLocale) {
      const normRule = normalizeLocale(rule.targetLocale).toLowerCase();
      const normTarget = normalizeLocale(targetLocale).toLowerCase();
      const matchesExact = normRule === normTarget;
      const matchesBase = !normRule.includes('-') && normRule === getBaseLanguage(targetLocale);
      if (!matchesExact && !matchesBase) continue;
    }
    if (!sourceLower.includes(term.toLowerCase())) continue;

    if (rule.doNotTranslate) {
      if (!targetLower.includes(term.toLowerCase())) {
        findings.push({
          type: 'glossary_violation',
          severity: 'warning',
          message: `번역 금지 용어 '${term}'가 유지되지 않았습니다.`,
          metadata: { sourceTerm: term, doNotTranslate: true },
        });
      }
    } else if (rule.targetTerm && rule.targetTerm.trim()) {
      const expectedTarget = rule.targetTerm.trim();
      if (!targetLower.includes(expectedTarget.toLowerCase())) {
        findings.push({
          type: 'glossary_violation',
          severity: 'warning',
          message: `용어집 불일치: '${term}' → '${expectedTarget}' 권장`,
          metadata: { sourceTerm: term, expectedTarget },
        });
      }
    }
  }

  // 3. Length overflow (explicit maxLength or heuristic UI expansion)
  const targetLen = targetText.trim().length;
  const sourceLen = sourceText.trim().length;

  if (typeof maxLength === 'number' && maxLength > 0 && targetLen > maxLength) {
    findings.push({
      type: 'length_overflow',
      severity: 'warning',
      message: `최대 글자 수 초과 (${targetLen}자 / 제한 ${maxLength}자)`,
      metadata: { targetLen, maxLength },
    });
  } else if (
    sourceLen >= 4 &&
    targetLen > Math.max(Math.ceil(sourceLen * 2.2), sourceLen + 14)
  ) {
    findings.push({
      type: 'length_overflow',
      severity: 'warning',
      message: `원문 대비 길이 급증 (${sourceLen}자 → ${targetLen}자, UI 잘림 주의)`,
      metadata: { sourceLen, targetLen },
    });
  }

  // 4. Korean hardcoded josa hint after `{var}` (applies to `ko`, `ko-KR`, etc.)
  if (getBaseLanguage(targetLocale) === 'ko') {
    HARDCODED_KO_JOSA_PATTERN.lastIndex = 0;
    const hardcodedMatches: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = HARDCODED_KO_JOSA_PATTERN.exec(targetText)) !== null) {
      hardcodedMatches.push(`${match[0]}`);
    }
    if (hardcodedMatches.length > 0) {
      findings.push({
        type: 'korean_josa',
        severity: 'warning',
        message: `변수 뒤 고정 조사 감지 (${hardcodedMatches.join(', ')}) → {변수|이/가} 문법 권장`,
        metadata: { matches: hardcodedMatches },
      });
    }
  }

  return findings;
}
