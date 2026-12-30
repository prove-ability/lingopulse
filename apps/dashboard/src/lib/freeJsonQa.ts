import {
  extractPlaceholders,
  flattenMessages,
  runTranslationQa,
  type QaFinding,
} from '@lingopulse/core';
import { dashboardLocale, type DashboardLocale, type UiLocale } from './uiLocale';

export const TARGET_LOCALES = ['ko', 'ja', 'en', 'de', 'zh-Hans', 'zh-Hant'] as const;
export type TargetLocale = (typeof TARGET_LOCALES)[number];

const en = {
  source: 'Source JSON',
  target: 'Target JSON',
  object: ' must be an object ({}).',
  syntax: ' syntax error',
  empty: 'No keys to check. Add messages to the source JSON.',
  missing: 'Target key is missing or empty.',
  placeholders: 'Missing or changed placeholders: ',
  overflow: (lengths: string) => `Translation may overflow the UI (${lengths} characters).`,
  particle: 'Hardcoded Korean particle. Use this LingoPulse syntax instead.',
};

const diagnostics: Record<DashboardLocale, typeof en> = {
  en,
  ko: {
    source: '원본 JSON',
    target: '번역 JSON',
    object: '은 객체({}) 형태여야 합니다.',
    syntax: ' 문법 오류',
    empty: '검사할 번역 키가 없습니다. 원본 JSON에 문구를 추가해 주세요.',
    missing: '번역 키가 누락되었거나 값이 비어 있습니다.',
    placeholders: '필수 변수 누락 또는 형식 변경: ',
    overflow: (lengths) => `원문 대비 길이 급증 (${lengths}자, UI 잘림 주의)`,
    particle: '변수 뒤 고정 조사 감지. 다음 표현을 사용하세요.',
  },
  'zh-Hans': {
    source: '原文 JSON',
    target: '译文 JSON',
    object: ' 的顶层必须是对象（{}）。',
    syntax: ' 语法错误',
    empty: '没有可检查的键。请在原文 JSON 中添加文案。',
    missing: '译文中缺少该键或键值为空。',
    placeholders: '占位符缺失或格式已更改：',
    overflow: (lengths) => `译文可能超出显示区域（${lengths} 个字符）。`,
    particle: '变量后使用了固定的韩语助词。请改用以下写法。',
  },
  'zh-Hant': {
    source: '原文 JSON',
    target: '譯文 JSON',
    object: ' 的最外層必須是物件（{}）。',
    syntax: ' 語法錯誤',
    empty: '沒有可檢查的鍵。請在原文 JSON 中新增文案。',
    missing: '譯文中缺少這個鍵或鍵值為空。',
    placeholders: '缺少預留位置或格式已變更：',
    overflow: (lengths) => `譯文可能超出顯示範圍（${lengths} 個字元）。`,
    particle: '變數後使用了固定的韓語助詞。請改用以下寫法。',
  },
};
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

function parse(json: string, side: 'source' | 'target', language: DashboardLocale) {
  const copy = diagnostics[language];
  const label = copy[side];
  try {
    const obj: unknown = JSON.parse(json);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return label + copy.object;
    }
    return flattenMessages(obj as Record<string, unknown>);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    if (language === 'zh-Hans' || language === 'zh-Hant') {
      const at = /line (\d+) column (\d+)/i.exec(detail);
      return label + copy.syntax + (at ? `（${at[1]}, ${at[2]}）` : '。');
    }
    return `${label}${copy.syntax}: ${detail}`;
  }
}

export function countLabel(count: number, noun: 'key' | 'error' | 'warning', locale: UiLocale = 'en') {
  if (locale === 'ko') {
    return { key: `총 ${count}개 키`, error: `치명 오류 ${count}건`, warning: `경고 ${count}건` }[noun];
  }
  if (locale === 'zh-Hans') {
    return `${count} ${{ key: '个键', error: '个错误', warning: '条警告' }[noun]}`;
  }
  if (locale === 'zh-Hant') {
    return `${count} ${{ key: '個鍵', error: '個錯誤', warning: '則警告' }[noun]}`;
  }
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

export function analyzeJson(
  source: string,
  target: string,
  targetLocale: TargetLocale,
  locale: UiLocale
): Analysis {
  const language = dashboardLocale(locale);
  const copy = diagnostics[language];
  const src = parse(source, 'source', language);
  if (typeof src === 'string') return { state: 'invalid', message: src };
  const tgt = parse(target, 'target', language);
  if (typeof tgt === 'string') return { state: 'invalid', message: tgt };
  const entries = Object.entries(src);
  if (!entries.length) {
    return {
      state: 'empty',
      message: copy.empty,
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
        message: copy.missing,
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
        message: copy.placeholders + missing.join(', '),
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
          message: copy.overflow(lengths),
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
          message: copy.particle,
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
