import { useState, type FormEvent } from 'react';
import type { AiTranslateResponse, GlossaryTermRecord } from '../lib/api';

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
 * AI is strictly invoked on admin click (zero runtime AI calls in customer apps).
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
      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">브랜드 용어집 & 번역 금지어</h2>
        <p className="mt-1 text-xs text-slate-400">
          등록된 용어는 0원 규칙 QA(`QA 센터`)와 AI 맥락 번역 프롬프트에 동시에 자동 적용됩니다.
        </p>

        <form onSubmit={handleAddTerm} className="mt-4 grid gap-2 sm:grid-cols-12">
          <input
            value={sourceTerm}
            onChange={(e) => setSourceTerm(e.target.value)}
            placeholder="원문 용어 (예: Workspace)"
            className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm sm:col-span-3"
            required
          />
          <select
            value={targetLocale}
            onChange={(e) => setTargetLocale(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm sm:col-span-2"
          >
            <option value="">전체 언어</option>
            {locales.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>
          <input
            value={targetTerm}
            onChange={(e) => setTargetTerm(e.target.value)}
            disabled={doNotTranslate}
            placeholder="고정 번역어 (예: 워크스페이스)"
            className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm disabled:opacity-40 sm:col-span-3"
          />
          <label className="flex items-center gap-2 px-2 text-xs text-slate-300 sm:col-span-2">
            <input
              type="checkbox"
              checked={doNotTranslate}
              onChange={(e) => setDoNotTranslate(e.target.checked)}
            />
            번역 금지
          </label>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 sm:col-span-2"
          >
            규칙 추가
          </button>
          <input
            value={toneRule}
            onChange={(e) => setToneRule(e.target.value)}
            placeholder="선택: 톤/사용 메모 (예: 항상 대문자로 시작)"
            className="rounded border border-slate-800 bg-slate-950 px-3 py-1 text-xs text-slate-300 sm:col-span-12"
          />
        </form>

        <div className="mt-4 space-y-2">
          {terms.length === 0 ? (
            <p className="text-sm text-slate-500">아직 등록된 용어집 규칙이 없습니다.</p>
          ) : (
            terms.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-4 py-2.5 text-xs"
              >
                <div className="space-x-2">
                  <span className="font-semibold text-indigo-300">{t.sourceTerm}</span>
                  <span className="text-slate-500">→</span>
                  {t.doNotTranslate ? (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300">
                      번역 금지
                    </span>
                  ) : (
                    <span className="text-slate-200">{t.targetTerm ?? '(지정 없음)'}</span>
                  )}
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-400">
                    {t.targetLocale ?? 'ALL'}
                  </span>
                  {t.toneRule && <span className="text-slate-500">({t.toneRule})</span>}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onDeleteTerm(t.id)}
                  className="text-rose-400 hover:underline"
                >
                  삭제
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="rounded-xl border border-indigo-500/30 bg-slate-900/60 p-6">
        <h2 className="text-base font-medium text-indigo-300">
          AI 맥락 일괄 번역 (미번역 키 자동 초안 생성)
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          관리자가 누를 때만 1회 배치 호출합니다. BYOK 키를 입력하면 월 크레딧 차감 없이 무제한
          실행됩니다.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="text-slate-400">번역 대상 언어</span>
            <select
              value={aiLocale}
              onChange={(e) => setAiLocale(e.target.value)}
              className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            >
              {locales.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-slate-400">AI 공급자</span>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as 'gemini' | 'openai')}
              className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="gemini">Google Gemini (gemini-2.5-flash)</option>
              <option value="openai">OpenAI (gpt-4o-mini)</option>
            </select>
          </label>
          <label className="space-y-1 text-xs sm:col-span-2">
            <span className="text-slate-400">말투 / 톤앤매너 규칙</span>
            <input
              value={aiTone}
              onChange={(e) => setAiTone(e.target.value)}
              className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
          </label>
          <label className="space-y-1 text-xs sm:col-span-2">
            <span className="text-slate-400">
              선택: BYOK API Key (비워두면 서버 환경변수 키 사용 · DB에 저장되지 않음)
            </span>
            <input
              type="password"
              value={byokKey}
              onChange={(e) => setByokKey(e.target.value)}
              placeholder="AIza... 또는 sk-..."
              className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm"
            />
          </label>
        </div>

        <div className="mt-4 flex gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAi(true)}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
          >
            미리보기 (Dry Run)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAi(false)}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            미번역 키 AI 초안 생성 & 저장
          </button>
        </div>

        {aiError && (
          <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
            {aiError}
          </div>
        )}

        {aiResult && (
          <div className="mt-4 space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs">
            <div className="font-medium text-emerald-300">
              {aiResult.message ??
                `${aiResult.translatedCount}개 키 번역 완료 (${aiResult.provider}/${aiResult.model}${aiResult.dryRun ? ' · 미리보기' : ' · DB 저장됨'})`}
            </div>
            {aiResult.results.map((r) => (
              <div key={r.keyId} className="rounded bg-slate-950/70 px-3 py-2">
                <div className="font-mono text-indigo-300">{r.key}</div>
                <div className="mt-0.5 text-slate-200">{r.translated}</div>
                {r.qaFindings.length > 0 && (
                  <div className="mt-1 text-amber-300">
                    QA 경고: {r.qaFindings.map((f) => f.message).join(' / ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
