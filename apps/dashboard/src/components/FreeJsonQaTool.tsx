import { useMemo, useState } from 'react';
import { analyzeJson, countLabel, type TargetLocale } from '../lib/freeJsonQa';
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

function Suggestion({ value, ko }: { value: string; ko: boolean }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <code className="select-all text-ink">{value}</code>
      <Button size="xs" variant="secondary" className="min-h-11 lg:min-h-0" onClick={copy}>
        {status === 'copied' ? (ko ? '복사됨' : 'Copied') : ko ? '복사' : 'Copy'}
      </Button>
      {status === 'failed' && (
        <span role="status">
          {ko ? '문구를 선택해 직접 복사해 주세요.' : 'Select the text to copy it manually.'}
        </span>
      )}
    </div>
  );
}

export function FreeJsonQaTool({ locale, onStartAuth }: FreeJsonQaToolProps) {
  const [sourceJson, setSourceJson] = useState(SAMPLE_SOURCE_JSON);
  const [targetJson, setTargetJson] = useState(SAMPLE_TARGET_JSON);
  const [targetLocale, setTargetLocale] = useState<TargetLocale>('ko');
  const analysis = useMemo(
    () => analyzeJson(sourceJson, targetJson, targetLocale, locale),
    [sourceJson, targetJson, targetLocale, locale]
  );
  const isKo = locale === 'ko';

  return (
    <Card
      id="json-qa"
      padded={false}
      className="min-w-0 scroll-mt-24 space-y-5 p-4 [overflow-wrap:anywhere] sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="success">
              {isKo ? '무료 도구 · 로그인 불필요' : 'FREE TOOL · NO SIGNUP'}
            </Badge>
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
                aria-pressed={targetLocale === loc}
                onClick={() => setTargetLocale(loc)}
                className={`min-h-11 min-w-11 cursor-pointer rounded-md lg:min-h-0 lg:min-w-0 px-2.5 py-1 font-mono transition-colors ${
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
            className="min-h-11 lg:min-h-0"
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

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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
            className="font-mono leading-relaxed max-lg:text-base lg:text-xs"
            autoCapitalize="off"
            autoCorrect="off"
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
            className="font-mono leading-relaxed max-lg:text-base lg:text-xs"
            autoCapitalize="off"
            autoCorrect="off"
            value={targetJson}
            onChange={(e) => setTargetJson(e.target.value)}
            spellCheck={false}
          />
        </div>
      </div>

      {analysis.state !== 'checked' ? (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm ${
            analysis.state === 'invalid'
              ? 'border-danger/40 bg-danger/10 text-danger'
              : 'border-line bg-canvas text-ink-muted'
          }`}
        >
          {analysis.message}
        </div>
      ) : (
        <div className="space-y-3 rounded-xl border border-line bg-canvas p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="status"
              aria-atomic="true"
              className="flex flex-wrap items-center gap-2 text-xs"
            >
              <Badge tone="neutral">
                {isKo ? `총 ${analysis.totalKeys}개 키` : countLabel(analysis.totalKeys, 'key')}
              </Badge>
              <Badge tone={analysis.errorCount > 0 ? 'danger' : 'success'}>
                {isKo
                  ? `치명 오류 ${analysis.errorCount}건`
                  : countLabel(analysis.errorCount, 'error')}
              </Badge>
              <Badge tone={analysis.warningCount > 0 ? 'warning' : 'success'}>
                {isKo
                  ? `경고 ${analysis.warningCount}건`
                  : countLabel(analysis.warningCount, 'warning')}
              </Badge>
            </div>
            <Button size="xs" className="min-h-11 lg:min-h-0" onClick={onStartAuth}>
              {isKo ? '매 배포마다 자동 차단하기 →' : 'Automate on every release →'}
            </Button>
          </div>

          {analysis.rows.length === 0 ? (
            <p className="text-xs font-medium text-success">
              {isKo
                ? '✓ 모든 키가 정상입니다! 변수 누락·조사 오류·길이 초과가 발견되지 않았습니다.'
                : '✓ All keys passed! No missing keys, broken placeholders, or QA warnings found.'}
            </p>
          ) : (
            <ul className="space-y-2">
              {analysis.rows.map((row, idx) => (
                <li
                  key={`${row.key}-${row.code}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Badge tone={row.severity === 'error' ? 'danger' : 'warning'}>{row.code}</Badge>
                    <code className="min-w-0 max-w-full font-mono font-semibold text-ink">
                      {row.key}
                    </code>
                  </div>
                  <div className="min-w-0 space-y-1 text-ink-muted">
                    <span>{row.message}</span>
                    {row.suggestions?.map((value) => (
                      <Suggestion key={value} value={value} ko={isKo} />
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}
