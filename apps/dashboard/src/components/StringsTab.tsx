import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { uiError, useDashboardCopy } from '../lib/dashboardMessages';
import { getLocaleDirection, interpolate, placeholderLabel } from '@lingopulse/core';
import type { StringItem } from '../lib/api';
import { dirtyRowIds, editTranslation, newStringDraft, type StringDrafts } from '../lib/stringDrafts';
import { Badge, Button, Card, Input, Select, TextArea } from './ui';

interface StringsTabProps {
  locales: string[];
  items: StringItem[];
  busy: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onSaveString: (input: {
    namespace: string;
    key: string;
    contextNote?: string;
    translations: Record<string, string>;
  }) => Promise<boolean>;
  onArchiveString: (keyId: string) => Promise<void>;
  onImportJson: (input: {
    locale: string;
    namespace: string;
    messages: Record<string, unknown>;
  }) => Promise<void>;
  onSeedSample: () => Promise<void>;
}

type FilterMode = 'all' | 'untranslated' | 'qa';

const IMPORT_COPY = {
  ko: { example: '{planName}{planName|으로/로} 시작하기', failed: '문구를 가져오지 못했습니다.' },
  en: { example: 'Start with {planName}', failed: 'Could not import strings.' },
  'zh-Hans': { example: '开始使用 {planName}', failed: '无法导入文案。' },
  'zh-Hant': { example: '開始使用 {planName}', failed: '無法匯入文案。' },
};

/**
 * Live Neon DB string editor with search, untranslated/QA filtering, 1-click starter seeder,
 * Korean josa live preview, and RTL-aware locale inputs.
 */
export function StringsTab({
  locales,
  items,
  busy,
  onDirtyChange,
  onSaveString,
  onArchiveString,
  onImportJson,
  onSeedSample,
}: StringsTabProps) {
  const { t, locale } = useDashboardCopy();
  const [drafts, setDrafts] = useState<StringDrafts>({});
  const [newNs, setNewNs] = useState('common');
  const [newKey, setNewKey] = useState('');
  const [newContext, setNewContext] = useState('');
  const [newValues, setNewValues] = useState<Record<string, string>>({});

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');

  const [showImport, setShowImport] = useState(false);
  const [importLocale, setImportLocale] = useState(locales[0] ?? 'ko');
  const [importNs, setImportNs] = useState('common');
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [samplePlan, setSamplePlan] = useState('프로');

  function getDraftValue(item: StringItem, locale: string): string {
    return drafts[item.id]?.[locale] ?? item.translations[locale]?.value ?? '';
  }

  const dirtyRows = useMemo(() => dirtyRowIds(items, locales, drafts), [items, locales, drafts]);
  const addLocales = locales.slice(0, 2);
  const pending = newStringDraft(newKey, newContext, newValues, addLocales);
  const dirty = pending.dirty || dirtyRows.size > 0 || (showImport && !!importText.trim());
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  async function handleRowSave(item: StringItem) {
    const merged: Record<string, string> = {};
    for (const loc of locales) {
      const val = getDraftValue(item, loc);
      if (val !== '' || item.translations[loc]) {
        merged[loc] = val;
      }
    }
    const saved = await onSaveString({
      namespace: item.namespace,
      key: item.key,
      contextNote: item.contextNote ?? undefined,
      translations: merged,
    });
    if (!saved) return;
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
  }

  async function handleAddSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || !newKey.trim() || !pending.hasTranslation) return;

    const saved = await onSaveString({
      namespace: newNs.trim() || 'common',
      key: newKey.trim(),
      contextNote: newContext.trim() || undefined,
      translations: pending.translations,
    });
    if (!saved) return;
    setNewKey('');
    setNewContext('');
    setNewValues({});
  }

  async function handleImportSubmit(e: FormEvent) {
    e.preventDefault();
    setImportError(null);
    try {
      const parsed = JSON.parse(importText) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setImportError(t('strings.jsonObject'));
        return;
      }
      await onImportJson({
        locale: importLocale,
        namespace: importNs.trim() || 'common',
        messages: parsed,
      });
      setImportText('');
      setShowImport(false);
    } catch (err) {
      setImportError(err instanceof SyntaxError ? t('strings.invalidJson') : uiError(err, locale, IMPORT_COPY[locale].failed));
    }
  }

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (filterMode === 'untranslated') {
        const hasMissing = locales.some((loc) => !item.translations[loc]?.value?.trim());
        if (!hasMissing) return false;
      } else if (filterMode === 'qa') {
        const hasIssues =
          Object.keys(item.qa.missingPlaceholders).length > 0 ||
          Object.values(item.qa.findings ?? {}).some((list) => list.length > 0);
        if (!hasIssues) return false;
      }

      if (!q) return true;
      if (`${item.namespace}:${item.key}`.toLowerCase().includes(q)) return true;
      if (item.contextNote?.toLowerCase().includes(q)) return true;
      return Object.values(item.translations).some((t) =>
        t.value.toLowerCase().includes(q)
      );
    });
  }, [items, locales, searchQuery, filterMode]);

  const previewItem = items.find((item) => getDraftValue(item, 'ko').includes('{planName|'));
  const previewTemplate = previewItem
    ? getDraftValue(previewItem, 'ko')
    : IMPORT_COPY.ko.example;

  return (
    <section className="space-y-5">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="sample-plan" className="text-xs text-ink-muted">
            {t('strings.preview')} (
            <code className="rounded bg-elevated px-1 py-0.5 font-mono text-[11px] text-ink">
              planName
            </code>
            ):
          </label>
          <Input
            id="sample-plan"
            lang="ko"
            value={samplePlan}
            onChange={(e) => setSamplePlan(e.target.value)}
            className="w-28 py-1 text-xs"
          />
          <span lang="ko" className="text-xs font-semibold text-brand">
            → {interpolate(previewTemplate, { planName: samplePlan }, 'ko')}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="xs" disabled={busy} onClick={() => void onSeedSample()}>
            {t('strings.seed')}
          </Button>
          <Button variant="secondary" size="xs" aria-expanded={showImport} onClick={() => setShowImport((v) => !v)}>
            {showImport ? t('strings.closeImport') : t('strings.openImport')}
          </Button>
        </div>
      </Card>

      {showImport && (
        <Card tone="brand">
          <form onSubmit={handleImportSubmit} className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <Select
                aria-label={t('strings.locale')}
                value={importLocale}
                onChange={(e) => setImportLocale(e.target.value)}
                className="w-32 py-1.5 text-xs"
              >
                {locales.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </Select>
              <Input
                value={importNs}
                onChange={(e) => setImportNs(e.target.value)}
                aria-label={t('strings.namespace')}
                placeholder={t('strings.namespace')}
                className="w-40 py-1.5 text-xs"
              />
            </div>
            <TextArea
              rows={7}
              readOnly={busy}
              aria-label={t('strings.json')}
              placeholder={JSON.stringify({ checkout: { cta: IMPORT_COPY[locale].example } })}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              className="font-mono text-xs"
            />
            {importError && <p role="alert" className="text-xs text-danger">{importError}</p>}
            <Button type="submit" size="sm" disabled={busy || !importText.trim()}>
              {t('strings.import')}
            </Button>
          </form>
        </Card>
      )}

      <Card className="p-4">
        <form onSubmit={handleAddSubmit} aria-label={t('strings.newKey')} className="grid gap-2 md:grid-cols-12">
          <Input
            aria-label={t('strings.namespace')}
            value={newNs}
            readOnly={busy}
            onChange={(e) => setNewNs(e.target.value)}
            placeholder={t('strings.namespace')}
            className="py-1.5 text-xs md:col-span-2"
          />
          <Input
            value={newKey}
            readOnly={busy}
            pattern=".*\S.*"
            onChange={(e) => setNewKey(e.target.value)}
            aria-label={t('strings.newKey')}
            placeholder={t('strings.newKey')}
            className="py-1.5 font-mono text-xs md:col-span-3"
            required
          />
          {addLocales.map((loc, index) => (
            <Input
              key={loc}
              dir={getLocaleDirection(loc)}
              lang={loc}
              value={newValues[loc] ?? ''}
              readOnly={busy}
              required={index === 0 && !pending.hasTranslation}
              pattern={index === 0 && !pending.hasTranslation ? '.*\\S.*' : undefined}
              onChange={(e) => setNewValues((p) => ({ ...p, [loc]: e.target.value }))}
              aria-label={t('strings.copy', { locale: loc })}
              placeholder={t('strings.copy', { locale: loc })}
              className="py-1.5 text-xs md:col-span-3"
            />
          ))}
          <Button
            type="submit"
            variant="success"
            size="xs"
            disabled={busy}
            className="md:col-span-1"
          >
            {t('strings.add')}
          </Button>
          <Input
            value={newContext}
            readOnly={busy}
            onChange={(e) => setNewContext(e.target.value)}
            aria-label={t('strings.context')}
            placeholder={t('strings.context')}
            className="py-1 text-xs md:col-span-12"
          />
        </form>
      </Card>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          aria-label={t('strings.search')}
          placeholder={t('strings.search')}
          className="max-w-sm py-1.5 text-xs"
        />
        <div className="inline-flex rounded-lg border border-line bg-elevated p-0.5 text-xs">
          {(
            [
              { id: 'all', label: t('strings.all', { count: items.length }) },
              { id: 'untranslated', label: t('strings.untranslated') },
              { id: 'qa', label: t('strings.qa') },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filterMode === f.id}
              onClick={() => setFilterMode(f.id)}
              className={`cursor-pointer rounded-md px-3 py-1 font-medium transition-colors ${
                filterMode === f.id
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <Card as="div" padded={false} className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{t('strings.caption')}</caption>
          <thead className="border-b border-line bg-elevated text-[11px] uppercase tracking-wider text-ink-muted">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">
                {t('strings.key')}
              </th>
              {locales.map((loc) => (
                <th scope="col" key={loc} className="px-4 py-3 font-medium">
                  <span>{loc}</span>
                  {getLocaleDirection(loc) === 'rtl' && (
                    <Badge tone="neutral" className="ml-1.5 text-[9px]">
                      RTL
                    </Badge>
                  )}
                </th>
              ))}
              <th scope="col" className="px-4 py-3 text-right font-medium">
                {t('strings.actions')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filteredItems.length === 0 ? (
              <tr>
                <td colSpan={locales.length + 2} className="px-4 py-10 text-center">
                  {items.length === 0 ? (
                    <div className="space-y-3">
                      <p className="text-sm text-ink-muted">
                        {t('strings.empty')}
                      </p>
                      <Button size="sm" disabled={busy} onClick={() => void onSeedSample()}>
                        {t('strings.seedLink')}
                      </Button>
                    </div>
                  ) : (
                    <p className="text-sm text-ink-faint">{t('strings.noResults')}</p>
                  )}
                </td>
              </tr>
            ) : (
              filteredItems.map((item) => {
                const isDirty = dirtyRows.has(item.id);
                const hasQaWarn = Object.keys(item.qa.missingPlaceholders).length > 0;
                return (
                  <tr key={item.id} className={hasQaWarn ? 'bg-rose-500/5' : undefined}>
                    <td className="px-4 py-3 align-top">
                      <div className="font-mono text-xs font-medium text-brand">
                        {item.namespace}:{item.key}
                      </div>
                      {item.contextNote && (
                        <div className="mt-1 text-xs text-ink-faint">{item.contextNote}</div>
                      )}
                      {item.placeholders.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {item.placeholders.map((p) => (
                            <Badge key={p} tone="neutral" className="font-mono text-[10px]">
                              {placeholderLabel(p)}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </td>
                    {locales.map((loc) => {
                      const missing = item.qa.missingPlaceholders[loc];
                      const errorId = missing ? `missing-${item.id}-${loc}` : undefined;
                      return (
                        <td key={loc} className="px-4 py-3 align-top">
                          <Input
                            dir={getLocaleDirection(loc)}
                            lang={loc}
                            aria-label={`${item.namespace}:${item.key} (${loc})`}
                            aria-invalid={missing ? true : undefined}
                            aria-describedby={errorId}
                            value={getDraftValue(item, loc)}
                            readOnly={busy}
                            onChange={(e) => {
                              const value = e.target.value;
                              setDrafts(prev => editTranslation(prev, item, loc, value));
                            }}
                            className={`min-w-44 py-1.5 text-sm ${missing ? 'border-danger' : ''}`}
                          />
                          {missing && (
                            <div id={errorId} className="mt-1 text-[11px] font-medium text-danger">
                              {t('strings.missing')}: {missing.map(placeholderLabel).join(', ')}
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-4 py-3 text-right align-top">
                      <div className="inline-flex gap-1.5">
                        <Button
                          size="xs"
                          disabled={busy || !isDirty}
                          aria-label={`${t('strings.save')} · ${item.namespace}:${item.key}`}
                          onClick={() => void handleRowSave(item)}
                        >
                          {t('strings.save')}
                        </Button>
                        <Button
                          size="xs"
                          variant="danger"
                          disabled={busy}
                          aria-label={`${t('strings.archive')} · ${item.namespace}:${item.key}`}
                          onClick={() => void onArchiveString(item.id)}
                        >
                          {t('strings.archive')}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </Card>
    </section>
  );
}
