import {
  extractPlaceholders,
  flattenMessages,
  runTranslationQa,
  type QaFinding,
} from '@lingopulse/core';
import type { UiLocale } from './uiLocale';

export type TargetLocale = 'ko' | 'ja' | 'en' | 'de';
interface QaRow {
  key: string;
  severity: QaFinding['severity'];
  code: QaFinding['type'] | 'missing_key';
  message: string;
  suggestions?: string[];
}

type Analysis =
  | { state: 'invalid' | 'empty'; message: string }
  | {
      state: 'checked';
      totalKeys: number;
      errorCount: number;
      warningCount: number;
      rows: QaRow[];
    };

const pairs: Record<string, string> = {
  이: '이/가',
  가: '이/가',
  은: '은/는',
  는: '은/는',
  을: '을/를',
  를: '을/를',
  과: '과/와',
  와: '과/와',
  으로: '으로/로',
  로: '으로/로',
};

// Consume i18next tokens first so their inner braces cannot satisfy a LingoPulse variable.
function tokens(text: string, side: 'source' | 'target'): Set<string> {
  const found = new Set<string>();
  const rest = text.replace(/\{\{([^{}]+)\}\}/g, (_, body: string) => {
    const name = body.split(',', 1)[0]?.trim().replace(/^-\s*/, '');
    if (name) found.add(`{{${name}}}`);
    return ' ';
  });
  // A particle selector emits only a particle, not the substituted value.
  const values = side === 'target' ? rest.replace(/\{\w+\|[^:{}|/]+\/[^:{}|/]+\}/g, ' ') : rest;
  for (const name of extractPlaceholders(values)) found.add(`{${name}}`);
  return found;
}

function parse(json: string, label: string, ko: boolean) {
  try {
    const obj: unknown = JSON.parse(json);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return ko ? `${label}은 객체({}) 형태여야 합니다.` : `${label} must be an object ({}).`;
    }
    return flattenMessages(obj as Record<string, unknown>);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return `${label} ${ko ? '문법 오류' : 'syntax error'}: ${detail}`;
  }
}

export function countLabel(count: number, noun: 'key' | 'error' | 'warning') {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

export function analyzeJson(
  source: string,
  target: string,
  targetLocale: TargetLocale,
  locale: UiLocale
): Analysis {
  const ko = locale === 'ko';
  const src = parse(source, ko ? '원본 JSON' : 'Source JSON', ko);
  if (typeof src === 'string') return { state: 'invalid', message: src };
  const tgt = parse(target, ko ? '번역 JSON' : 'Target JSON', ko);
  if (typeof tgt === 'string') return { state: 'invalid', message: tgt };
  const entries = Object.entries(src);
  if (!entries.length) {
    return {
      state: 'empty',
      message: ko
        ? '검사할 번역 키가 없습니다. 원본 JSON에 문구를 추가해 주세요.'
        : 'No keys to check. Add messages to the source JSON.',
    };
  }

  const rows: QaRow[] = [];
  for (const [key, sourceText] of entries) {
    const targetText = Object.hasOwn(tgt, key) ? tgt[key] : undefined;
    if (!targetText?.trim()) {
      rows.push({
        key,
        severity: 'error',
        code: 'missing_key',
        message: ko
          ? '번역 키가 누락되었거나 값이 비어 있습니다.'
          : 'Target key is missing or empty.',
      });
      continue;
    }

    const actual = tokens(targetText, 'target');
    const missing = [...tokens(sourceText, 'source')].filter((token) => !actual.has(token));
    if (missing.length) {
      rows.push({
        key,
        severity: 'error',
        code: 'placeholder_mismatch',
        message:
          (ko ? '필수 변수 누락 또는 형식 변경: ' : 'Missing or changed placeholders: ') +
          missing.join(', '),
      });
    }

    // Variable syntax is checked above. Keep the core length and Korean-particle rules.
    const findings = runTranslationQa({
      sourceText,
      targetText,
      targetLocale,
      expectedPlaceholders: [],
    });
    for (const { type, severity, metadata } of findings) {
      if (type === 'length_overflow') {
        const lengths = `${metadata?.sourceLen} → ${metadata?.targetLen}`;
        rows.push({
          key,
          severity,
          code: type,
          message: ko
            ? `원문 대비 길이 급증 (${lengths}자, UI 잘림 주의)`
            : `Translation may overflow the UI (${lengths} characters).`,
        });
      } else if (type === 'korean_josa') {
        const matches = Array.isArray(metadata?.matches) ? metadata.matches : [];
        const suggestions = [...new Set<string>(matches)].map((match) =>
          match.replace(
            /^\{(\w+)\}(.+)$/,
            (_, name: string, particle: string) => `{${name}}{${name}|${pairs[particle]}}`
          )
        );
        rows.push({
          key,
          severity,
          code: type,
          suggestions,
          message: ko
            ? '변수 뒤 고정 조사 감지. 다음 표현을 사용하세요.'
            : 'Hardcoded Korean particle. Use this LingoPulse syntax instead.',
        });
      }
    }
  }
  const errorCount = rows.filter((row) => row.severity === 'error').length;
  return {
    state: 'checked',
    totalKeys: entries.length,
    errorCount,
    warningCount: rows.length - errorCount,
    rows,
  };
}
