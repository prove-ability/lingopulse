import { useMemo, useState, type FormEvent } from 'react';
import { getLocaleDirection, interpolate } from '@lingopulse/core';
import type { StringItem } from '../lib/api';
import { Badge, Button, Card, Input, Select, TextArea } from './ui';

interface StringsTabProps {
  locales: string[];
  items: StringItem[];
  busy: boolean;
  onSaveString: (input: {
    namespace: string;
    key: string;
    contextNote?: string;
    translations: Record<string, string>;
  }) => Promise<void>;
  onArchiveString: (keyId: string) => Promise<void>;
  onImportJson: (input: {
    locale: string;
    namespace: string;
    messages: Record<string, unknown>;
  }) => Promise<void>;
  onSeedSample: () => Promise<void>;
}

type FilterMode = 'all' | 'untranslated' | 'qa';

/**
 * Live Neon DB string editor with search, untranslated/QA filtering, 1-click starter seeder,
 * Korean josa live preview, and RTL-aware locale inputs.
 */
export function StringsTab({
  locales,
  items,
  busy,
  onSaveString,
  onArchiveString,
  onImportJson,
  onSeedSample,
}: StringsTabProps) {
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [newNs, setNewNs] = useState('common');
  const [newKey, setNewKey] = useState('');
  const [newContext, setNewContext] = useState('');
  const [newValues, setNewValues] = useState<Record<string, string>>({});

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');

  const [showImport, setShowImport] = useState(false);
  const [importLocale, setImportLocale] = useState(locales[0] ?? 'ko');
  const [importNs, setImportNs] = useState('common');
  const [importText, setImportText] = useState(
    '{\n  "checkout": {\n    "cta": "{planName}{planName|으로/로} 시작하기"\n  },\n  "nav": {\n    "pricing": "요금제"\n  }\n}'
  );
  const [importError, setImportError] = useState<string | null>(null);
  const [samplePlan, setSamplePlan] = useState('프로');

  function getDraftValue(item: StringItem, locale: string): string {
    return drafts[item.id]?.[locale] ?? item.translations[locale]?.value ?? '';
  }

  function setDraftValue(itemId: string, locale: string, value: string) {
    setDrafts((prev) => ({
      ...prev,
      [itemId]: { ...(prev[itemId] ?? {}), [locale]: value },
    }));
  }

  async function handleRowSave(item: StringItem) {
    const merged: Record<string, string> = {};
    for (const loc of locales) {
      const val = getDraftValue(item, loc);
      if (val !== '' || item.translations[loc]) {
        merged[loc] = val;
      }
    }
    await onSaveString({
      namespace: item.namespace,
      key: item.key,
      contextNote: item.contextNote ?? undefined,
      translations: merged,
    });
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
  }

  async function handleAddSubmit(e: FormEvent) {
    e.preventDefault();
    if (!newKey.trim()) return;
    const filtered: Record<string, string> = {};
    for (const loc of locales) {
      const v = newValues[loc]?.trim();
      if (v) filtered[loc] = v;
    }
    if (Object.keys(filtered).length === 0) return;

    await onSaveString({
      namespace: newNs.trim() || 'common',
      key: newKey.trim(),
      contextNote: newContext.trim() || undefined,
      translations: filtered,
    });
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
        throw new Error('JSON 최상위는 객체({ ... })여야 합니다.');
      }
      await onImportJson({
        locale: importLocale,
        namespace: importNs.trim() || 'common',
        messages: parsed,
      });
      setShowImport(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'JSON 파싱 실패');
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

  const firstKo = items[0]
    ? getDraftValue(items[0], 'ko') || '{planName}{planName|으로/로} 시작하기'
    : '{planName}{planName|으로/로} 시작하기';

  return (
    <section className="space-y-5">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs text-ink-muted">
            한국어 조사 미리보기 (
            <code className="rounded bg-elevated px-1 py-0.5 font-mono text-[11px] text-ink">
              planName
            </code>
            ):
          </span>
          <Input
            value={samplePlan}
            onChange={(e) => setSamplePlan(e.target.value)}
            className="w-28 py-1 text-xs"
          />
          <span className="text-xs font-semibold text-brand">
            → {interpolate(firstKo, { planName: samplePlan }, 'ko')}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="xs" disabled={busy} onClick={() => void onSeedSample()}>
            샘플 5개 채우기
          </Button>
          <Button variant="secondary" size="xs" onClick={() => setShowImport((v) => !v)}>
            {showImport ? 'JSON 임포트 닫기' : 'i18next JSON 일괄 임포트'}
          </Button>
        </div>
      </Card>

      {showImport && (
        <Card tone="brand">
          <form onSubmit={handleImportSubmit} className="space-y-3">
            <div className="flex items-center gap-3">
              <Select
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
                placeholder="namespace (예: common)"
                className="w-40 py-1.5 text-xs"
              />
            </div>
            <TextArea
              rows={7}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              className="font-mono text-xs"
            />
            {importError && <p className="text-xs text-danger">{importError}</p>}
            <Button type="submit" size="sm" disabled={busy}>
              Neon DB에 일괄 임포트
            </Button>
          </form>
        </Card>
      )}

      <Card className="p-4">
        <form onSubmit={handleAddSubmit} className="grid gap-2 md:grid-cols-12">
          <Input
            value={newNs}
            onChange={(e) => setNewNs(e.target.value)}
            placeholder="ns"
            className="py-1.5 text-xs md:col-span-2"
          />
          <Input
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            placeholder="새 키 (예: hero.title)"
            className="py-1.5 font-mono text-xs md:col-span-3"
            required
          />
          {locales.slice(0, 2).map((loc) => (
            <Input
              key={loc}
              dir={getLocaleDirection(loc)}
              value={newValues[loc] ?? ''}
              onChange={(e) => setNewValues((p) => ({ ...p, [loc]: e.target.value }))}
              placeholder={`${loc} 문구`}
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
            추가
          </Button>
          <Input
            value={newContext}
            onChange={(e) => setNewContext(e.target.value)}
            placeholder="선택: 맥락 메모 (예: 결제 메인 버튼, 최대 12자)"
            className="py-1 text-xs md:col-span-12"
          />
        </form>
      </Card>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="키 이름, 네임스페이스, 번역 문구 검색..."
          className="max-w-sm py-1.5 text-xs"
        />
        <div className="inline-flex rounded-lg border border-line bg-elevated p-0.5 text-xs">
          {(
            [
              { id: 'all', label: `전체 (${items.length})` },
              { id: 'untranslated', label: '미번역만' },
              { id: 'qa', label: 'QA 이슈만' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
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
          <caption className="sr-only">프로젝트 다국어 문구 목록</caption>
          <thead className="border-b border-line bg-elevated text-[11px] uppercase tracking-wider text-ink-muted">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">
                Key / 맥락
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
                작업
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
                        아직 등록된 문구가 없습니다. 다국어 샘플 5개로 10초 만에 OTA 배포와 QA를
                        체험해 보세요!
                      </p>
                      <Button size="sm" disabled={busy} onClick={() => void onSeedSample()}>
                        샘플 문구 5개 1클릭 채우기 →
                      </Button>
                    </div>
                  ) : (
                    <p className="text-sm text-ink-faint">검색/필터 조건에 맞는 문구가 없습니다.</p>
                  )}
                </td>
              </tr>
            ) : (
              filteredItems.map((item) => {
                const isDirty = Boolean(drafts[item.id]);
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
                              {`{${p}}`}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </td>
                    {locales.map((loc) => {
                      const missing = item.qa.missingPlaceholders[loc];
                      return (
                        <td key={loc} className="px-4 py-3 align-top">
                          <Input
                            dir={getLocaleDirection(loc)}
                            value={getDraftValue(item, loc)}
                            onChange={(e) => setDraftValue(item.id, loc, e.target.value)}
                            className={`min-w-44 py-1.5 text-sm ${missing ? 'border-danger' : ''}`}
                          />
                          {missing && (
                            <div className="mt-1 text-[11px] font-medium text-danger">
                              누락 변수: {missing.join(', ')}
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
                          onClick={() => void handleRowSave(item)}
                        >
                          저장
                        </Button>
                        <Button
                          size="xs"
                          variant="danger"
                          disabled={busy}
                          onClick={() => void onArchiveString(item.id)}
                        >
                          삭제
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
