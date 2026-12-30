import { useMemo, useState } from 'react';
import { analyzeJson, countLabel, TARGET_LOCALES, type TargetLocale } from '../lib/freeJsonQa';
import { dashboardLocale, type DashboardLocale, type UiLocale } from '../lib/uiLocale';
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

const sampleTargets: Record<TargetLocale, { cta: string; priceSummary: string }> = {
  ko: { cta: '{planName}으로 지금 바로 시작하기', priceSummary: '{cycle}마다 결제됩니다' },
  ja: { cta: '今すぐ{planName}で始める', priceSummary: '{cycle}ごとに請求されます' },
  en: { cta: 'Get started with {planName}', priceSummary: 'Billed per {cycle}' },
  de: { cta: 'Jetzt mit {planName} starten', priceSummary: 'Abrechnung pro {cycle}' },
  'zh-Hans': { cta: '立即使用 {planName}', priceSummary: '每{cycle}结算一次' },
  'zh-Hant': { cta: '立即使用 {planName}', priceSummary: '每{cycle}結算一次' },
};

const en = {
  badge: 'FREE TOOL · NO SIGNUP',
  client: '100% Client-side',
  title: 'Free i18next / JSON Translation QA Checker',
  description: 'Paste your source and target JSON to instantly catch missing keys, broken {placeholders}, Korean particle bugs, and length blowups right in your browser.',
  targetLanguage: 'Target language',
  reset: 'Reset sample',
  source: 'Source JSON',
  target: 'Target JSON',
  automate: 'Automate on every release →',
  passed: '✓ All keys passed! No missing keys, broken placeholders, or QA warnings found.',
  copy: 'Copy',
  copied: 'Copied',
  manual: 'Select the text to copy it manually.',
};

const messages: Record<DashboardLocale, typeof en> = {
  en,
  ko: {
    badge: '무료 도구 · 로그인 불필요',
    client: '100% 브라우저에서 실행',
    title: 'i18next / JSON 번역 QA 무료 검사기',
    description: '원본 JSON과 번역 JSON을 붙여넣으면 누락 키, 변수({var}) 깨짐, 한국어 하드코딩 조사({planName}으로), 길이 폭주를 브라우저에서 즉시 검출합니다.',
    targetLanguage: '번역 대상 언어',
    reset: '오류 샘플 다시 불러오기',
    source: '원본 JSON',
    target: '번역 JSON',
    automate: '매 배포마다 자동 차단하기 →',
    passed: '✓ 모든 키가 정상입니다! 변수 누락·조사 오류·길이 초과가 발견되지 않았습니다.',
    copy: '복사',
    copied: '복사됨',
    manual: '문구를 선택해 직접 복사해 주세요.',
  },
  'zh-Hans': {
    badge: '免费工具 · 无需注册',
    client: '完全在浏览器中运行',
    title: '免费 i18next / JSON 翻译质量检查工具',
    description: '粘贴原文和译文 JSON，即可在浏览器中检查缺失的键、占位符错误、韩语助词问题和译文过长的情况。',
    targetLanguage: '目标语言',
    reset: '重新加载错误示例',
    source: '原文 JSON',
    target: '译文 JSON',
    automate: '每次发布时自动检查 →',
    passed: '✓ 所有键均通过检查。未发现缺失的键、占位符错误或其他质量问题。',
    copy: '复制',
    copied: '已复制',
    manual: '请选中文本并手动复制。',
  },
  'zh-Hant': {
    badge: '免費工具 · 無須註冊',
    client: '完全在瀏覽器中執行',
    title: '免費 i18next / JSON 翻譯品質檢查工具',
    description: '貼上原文與譯文 JSON，即可在瀏覽器中檢查缺少的鍵、預留位置錯誤、韓語助詞問題與譯文過長的情況。',
    targetLanguage: '目標語言',
    reset: '重新載入錯誤範例',
    source: '原文 JSON',
    target: '譯文 JSON',
    automate: '每次發布時自動檢查 →',
    passed: '✓ 所有鍵均通過檢查。未發現缺少的鍵、預留位置錯誤或其他品質問題。',
    copy: '複製',
    copied: '已複製',
    manual: '請選取文字並手動複製。',
  },
};

function Suggestion({ value, labels }: { value: string; labels: typeof en }) {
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
      <code lang="ko" className="min-w-0 max-w-full select-all text-ink">{value}</code>
      <Button size="xs" variant="secondary" className="min-h-11 lg:min-h-0" onClick={copy}>
        {status === 'copied' ? labels.copied : labels.copy}
      </Button>
      {status === 'failed' && (
        <span role="status">
          {labels.manual}
        </span>
      )}
    </div>
  );
}

export function FreeJsonQaTool({ locale, onStartAuth }: FreeJsonQaToolProps) {
  const [sourceJson, setSourceJson] = useState(SAMPLE_SOURCE_JSON);
  const [targetLocale, setTargetLocale] = useState<TargetLocale>('ko');
  // Only sample data follows the language buttons. Never replace pasted JSON.
  const [targetDraft, setTargetDraft] = useState<string | null>(null);
  const targetJson = targetDraft ?? JSON.stringify({ checkout: sampleTargets[targetLocale] }, null, 2);
  const analysis = useMemo(
    () => analyzeJson(sourceJson, targetJson, targetLocale, locale),
    [sourceJson, targetJson, targetLocale, locale]
  );
  const language = dashboardLocale(locale);
  const labels = messages[language];

  return (
    <Card
      id="json-qa"
      lang={language}
      padded={false}
      className="min-w-0 scroll-mt-24 space-y-5 p-4 [overflow-wrap:anywhere] sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="success">
              {labels.badge}
            </Badge>
            <span className="font-mono text-[11px] text-ink-faint">
              {labels.client} · @lingopulse/core
            </span>
          </div>
          <h2 className="mt-2 text-lg font-bold tracking-tight text-ink">
            {labels.title}
          </h2>
          <p className="mt-1 text-xs text-ink-muted">
            {labels.description}
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={labels.targetLanguage}
            className="inline-flex max-w-full flex-wrap rounded-lg border border-line bg-elevated p-0.5 text-xs"
          >
            {TARGET_LOCALES.map((loc) => (
              <button
                key={loc}
                type="button"
                aria-pressed={targetLocale === loc}
                onClick={() => setTargetLocale(loc)}
                className={`min-h-11 min-w-11 cursor-pointer whitespace-nowrap rounded-md lg:min-h-0 lg:min-w-0 px-2.5 py-1 font-mono transition-colors ${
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
              setTargetDraft(null);
              setTargetLocale('ko');
            }}
          >
            {labels.reset}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div>
          <label
            htmlFor="json-qa-source"
            className="mb-1.5 block font-mono text-xs font-medium text-ink-muted"
          >
            {labels.source} (en.json)
          </label>
          <TextArea
            id="json-qa-source"
            lang="en"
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
            {labels.target} ({targetLocale}.json)
          </label>
          <TextArea
            id="json-qa-target"
            lang={targetLocale}
            rows={7}
            className="font-mono leading-relaxed max-lg:text-base lg:text-xs"
            autoCapitalize="off"
            autoCorrect="off"
            value={targetJson}
            onChange={(e) => setTargetDraft(e.target.value)}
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
                {countLabel(analysis.totalKeys, 'key', language)}
              </Badge>
              <Badge tone={analysis.errorCount > 0 ? 'danger' : 'success'}>
                {countLabel(analysis.errorCount, 'error', language)}
              </Badge>
              <Badge tone={analysis.warningCount > 0 ? 'warning' : 'success'}>
                {countLabel(analysis.warningCount, 'warning', language)}
              </Badge>
            </div>
            <Button size="xs" className="min-h-11 lg:min-h-0" onClick={onStartAuth}>
              {labels.automate}
            </Button>
          </div>

          {analysis.rows.length === 0 ? (
            <p className="text-xs font-medium text-success">
              {labels.passed}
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
                      <Suggestion key={value} value={value} labels={labels} />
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
