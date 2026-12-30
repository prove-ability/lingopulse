import { useState, type FormEvent } from 'react';
import { useDashboardCopy } from '../lib/dashboardMessages';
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

const EXPERIMENT_LABELS = {
  ko: { draft: '초안', running: '진행 중', paused: '일시정지', completed: '완료', control: '대조군' },
  en: { draft: 'Draft', running: 'Running', paused: 'Paused', completed: 'Completed', control: 'control' },
  'zh-Hans': { draft: '草稿', running: '进行中', paused: '已暂停', completed: '已完成', control: '对照组' },
  'zh-Hant': { draft: '草稿', running: '進行中', paused: '已暫停', completed: '已完成', control: '對照組' },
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
  const { t, locale } = useDashboardCopy();
  const labels = EXPERIMENT_LABELS[locale];
  const [stringKeyId, setStringKeyId] = useState(strings[0]?.id ?? '');
  const [draftName, setName] = useState<string>();
  const name = draftName ?? t('exp.sampleName');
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
              {t('exp.title', { env })}
              <InfoTooltip label={t('exp.title', { env })} text={t('exp.help')} />
            </>
          }
          description={t('exp.desc')}
        />

        {strings.length === 0 ? (
          <p className="mt-4 text-sm text-warning">
            {t('exp.addFirst')}
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 grid gap-2.5 sm:grid-cols-12">
            <Select
              aria-label={t('exp.key')}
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
              aria-label={t('exp.name')}
              placeholder={t('exp.name')}
              className="text-xs sm:col-span-4"
              required
            />
            <Input
              type="number"
              min={1}
              max={100}
              value={trafficPercent}
              onChange={(e) => setTrafficPercent(Number(e.target.value))}
              aria-label={t('exp.traffic')}
              className="text-xs sm:col-span-2"
            />
            <Input
              type="number"
              min={10}
              value={minSample}
              onChange={(e) => setMinSample(Number(e.target.value))}
              aria-label={t('exp.min')}
              className="text-xs sm:col-span-2"
            />
            <Input
              lang={defaultLocale}
              value={controlCopy}
              onChange={(e) => setControlCopy(e.target.value)}
              aria-label={t('exp.control', { locale: defaultLocale })}
              placeholder={t('exp.control', { locale: defaultLocale })}
              className="text-xs sm:col-span-5"
              required
            />
            <Input
              lang={defaultLocale}
              value={treatmentCopy}
              onChange={(e) => setTreatmentCopy(e.target.value)}
              aria-label={t('exp.treatment', { locale: defaultLocale })}
              placeholder={t('exp.treatment', { locale: defaultLocale })}
              className="text-xs sm:col-span-5"
              required
            />
            <Button type="submit" size="sm" disabled={busy} className="sm:col-span-2">
              {t('exp.create')}
            </Button>
          </form>
        )}
      </Card>

      <div className="space-y-4">
        {experiments.length === 0 ? (
          <Card className="text-sm text-ink-faint">
            {t('exp.empty', { env })}
          </Card>
        ) : (
          experiments.map((exp) => (
            <Card key={exp.id} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-ink">{exp.name}</span>
                    <Badge tone={STATUS_TONE[exp.status]} className="uppercase">
                      {labels[exp.status]}
                    </Badge>
                    {exp.winningVariantKey && (
                      <Badge tone="success">{t('exp.winner')}: {exp.winningVariantKey}</Badge>
                    )}
                  </div>
                  <div className="mt-1 font-mono text-xs text-ink-muted">
                    {exp.namespace}:{exp.stringKey} ·{' '}
                    {t('exp.settings', { traffic: exp.trafficPercent, sample: exp.minSamplePerVariant })}
                  </div>
                </div>

                {exp.status !== 'completed' && (
                  <div className="flex gap-2">
                    {exp.status !== 'running' ? (
                      <Button
                        size="xs"
                        variant="success"
                        disabled={busy}
                        aria-label={`${t('exp.start')} · ${exp.name}`}
                        onClick={() => void onStatusChange(exp.id, 'running')}
                      >
                        {t('exp.start')}
                      </Button>
                    ) : (
                      <Button
                        size="xs"
                        variant="secondary"
                        disabled={busy}
                        aria-label={`${t('exp.pause')} · ${exp.name}`}
                        onClick={() => void onStatusChange(exp.id, 'paused')}
                      >
                        {t('exp.pause')}
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {!exp.evaluation.isSampleSufficient && exp.status !== 'completed' && (
                <Banner kind="warn">
                  {t('exp.insufficient', { min: exp.minSamplePerVariant })}
                </Banner>
              )}

              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-line bg-elevated text-ink-muted">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-medium">{t('exp.variant')}</th>
                      <th scope="col" className="px-3 py-2 font-medium">{t('exp.copy', { defaultLocale })}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{t('exp.exposures')}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{t('exp.conversions')}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{t('exp.rate')}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{t('exp.confidence')}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{t('exp.promote')}</th>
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
                              <span className="ml-1 text-[10px] text-ink-faint">({labels.control})</span>
                            )}
                            {isRecommended && (
                              <Badge tone="success" className="ml-1.5 text-[10px]">
                                {t('exp.recommended')}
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
                                aria-label={`${t('exp.confirm')} · ${exp.name} (${v.variantKey})`}
                                onClick={() => void onPromote(exp.id, v.variantKey)}
                              >
                                {t('exp.confirm')}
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
