import { useState, type FormEvent } from 'react';
import { formatQaFinding, uiError, useDashboardCopy } from '../lib/dashboardMessages';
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
  const { t, locale } = useDashboardCopy();
  const [sourceTerm, setSourceTerm] = useState('');
  const [targetLocale, setTargetLocale] = useState('');
  const [targetTerm, setTargetTerm] = useState('');
  const [doNotTranslate, setDoNotTranslate] = useState(false);
  const [toneRule, setToneRule] = useState('');

  const targetCandidates = locales.filter((l) => l !== defaultLocale);
  const [aiLocale, setAiLocale] = useState(targetCandidates[0] ?? 'en');
  const [provider, setProvider] = useState<'gemini' | 'openai'>('gemini');
  const [draftTone, setAiTone] = useState<string>();
  const aiTone = draftTone ?? t('glossary.defaultTone');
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
      setAiError(uiError(err, locale, t('glossary.failed')));
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title={t('glossary.title')}
          description={t('glossary.description')}
        />

        <form onSubmit={handleAddTerm} className="mt-4 grid gap-2 sm:grid-cols-12">
          <Input
            value={sourceTerm}
            onChange={(e) => setSourceTerm(e.target.value)}
            aria-label={t('glossary.source')}
            placeholder={t('glossary.source')}
            className="text-xs sm:col-span-3"
            required
          />
          <Select
            aria-label={t('glossary.language')}
            value={targetLocale}
            onChange={(e) => setTargetLocale(e.target.value)}
            className="text-xs sm:col-span-2"
          >
            <option value="">{t('glossary.all')}</option>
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
            aria-label={t('glossary.target')}
            placeholder={t('glossary.target')}
            className="text-xs sm:col-span-3"
          />
          <label className="flex items-center gap-2 px-2 text-xs text-ink-muted sm:col-span-2">
            <input
              type="checkbox"
              checked={doNotTranslate}
              onChange={(e) => setDoNotTranslate(e.target.checked)}
            />
            {t('glossary.protected')}
          </label>
          <Button
            type="submit"
            variant="success"
            size="sm"
            disabled={busy}
            className="sm:col-span-2"
          >
            {t('glossary.add')}
          </Button>
          <Input
            value={toneRule}
            onChange={(e) => setToneRule(e.target.value)}
            aria-label={t('glossary.note')}
            placeholder={t('glossary.note')}
            className="py-1.5 text-xs sm:col-span-12"
          />
        </form>

        <div className="mt-4 space-y-2">
          {terms.length === 0 ? (
            <p className="text-sm text-ink-faint">{t('glossary.empty')}</p>
          ) : (
            terms.map((term) => (
              <div
                key={term.id}
                className="flex items-center justify-between rounded-lg border border-line bg-canvas px-4 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-brand">{term.sourceTerm}</span>
                  <span className="text-ink-faint">→</span>
                  {term.doNotTranslate ? (
                    <Badge tone="warning">{t('glossary.protected')}</Badge>
                  ) : (
                    <span className="text-ink">{term.targetTerm ?? t('glossary.unspecified')}</span>
                  )}
                  <Badge tone="neutral">{term.targetLocale ?? t('glossary.all')}</Badge>
                  {term.toneRule && <span className="text-ink-faint">({term.toneRule})</span>}
                </div>
                <Button
                  size="xs"
                  variant="danger"
                  aria-label={`${t('glossary.delete')} · ${term.sourceTerm} (${term.targetLocale ?? t('glossary.all')})`}
                  disabled={busy}
                  onClick={() => void onDeleteTerm(term.id)}
                >
                  {t('glossary.delete')}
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
              {t('glossary.ai')}
              <InfoTooltip label={t('glossary.ai')} text={t('glossary.help')} />
            </>
          }
          description={t('glossary.details')}
        />

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="text-ink-muted">{t('glossary.language')}</span>
            <Select value={aiLocale} onChange={(e) => setAiLocale(e.target.value)}>
              {locales.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </Select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-muted">{t('glossary.provider')}</span>
            <Select
              value={provider}
              onChange={(e) => setProvider(e.target.value as 'gemini' | 'openai')}
            >
              <option value="gemini">Google Gemini (gemini-2.5-flash)</option>
              <option value="openai">OpenAI (gpt-4o-mini)</option>
            </Select>
          </label>
          <label className="space-y-1 text-xs sm:col-span-2">
            <span className="text-ink-muted">{t('glossary.tone')}</span>
            <Input value={aiTone} onChange={(e) => setAiTone(e.target.value)} />
          </label>
          <label className="space-y-1 text-xs sm:col-span-2">
            <span className="text-ink-muted">
              {t('glossary.byok')}
            </span>
            <Input
              type="password"
              value={byokKey}
              onChange={(e) => setByokKey(e.target.value)}
              placeholder={t('glossary.keyHint')}
              className="font-mono"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap gap-2.5">
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void runAi(true)}>
            {t('glossary.preview')}
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void runAi(false)}>
            {t('glossary.save')}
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
              {aiResult.translatedCount === 0
                ? t('glossary.nothing')
                : `${t('glossary.result', { count: aiResult.translatedCount })} (${aiResult.provider}/${aiResult.model} · ${t(aiResult.dryRun ? 'glossary.preview' : 'glossary.saved')})`}
            </div>
            {aiResult.results.map((r) => (
              <div key={r.keyId} className="rounded-lg border border-line bg-surface px-3 py-2">
                <div className="font-mono text-brand">{r.key}</div>
                <div lang={aiLocale} dir="auto" className="mt-0.5 text-ink">{r.translated}</div>
                {r.qaFindings.length > 0 && (
                  <div className="mt-1 text-warning">
                    {t('glossary.warning')}: {r.qaFindings.map((f) => formatQaFinding(f, locale)).join(' / ')}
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
