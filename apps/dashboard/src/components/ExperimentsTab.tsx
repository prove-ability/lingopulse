import { useState, type FormEvent } from 'react';
import type { EnvironmentName } from '@lingopulse/core';
import type { ExperimentRecord, StringItem } from '../lib/api';

interface ExperimentsTabProps {
  env: EnvironmentName;
  defaultLocale: string;
  strings: StringItem[];
  experiments: ExperimentRecord[];
  busy: boolean;
  onCreate: (input: {
    env: EnvironmentName;
    stringKeyId: string;
    name: string;
    trafficPercent: number;
    minSamplePerVariant: number;
    variants: Array<{
      variantKey: string;
      weight: number;
      messages: Record<string, string>;
      isControl: boolean;
    }>;
  }) => Promise<void>;
  onStatusChange: (
    expId: string,
    status: 'draft' | 'running' | 'paused' | 'completed'
  ) => Promise<void>;
  onPromote: (expId: string, variantKey: string) => Promise<void>;
}

const STATUS_BADGE: Record<ExperimentRecord['status'], string> = {
  draft: 'bg-slate-700 text-slate-200',
  running: 'bg-emerald-500/20 text-emerald-300',
  paused: 'bg-amber-500/20 text-amber-300',
  completed: 'bg-indigo-500/20 text-indigo-300',
};

/**
 * Copy A/B Experiments tab (Phase 4):
 * Create experiments, toggle running/paused, inspect Z-test confidence & min-sample guardrails,
 * and promote the winning copy into project translations with one click.
 */
export function ExperimentsTab({
  env,
  defaultLocale,
  strings,
  experiments,
  busy,
  onCreate,
  onStatusChange,
  onPromote,
}: ExperimentsTabProps) {
  const [stringKeyId, setStringKeyId] = useState(strings[0]?.id ?? '');
  const [name, setName] = useState('결제 CTA 카피 실험');
  const [trafficPercent, setTrafficPercent] = useState(100);
  const [minSample, setMinSample] = useState(500);
  const [controlCopy, setControlCopy] = useState('');
  const [treatmentCopy, setTreatmentCopy] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const chosenId = stringKeyId || strings[0]?.id;
    if (!chosenId || !name.trim() || !controlCopy.trim() || !treatmentCopy.trim()) return;

    await onCreate({
      env,
      stringKeyId: chosenId,
      name: name.trim(),
      trafficPercent,
      minSamplePerVariant: minSample,
      variants: [
        {
          variantKey: 'control',
          weight: 50,
          messages: { [defaultLocale]: controlCopy.trim() },
          isControl: true,
        },
        {
          variantKey: 'treatment',
          weight: 50,
          messages: { [defaultLocale]: treatmentCopy.trim() },
          isControl: false,
        },
      ],
    });
    setControlCopy('');
    setTreatmentCopy('');
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">새 카피 A/B 실험 만들기 ({env})</h2>
        <p className="mt-1 text-xs text-slate-400">
          실험을 `running` 상태로 바꾼 뒤 `{env} 배포`를 누르면 `manifest.json`의
          `activeExperiments`에 자동 반영됩니다.
        </p>

        {strings.length === 0 ? (
          <p className="mt-4 text-sm text-amber-300">
            먼저 `문구 &amp; 번역 (A)` 탭에서 실험할 키를 1개 이상 추가하세요.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 grid gap-3 sm:grid-cols-12">
            <select
              value={stringKeyId || strings[0]?.id}
              onChange={(e) => {
                const nextId = e.target.value;
                setStringKeyId(nextId);
                const found = strings.find((s) => s.id === nextId);
                const existing = found?.translations[defaultLocale]?.value ?? '';
                if (existing) setControlCopy(existing);
              }}
              className="rounded border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs sm:col-span-4"
            >
              {strings.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.namespace}:{s.key}
                </option>
              ))}
            </select>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="실험 이름"
              className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:col-span-4"
              required
            />
            <input
              type="number"
              min={1}
              max={100}
              value={trafficPercent}
              onChange={(e) => setTrafficPercent(Number(e.target.value))}
              title="트래픽 비율 (%)"
              className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:col-span-2"
            />
            <input
              type="number"
              min={10}
              value={minSample}
              onChange={(e) => setMinSample(Number(e.target.value))}
              title="변형당 최소 표본 수"
              className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:col-span-2"
            />
            <input
              value={controlCopy}
              onChange={(e) => setControlCopy(e.target.value)}
              placeholder={`Control (A) 문구 (${defaultLocale})`}
              className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:col-span-5"
              required
            />
            <input
              value={treatmentCopy}
              onChange={(e) => setTreatmentCopy(e.target.value)}
              placeholder={`Treatment (B) 문구 (${defaultLocale})`}
              className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs sm:col-span-5"
              required
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40 sm:col-span-2"
            >
              실험 생성
            </button>
          </form>
        )}
      </section>

      <section className="space-y-4">
        {experiments.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-6 text-sm text-slate-500">
            이 환경({env})에 등록된 A/B 실험이 없습니다.
          </div>
        ) : (
          experiments.map((exp) => (
            <div
              key={exp.id}
              className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/50 p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-100">{exp.name}</span>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${STATUS_BADGE[exp.status]}`}
                    >
                      {exp.status}
                    </span>
                    {exp.winningVariantKey && (
                      <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300">
                        승자 확정: {exp.winningVariantKey}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 font-mono text-xs text-slate-400">
                    {exp.namespace}:{exp.stringKey} · 트래픽 {exp.trafficPercent}% · 최소 표본{' '}
                    {exp.minSamplePerVariant}회/변형
                  </div>
                </div>

                {exp.status !== 'completed' && (
                  <div className="flex gap-2">
                    {exp.status !== 'running' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onStatusChange(exp.id, 'running')}
                        className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                      >
                        실험 시작
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onStatusChange(exp.id, 'paused')}
                        className="rounded border border-amber-500/50 px-3 py-1.5 text-xs text-amber-300 hover:bg-amber-500/10"
                      >
                        일시정지
                      </button>
                    )}
                  </div>
                )}
              </div>

              {!exp.evaluation.isSampleSufficient && exp.status !== 'completed' && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  통계 유의성 주의: 아직 모든 변형이 최소 표본({exp.minSamplePerVariant}회 노출)에
                  도달하지 않았습니다.
                </div>
              )}

              <div className="overflow-x-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 bg-slate-950 text-slate-400">
                    <tr>
                      <th className="px-3 py-2">변형</th>
                      <th className="px-3 py-2">문구 ({defaultLocale})</th>
                      <th className="px-3 py-2 text-right">노출</th>
                      <th className="px-3 py-2 text-right">전환</th>
                      <th className="px-3 py-2 text-right">전환율</th>
                      <th className="px-3 py-2 text-right">신뢰도</th>
                      <th className="px-3 py-2 text-right">승자 적용</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 bg-slate-950/50">
                    {exp.variants.map((v) => {
                      const st = v.stats;
                      const isRecommended = exp.evaluation.recommendedWinnerKey === v.variantKey;
                      return (
                        <tr key={v.id}>
                          <td className="px-3 py-2 font-mono text-indigo-300">
                            {v.variantKey}
                            {v.isControl && (
                              <span className="ml-1 text-[10px] text-slate-500">(control)</span>
                            )}
                            {isRecommended && (
                              <span className="ml-1 rounded bg-emerald-500/20 px-1 text-[10px] text-emerald-300">
                                추천 승자
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-slate-200">
                            {v.messages[defaultLocale] ?? Object.values(v.messages)[0] ?? '-'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">{st?.exposures ?? 0}</td>
                          <td className="px-3 py-2 text-right font-mono">
                            {st?.conversions ?? 0}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {st ? `${(st.conversionRate * 100).toFixed(2)}%` : '0.00%'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {st?.confidencePercent !== null && st?.confidencePercent !== undefined
                              ? `${st.confidencePercent.toFixed(1)}%`
                              : '-'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {exp.status !== 'completed' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void onPromote(exp.id, v.variantKey)}
                                className="rounded bg-indigo-600/80 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
                              >
                                승자 확정
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
