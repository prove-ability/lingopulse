import { useState, type FormEvent } from 'react';
import type { AiTranslateResponse, GlossaryTermRecord } from '../lib/api';
import { InfoTooltip } from './InfoTooltip';
import { Badge, Banner, Button, Card, CardHeader, Input, Select } from './ui';

interface GlossaryTabProps {
  locales: string[];
  defaultLocale: string;
  terms: GlossaryTermRecord[];
  busy: boolean;
  onCreateTerm: (input: {
    sourceTerm: string;
    targetLocale?: string | null;
    targetTerm?: string | null;
    doNotTranslate: boolean;
    toneRule?: string | null;
  }) => Promise<void>;
  onDeleteTerm: (termId: string) => Promise<void>;
  onAiTranslate: (input: {
    targetLocale: string;
    provider: 'gemini' | 'openai';
    toneRule?: string;
    dryRun: boolean;
    byokKey?: string;
  }) => Promise<AiTranslateResponse>;
}

/**
 * Glossary & Tone rules manager + on-demand AI batch translation panel (supports BYOK).
 */
export function GlossaryTab({
  locales,
  defaultLocale,
  terms,
  busy,
  onCreateTerm,
  onDeleteTerm,
  onAiTranslate,
}: GlossaryTabProps) {
  const [sourceTerm, setSourceTerm] = useState('');
  const [targetLocale, setTargetLocale] = useState('');
  const [targetTerm, setTargetTerm] = useState('');
  const [doNotTranslate, setDoNotTranslate] = useState(false);
  const [toneRule, setToneRule] = useState('');

  const targetCandidates = locales.filter((l) => l !== defaultLocale);
  const [aiLocale, setAiLocale] = useState(targetCandidates[0] ?? 'en');
  const [provider, setProvider] = useState<'gemini' | 'openai'>('gemini');
  const [aiTone, setAiTone] = useState('친근하고 간결한 서비스 톤 유지');
  const [byokKey, setByokKey] = useState('');
  const [aiResult, setAiResult] = useState<AiTranslateResponse | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  async function handleAddTerm(e: FormEvent) {
    e.preventDefault();
    if (!sourceTerm.trim()) return;
    await onCreateTerm({
      sourceTerm: sourceTerm.trim(),
      targetLocale: targetLocale || null,
      targetTerm: doNotTranslate ? null : targetTerm.trim() || null,
      doNotTranslate,
      toneRule: toneRule.trim() || null,
    });
    setSourceTerm('');
    setTargetTerm('');
    setToneRule('');
  }

  async function runAi(dryRun: boolean) {
    setAiError(null);
    setAiResult(null);
    try {
      const res = await onAiTranslate({
        targetLocale: aiLocale,
        provider,
        toneRule: aiTone.trim() || undefined,
        dryRun,
        byokKey: byokKey.trim() || undefined,
      });
      setAiResult(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI 번역 요청 실패');
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="브랜드 용어집 & 번역 금지어"
          description="등록된 용어는 0원 규칙 QA(QA 센터)와 AI 맥락 번역 프롬프트에 동시에 자동 적용됩니다."
        />

        <form onSubmit={handleAddTerm} className="mt-4 grid gap-2 sm:grid-cols-12">
          <Input
            value={sourceTerm}
            onChange={(e) => setSourceTerm(e.target.value)}
            placeholder="원문 용어 (예: Workspace)"
            className="text-xs sm:col-span-3"
            required
          />
          <Select
            value={targetLocale}
            onChange={(e) => setTargetLocale(e.target.value)}
            className="text-xs sm:col-span-2"
          >
            <option value="">전체 언어</option>
            {locales.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </Select>
          <Input
            value={targetTerm}
            onChange={(e) => setTargetTerm(e.target.value)}
            disabled={doNotTranslate}
            placeholder="고정 번역어 (예: 워크스페이스)"
            className="text-xs sm:col-span-3"
          />
          <label className="flex items-center gap-2 px-2 text-xs text-ink-muted sm:col-span-2">
            <input
              type="checkbox"
              checked={doNotTranslate}
              onChange={(e) => setDoNotTranslate(e.target.checked)}
            />
            번역 금지
          </label>
          <Button
            type="submit"
            variant="success"
            size="sm"
            disabled={busy}
            className="sm:col-span-2"
          >
            규칙 추가
          </Button>
          <Input
            value={toneRule}
            onChange={(e) => setToneRule(e.target.value)}
            placeholder="선택: 톤/사용 메모 (예: 항상 대문자로 시작)"
            className="py-1.5 text-xs sm:col-span-12"
          />
        </form>

        <div className="mt-4 space-y-2">
          {terms.length === 0 ? (
            <p className="text-sm text-ink-faint">아직 등록된 용어집 규칙이 없습니다.</p>
          ) : (
            terms.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between rounded-lg border border-line bg-canvas px-4 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-brand">{t.sourceTerm}</span>
                  <span className="text-ink-faint">→</span>
                  {t.doNotTranslate ? (
                    <Badge tone="warning">번역 금지</Badge>
                  ) : (
                    <span className="text-ink">{t.targetTerm ?? '(지정 없음)'}</span>
                  )}
                  <Badge tone="neutral">{t.targetLocale ?? 'ALL'}</Badge>
                  {t.toneRule && <span className="text-ink-faint">({t.toneRule})</span>}
                </div>
                <Button
                  size="xs"
                  variant="danger"
                  disabled={busy}
                  onClick={() => void onDeleteTerm(t.id)}
                >
                  삭제
                </Button>
              </div>
            ))
          )}
        </div>
      </Card>

      <Card tone="brand">
        <CardHeader
          title={
            <>
              AI 맥락 일괄 번역 (미번역 키 자동 초안 생성)
              <InfoTooltip text="고객 앱 런타임에서는 AI를 0회 호출합니다. 대시보드에서 이 버튼을 누를 때만 1회 배치 호출되며, BYOK 키를 쓰면 크레딧 제한 없이 무제한입니다." />
            </>
          }
          description="용어집·말투·변수 보존 규칙을 주입해 한 번에 최대 50개 키의 초안을 생성합니다."
        />

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="text-ink-muted">번역 대상 언어</span>
            <Select value={aiLocale} onChange={(e) => setAiLocale(e.target.value)}>
              {locales.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </Select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-muted">AI 공급자</span>
            <Select
              value={provider}
              onChange={(e) => setProvider(e.target.value as 'gemini' | 'openai')}
            >
              <option value="gemini">Google Gemini (gemini-2.5-flash)</option>
              <option value="openai">OpenAI (gpt-4o-mini)</option>
            </Select>
          </label>
          <label className="space-y-1 text-xs sm:col-span-2">
            <span className="text-ink-muted">말투 / 톤앤매너 규칙</span>
            <Input value={aiTone} onChange={(e) => setAiTone(e.target.value)} />
          </label>
          <label className="space-y-1 text-xs sm:col-span-2">
            <span className="text-ink-muted">
              선택: BYOK API Key (비워두면 서버 환경변수 키 사용 · DB에 저장되지 않음)
            </span>
            <Input
              type="password"
              value={byokKey}
              onChange={(e) => setByokKey(e.target.value)}
              placeholder="AIza... 또는 sk-..."
              className="font-mono"
            />
          </label>
        </div>

        <div className="mt-4 flex gap-2.5">
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void runAi(true)}>
            미리보기 (Dry Run)
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void runAi(false)}>
            미번역 키 AI 초안 생성 &amp; 저장
          </Button>
        </div>

        {aiError && (
          <div className="mt-4">
            <Banner kind="err">{aiError}</Banner>
          </div>
        )}

        {aiResult && (
          <div className="mt-4 space-y-2 rounded-xl border border-success/35 bg-emerald-500/10 p-4 text-xs">
            <div className="font-semibold text-success">
              {aiResult.message ??
                `${aiResult.translatedCount}개 키 번역 완료 (${aiResult.provider}/${aiResult.model}${aiResult.dryRun ? ' · 미리보기' : ' · DB 저장됨'})`}
            </div>
            {aiResult.results.map((r) => (
              <div key={r.keyId} className="rounded-lg border border-line bg-surface px-3 py-2">
                <div className="font-mono text-brand">{r.key}</div>
                <div className="mt-0.5 text-ink">{r.translated}</div>
                {r.qaFindings.length > 0 && (
                  <div className="mt-1 text-warning">
                    QA 경고: {r.qaFindings.map((f) => f.message).join(' / ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
