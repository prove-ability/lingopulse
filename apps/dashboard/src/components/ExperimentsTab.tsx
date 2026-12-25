import { useState, type FormEvent } from 'react';
import type { EnvironmentName } from '@lingopulse/core';
import type { ExperimentRecord, StringItem } from '../lib/api';
import { InfoTooltip } from './InfoTooltip';
import { Badge, Banner, Button, Card, CardHeader, Input, Select } from './ui';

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

const STATUS_TONE: Record<
  ExperimentRecord['status'],
  'neutral' | 'success' | 'warning' | 'brand'
> = {
  draft: 'neutral',
  running: 'success',
  paused: 'warning',
  completed: 'brand',
};

/**
 * Copy A/B Experiments tab (Phase 4) built with semantic design tokens and UI primitives.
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
      <Card>
        <CardHeader
          title={
            <>
              새 카피 A/B 실험 만들기 ({env})
              <InfoTooltip text="실험을 running으로 변경한 뒤 배포하면 manifest.json의 activeExperiments에 자동 반영되어 방문자가 50:50으로 분배됩니다." />
            </>
          }
          description="표본이 최소 기준에 도달하기 전에는 섣부른 승자 추천을 차단합니다."
        />

        {strings.length === 0 ? (
          <p className="mt-4 text-sm text-warning">
            먼저 `문구 &amp; 번역 (A)` 탭에서 실험할 키를 1개 이상 추가하세요.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 grid gap-2.5 sm:grid-cols-12">
            <Select
              value={stringKeyId || strings[0]?.id}
              onChange={(e) => {
                const nextId = e.target.value;
                setStringKeyId(nextId);
                const found = strings.find((s) => s.id === nextId);
                const existing = found?.translations[defaultLocale]?.value ?? '';
                if (existing) setControlCopy(existing);
              }}
              className="font-mono text-xs sm:col-span-4"
            >
              {strings.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.namespace}:{s.key}
                </option>
              ))}
            </Select>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="실험 이름"
              className="text-xs sm:col-span-4"
              required
            />
            <Input
              type="number"
              min={1}
              max={100}
              value={trafficPercent}
              onChange={(e) => setTrafficPercent(Number(e.target.value))}
              title="트래픽 비율 (%)"
              className="text-xs sm:col-span-2"
            />
            <Input
              type="number"
              min={10}
              value={minSample}
              onChange={(e) => setMinSample(Number(e.target.value))}
              title="변형당 최소 표본 수"
              className="text-xs sm:col-span-2"
            />
            <Input
              value={controlCopy}
              onChange={(e) => setControlCopy(e.target.value)}
              placeholder={`Control (A) 문구 (${defaultLocale})`}
              className="text-xs sm:col-span-5"
              required
            />
            <Input
              value={treatmentCopy}
              onChange={(e) => setTreatmentCopy(e.target.value)}
              placeholder={`Treatment (B) 문구 (${defaultLocale})`}
              className="text-xs sm:col-span-5"
              required
            />
            <Button type="submit" size="sm" disabled={busy} className="sm:col-span-2">
              실험 생성
            </Button>
          </form>
        )}
      </Card>

      <div className="space-y-4">
        {experiments.length === 0 ? (
          <Card className="text-sm text-ink-faint">
            이 환경({env})에 등록된 A/B 실험이 없습니다.
          </Card>
        ) : (
          experiments.map((exp) => (
            <Card key={exp.id} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-ink">{exp.name}</span>
                    <Badge tone={STATUS_TONE[exp.status]} className="uppercase">
                      {exp.status}
                    </Badge>
                    {exp.winningVariantKey && (
                      <Badge tone="success">승자 확정: {exp.winningVariantKey}</Badge>
                    )}
                  </div>
                  <div className="mt-1 font-mono text-xs text-ink-muted">
                    {exp.namespace}:{exp.stringKey} · 트래픽 {exp.trafficPercent}% · 최소 표본{' '}
                    {exp.minSamplePerVariant}회/변형
                  </div>
                </div>

                {exp.status !== 'completed' && (
                  <div className="flex gap-2">
                    {exp.status !== 'running' ? (
                      <Button
                        size="xs"
                        variant="success"
                        disabled={busy}
                        onClick={() => void onStatusChange(exp.id, 'running')}
                      >
                        실험 시작
                      </Button>
                    ) : (
                      <Button
                        size="xs"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void onStatusChange(exp.id, 'paused')}
                      >
                        일시정지
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {!exp.evaluation.isSampleSufficient && exp.status !== 'completed' && (
                <Banner kind="warn">
                  통계 유의성 주의: 아직 모든 변형이 최소 표본({exp.minSamplePerVariant}회 노출)에
                  도달하지 않았습니다.
                </Banner>
              )}

              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-line bg-elevated text-ink-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">변형</th>
                      <th className="px-3 py-2 font-medium">문구 ({defaultLocale})</th>
                      <th className="px-3 py-2 text-right font-medium">노출</th>
                      <th className="px-3 py-2 text-right font-medium">전환</th>
                      <th className="px-3 py-2 text-right font-medium">전환율</th>
                      <th className="px-3 py-2 text-right font-medium">신뢰도</th>
                      <th className="px-3 py-2 text-right font-medium">승자 적용</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line bg-canvas/50">
                    {exp.variants.map((v) => {
                      const st = v.stats;
                      const isRecommended = exp.evaluation.recommendedWinnerKey === v.variantKey;
                      return (
                        <tr key={v.id}>
                          <td className="px-3 py-2.5 font-mono text-brand">
                            {v.variantKey}
                            {v.isControl && (
                              <span className="ml-1 text-[10px] text-ink-faint">(control)</span>
                            )}
                            {isRecommended && (
                              <Badge tone="success" className="ml-1.5 text-[10px]">
                                추천 승자
                              </Badge>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-ink">
                            {v.messages[defaultLocale] ?? Object.values(v.messages)[0] ?? '-'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono">{st?.exposures ?? 0}</td>
                          <td className="px-3 py-2.5 text-right font-mono">
                            {st?.conversions ?? 0}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono">
                            {st ? `${(st.conversionRate * 100).toFixed(2)}%` : '0.00%'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono">
                            {st?.confidencePercent !== null && st?.confidencePercent !== undefined
                              ? `${st.confidencePercent.toFixed(1)}%`
                              : '-'}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {exp.status !== 'completed' && (
                              <Button
                                size="xs"
                                disabled={busy}
                                onClick={() => void onPromote(exp.id, v.variantKey)}
                              >
                                승자 확정
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
