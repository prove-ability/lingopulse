import { useMemo, useState } from 'react';
import {
  extractPlaceholders,
  flattenMessages,
  runTranslationQa,
  type QaFinding,
} from '@lingopulse/core';
import type { UiLocale } from '../lib/uiLocale';
import { Badge, Button, Card, TextArea } from './ui';

interface FreeJsonQaToolProps {
  locale: UiLocale;
  onStartAuth: () => void;
}

const SAMPLE_SOURCE_JSON = JSON.stringify(
  {
    checkout: {
      cta: 'Start with {planName} now',
      priceSummary: 'Billed {amount} per {cycle}',
      cancelNote: 'Cancel anytime in settings',
    },
  },
  null,
  2
);

const SAMPLE_TARGET_JSON = JSON.stringify(
  {
    checkout: {
      cta: '{planName}으로 지금 바로 시작하기',
      priceSummary: '{cycle}마다 결제됩니다',
    },
  },
  null,
  2
);

interface QaRowResult {
  key: string;
  severity: 'error' | 'warning';
  code: string;
  message: string;
}

type AnalysisResult =
  | { parseError: string }
  | {
      parseError: null;
      totalKeys: number;
      errorCount: number;
      warningCount: number;
      rows: QaRowResult[];
    };

/**
 * 100% client-side Lead Magnet tool powered directly by `@lingopulse/core`.
 * Checks i18next / JSON files for missing keys, missing placeholders, Korean hardcoded josa,
 * and extreme length expansion — zero server cost, zero login required.
 */
export function FreeJsonQaTool({ locale, onStartAuth }: FreeJsonQaToolProps) {
  const [sourceJson, setSourceJson] = useState(SAMPLE_SOURCE_JSON);
  const [targetJson, setTargetJson] = useState(SAMPLE_TARGET_JSON);
  const [targetLocale, setTargetLocale] = useState<'ko' | 'ja' | 'en' | 'de'>('ko');

  const analysis = useMemo<AnalysisResult>(() => {
    let sourceFlat: Record<string, string>;
    let targetFlat: Record<string, string>;
    try {
      const parsedSource = JSON.parse(sourceJson) as unknown;
      if (!parsedSource || typeof parsedSource !== 'object' || Array.isArray(parsedSource)) {
        return { parseError: locale === 'ko' ? '원본 JSON은 객체({}) 형태여야 합니다.' : 'Source JSON must be an object ({}).' };
      }
      sourceFlat = flattenMessages(parsedSource as Record<string, unknown>);
    } catch (err) {
      return {
        parseError:
          (locale === 'ko' ? '원본 JSON 문법 오류: ' : 'Source JSON syntax error: ') +
          (err instanceof Error ? err.message : String(err)),
      };
    }

    try {
      const parsedTarget = JSON.parse(targetJson) as unknown;
      if (!parsedTarget || typeof parsedTarget !== 'object' || Array.isArray(parsedTarget)) {
        return { parseError: locale === 'ko' ? '번역 JSON은 객체({}) 형태여야 합니다.' : 'Target JSON must be an object ({}).' };
      }
      targetFlat = flattenMessages(parsedTarget as Record<string, unknown>);
    } catch (err) {
      return {
        parseError:
          (locale === 'ko' ? '번역 JSON 문법 오류: ' : 'Target JSON syntax error: ') +
          (err instanceof Error ? err.message : String(err)),
      };
    }

    const rows: QaRowResult[] = [];
    const sourceKeys = Object.keys(sourceFlat);

    for (const key of sourceKeys) {
      const srcVal = sourceFlat[key] ?? '';
      const tgtVal = targetFlat[key];

      if (tgtVal === undefined || tgtVal.trim() === '') {
        rows.push({
          key,
          severity: 'error',
          code: 'missing_key',
          message:
            locale === 'ko'
              ? '번역 JSON에 해당 키가 누락되었습니다.'
              : 'Key is missing in target JSON.',
        });
        continue;
      }

      const findings: QaFinding[] = runTranslationQa({
        sourceText: srcVal,
        targetText: tgtVal,
        targetLocale,
        expectedPlaceholders: extractPlaceholders(srcVal),
      });

      for (const f of findings) {
        rows.push({
          key,
          severity: f.severity,
          code: f.type,
          message: f.message,
        });
      }
    }

    return {
      parseError: null,
      totalKeys: sourceKeys.length,
      errorCount: rows.filter((r) => r.severity === 'error').length,
      warningCount: rows.filter((r) => r.severity === 'warning').length,
      rows,
    };
  }, [sourceJson, targetJson, targetLocale, locale]);

  const isKo = locale === 'ko';

  return (
    <Card id="json-qa" className="scroll-mt-24 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="success">{isKo ? '무료 도구 · 로그인 불필요' : 'FREE TOOL · NO SIGNUP'}</Badge>
            <span className="font-mono text-[11px] text-ink-faint">
              100% Client-side · @lingopulse/core
            </span>
          </div>
          <h2 className="mt-2 text-lg font-bold tracking-tight text-ink">
            {isKo
              ? 'i18next / JSON 번역 QA 무료 검사기'
              : 'Free i18next / JSON Translation QA Checker'}
          </h2>
          <p className="mt-1 text-xs text-ink-muted">
            {isKo
              ? '원본 JSON과 번역 JSON을 붙여넣으면 누락 키, 변수({var}) 깨짐, 한국어 하드코딩 조사({planName}으로), 길이 폭주를 브라우저에서 즉시 검출합니다.'
              : 'Paste your source and target JSON to instantly catch missing keys, broken {placeholders}, Korean particle bugs, and length blowups right in your browser.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-line bg-elevated p-0.5 text-xs">
            {(['ko', 'ja', 'en', 'de'] as const).map((loc) => (
              <button
                key={loc}
                type="button"
                onClick={() => setTargetLocale(loc)}
                className={`cursor-pointer rounded-md px-2.5 py-1 font-mono transition-colors ${
                  targetLocale === loc
                    ? 'bg-surface font-semibold text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {loc}
              </button>
            ))}
          </div>
          <Button
            variant="secondary"
            size="xs"
            onClick={() => {
              setSourceJson(SAMPLE_SOURCE_JSON);
              setTargetJson(SAMPLE_TARGET_JSON);
              setTargetLocale('ko');
            }}
          >
            {isKo ? '오류 샘플 다시 불러오기' : 'Reset sample'}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <label
            htmlFor="json-qa-source"
            className="mb-1.5 block font-mono text-xs font-medium text-ink-muted"
          >
            {isKo ? '원본 JSON (en.json)' : 'Source JSON (en.json)'}
          </label>
          <TextArea
            id="json-qa-source"
            rows={7}
            className="font-mono text-xs leading-relaxed"
            value={sourceJson}
            onChange={(e) => setSourceJson(e.target.value)}
            spellCheck={false}
          />
        </div>
        <div>
          <label
            htmlFor="json-qa-target"
            className="mb-1.5 block font-mono text-xs font-medium text-ink-muted"
          >
            {isKo ? `번역 JSON (${targetLocale}.json)` : `Target JSON (${targetLocale}.json)`}
          </label>
          <TextArea
            id="json-qa-target"
            rows={7}
            className="font-mono text-xs leading-relaxed"
            value={targetJson}
            onChange={(e) => setTargetJson(e.target.value)}
            spellCheck={false}
          />
        </div>
      </div>

      {analysis.parseError !== null ? (
        <div className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger">
          {analysis.parseError}
        </div>
      ) : (
        <div className="space-y-3 rounded-xl border border-line bg-canvas p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge tone="neutral">
                {isKo ? `총 ${analysis.totalKeys}개 키` : `${analysis.totalKeys} keys`}
              </Badge>
              <Badge tone={analysis.errorCount > 0 ? 'danger' : 'success'}>
                {isKo ? `치명 오류 ${analysis.errorCount}건` : `${analysis.errorCount} errors`}
              </Badge>
              <Badge tone={analysis.warningCount > 0 ? 'warning' : 'success'}>
                {isKo ? `경고 ${analysis.warningCount}건` : `${analysis.warningCount} warnings`}
              </Badge>
            </div>
            <Button size="xs" onClick={onStartAuth}>
              {isKo ? '매 배포마다 자동 차단하기 →' : 'Automate on every release →'}
            </Button>
          </div>

          {analysis.rows && analysis.rows.length === 0 ? (
            <p className="text-xs font-medium text-success">
              {isKo
                ? '✓ 모든 키가 정상입니다! 변수 누락·조사 오류·길이 초과가 발견되지 않았습니다.'
                : '✓ All keys passed! No missing keys, broken placeholders, or QA warnings found.'}
            </p>
          ) : (
            <ul className="space-y-2">
              {(analysis.rows ?? []).map((row, idx) => (
                <li
                  key={`${row.key}-${row.code}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={row.severity === 'error' ? 'danger' : 'warning'}>
                      {row.code}
                    </Badge>
                    <code className="font-mono font-semibold text-ink">{row.key}</code>
                  </div>
                  <span className="text-ink-muted">{row.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}
