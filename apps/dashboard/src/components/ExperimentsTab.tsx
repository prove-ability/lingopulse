import { useId, useState, type FormEvent } from 'react';
import { getLocaleDirection } from '@lingopulse/core';
import { experimentDraft } from '../lib/experimentCopy';
import { VariantMessages } from './ExperimentReview';
import { useDashboardCopy } from '../lib/dashboardMessages';
import type { EnvironmentName } from '@lingopulse/core';
import type { ExperimentRecord, StringItem } from '../lib/api';
import { InfoTooltip } from './InfoTooltip';
import { Badge, Banner, Button, Card, CardHeader, Input, Select, TextArea } from './ui';

interface ExperimentsTabProps {
  env: EnvironmentName;
  defaultLocale: string;
  locales: string[];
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
  }) => Promise<boolean>;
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
  locales,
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
  const prefix = useId();
  const [selected, setSelected] = useState([defaultLocale]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const item = strings.find(s => s.id === stringKeyId) ?? strings[0];
  const choices = [...new Set([defaultLocale, ...locales])];
  const targets = choices.filter(code => selected.includes(code));
  const draft = item && experimentDraft(item, defaultLocale, targets, edits);

  function clearInputs() {
    setEdits({});
    setTouched({});
    setSubmitted(false);
  }

  // A refresh can load the first key or remove the selected one. Never attach
  // edits to a different key just because it is now first in the list.
  if (stringKeyId !== (item?.id ?? '')) {
    setStringKeyId(item?.id ?? '');
    clearInputs();
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !item || !draft?.source.trim() || !targets.length || !name.trim()) return;
    setSubmitted(true);
    if (draft.invalid) {
      const field = e.currentTarget.elements.namedItem(draft.invalid.name);
      if (field instanceof HTMLTextAreaElement) field.focus();
      return;
    }
    const saved = await onCreate({
      env, stringKeyId: item.id, name: name.trim(), trafficPercent,
      minSamplePerVariant: minSample, variants: draft.payload,
    });
    if (saved) clearInputs();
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

        {!item || !draft ? (
          <p className="mt-4 text-sm text-warning">
            {t('exp.addFirst')}
          </p>
        ) : (
          <form id="experiment-form" onSubmit={handleSubmit} className="mt-4 grid gap-3 sm:grid-cols-12">
            <Select
              name="stringKeyId"
              aria-label={t('exp.key')}
              value={item.id}
              disabled={busy}
              onChange={e => {
                setStringKeyId(e.target.value);
                clearInputs();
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
              name="name"
              value={name}
              disabled={busy}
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
              disabled={busy}
              value={trafficPercent}
              onChange={(e) => setTrafficPercent(Number(e.target.value))}
              aria-label={t('exp.traffic')}
              className="text-xs sm:col-span-2"
            />
            <Input
              type="number"
              min={10}
              disabled={busy}
              value={minSample}
              onChange={(e) => setMinSample(Number(e.target.value))}
              aria-label={t('exp.min')}
              className="text-xs sm:col-span-2"
            />
            <fieldset className="min-w-0 space-y-2 sm:col-span-12" disabled={busy} aria-describedby={`${prefix}-scope`}>
              <legend className="text-sm font-medium">{t('exp.locales')}</legend>
              <p id={`${prefix}-scope`} className="text-xs text-ink-muted">{t('exp.scope')}</p>
              <div className="flex flex-wrap gap-2">
                {choices.map(code => (
                  <label key={code} className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 font-mono text-xs">
                    <input
                      type="checkbox"
                      name="locales"
                      value={code}
                      className="size-4 accent-brand"
                      checked={targets.includes(code)}
                      onChange={e => {
                        const checked = e.target.checked;
                        setSubmitted(false);
                        setSelected(prev => checked ? [...prev, code] : prev.filter(item => item !== code));
                      }}
                    />
                    {code}
                  </label>
                ))}
              </div>
              {!targets.length && <p role="status" className="text-xs text-warning">{t('exp.selectLocale')}</p>}
              {!draft.source.trim() && <p role="status" className="text-xs text-warning">{t('exp.source')}</p>}
              {!!draft.required.length && (
                <p id={`${prefix}-vars`} className="text-xs text-ink-muted [overflow-wrap:anywhere]">
                  {t('exp.required', { vars: draft.required.join(', ') })}
                </p>
              )}
            </fieldset>
            {draft.rows.map(({ locale: code, fields }) => (
              <fieldset key={code} disabled={busy} className="grid min-w-0 gap-3 rounded-lg border border-line p-3 sm:col-span-12 sm:grid-cols-2">
                <legend className="px-1 font-mono text-sm font-medium text-brand">{code}</legend>
                {fields.map(field => {
                  const id = `${prefix}-${field.name}`;
                  const invalid = (submitted || !!touched[field.name]) && field.invalid;
                  return (
                    <div key={field.variant} className="min-w-0 space-y-1.5">
                      <label htmlFor={id} className="block text-xs font-medium">{t(`exp.${field.variant}`, { locale: code })}</label>
                      <TextArea
                        id={id} name={field.name} rows={2} lang={code} dir={getLocaleDirection(code)}
                        required value={field.value}
                        aria-invalid={invalid}
                        aria-describedby={invalid ? `${id}-error` : draft.required.length ? `${prefix}-vars` : undefined}
                        className={invalid ? 'border-danger' : ''}
                        onBlur={() => setTouched(old => ({ ...old, [field.name]: true }))}
                        onInvalid={() => setSubmitted(true)}
                        onChange={e => {
                          const value = e.target.value;
                          setEdits(old => ({ ...old, [field.name]: value }));
                        }}
                      />
                      {invalid && (
                        <p role="alert" id={`${id}-error`} className="text-xs text-danger [overflow-wrap:anywhere]">
                          {field.value.trim() ? t('exp.missing', { vars: field.missing.join(', ') }) : t('exp.emptyCopy')}
                        </p>
                      )}
                    </div>
                  );
                })}
              </fieldset>
            ))}
            <div className="flex justify-end sm:col-span-12">
              <Button type="submit" size="sm" disabled={busy || !targets.length || !draft.source.trim() || !name.trim()}>
                {t('exp.create')}
              </Button>
            </div>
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
            <Card key={exp.id} data-experiment-id={exp.id} className="space-y-4 [overflow-wrap:anywhere]">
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
                      <th scope="col" className="px-3 py-2 font-medium">{t('exp.copy')}</th>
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
                            <VariantMessages messages={v.messages} />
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
