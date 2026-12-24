import { useState, type FormEvent } from 'react';
import { interpolate } from '@lingopulse/core';
import type { StringItem } from '../lib/api';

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
}

/**
 * Live Neon DB string editor with inline save, archive, Korean josa preview,
 * and nested i18next JSON bulk import.
 */
export function StringsTab({
  locales,
  items,
  busy,
  onSaveString,
  onArchiveString,
  onImportJson,
}: StringsTabProps) {
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [newNs, setNewNs] = useState('common');
  const [newKey, setNewKey] = useState('');
  const [newContext, setNewContext] = useState('');
  const [newValues, setNewValues] = useState<Record<string, string>>({});

  const [showImport, setShowImport] = useState(false);
  const [importLocale, setImportLocale] = useState(locales[0] ?? 'ko');
  const [importNs, setImportNs] = useState('common');
  const [importText, setImportText] = useState(
    '{\n  "checkout": {\n    "cta": "{planName} {planName|으로/로} 시작하기"\n  },\n  "nav": {\n    "pricing": "요금제"\n  }\n}'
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

  const firstKo = items[0] ? getDraftValue(items[0], 'ko') : '{planName} {planName|으로/로} 시작하기';

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm">
        <div className="flex items-center gap-3">
          <span className="text-slate-400">한국어 조사 미리보기 (`planName`):</span>
          <input
            value={samplePlan}
            onChange={(e) => setSamplePlan(e.target.value)}
            className="w-28 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-100"
          />
          <span className="font-medium text-indigo-300">
            → {interpolate(firstKo, { planName: samplePlan })}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowImport((v) => !v)}
          className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          {showImport ? 'JSON 임포트 닫기' : 'i18next JSON 일괄 임포트'}
        </button>
      </div>

      {showImport && (
        <form
          onSubmit={handleImportSubmit}
          className="space-y-3 rounded-xl border border-indigo-500/30 bg-slate-900/80 p-5"
        >
          <div className="flex items-center gap-3">
            <select
              value={importLocale}
              onChange={(e) => setImportLocale(e.target.value)}
              className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
            >
              {locales.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
            <input
              value={importNs}
              onChange={(e) => setImportNs(e.target.value)}
              placeholder="namespace (예: common)"
              className="w-40 rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
            />
          </div>
          <textarea
            rows={7}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-200"
          />
          {importError && <p className="text-xs text-rose-400">{importError}</p>}
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            Neon DB에 일괄 임포트
          </button>
        </form>
      )}

      <form
        onSubmit={handleAddSubmit}
        className="grid gap-2 rounded-xl border border-slate-800 bg-slate-900/40 p-4 md:grid-cols-12"
      >
        <input
          value={newNs}
          onChange={(e) => setNewNs(e.target.value)}
          placeholder="ns"
          className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs md:col-span-2"
        />
        <input
          value={newKey}
          onChange={(e) => setNewKey(e.target.value)}
          placeholder="새 키 (예: hero.title)"
          className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs md:col-span-3"
          required
        />
        {locales.slice(0, 2).map((loc) => (
          <input
            key={loc}
            value={newValues[loc] ?? ''}
            onChange={(e) => setNewValues((p) => ({ ...p, [loc]: e.target.value }))}
            placeholder={`${loc} 문구`}
            className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs md:col-span-3"
          />
        ))}
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 md:col-span-1"
        >
          추가
        </button>
        <input
          value={newContext}
          onChange={(e) => setNewContext(e.target.value)}
          placeholder="선택: 맥락 메모 (예: 결제 메인 버튼, 최대 12자)"
          className="rounded border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 md:col-span-12"
        />
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/50">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
            <tr>
              <th className="px-4 py-3">Key / 맥락</th>
              {locales.map((loc) => (
                <th key={loc} className="px-4 py-3">
                  {loc}
                </th>
              ))}
              <th className="px-4 py-3 text-right">작업</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {items.length === 0 ? (
              <tr>
                <td colSpan={locales.length + 2} className="px-4 py-8 text-center text-slate-500">
                  등록된 문구가 없습니다. 위에서 키를 추가하거나 JSON을 임포트하세요.
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const isDirty = Boolean(drafts[item.id]);
                const hasQaWarn = Object.keys(item.qa.missingPlaceholders).length > 0;
                return (
                  <tr key={item.id} className={hasQaWarn ? 'bg-rose-950/15' : undefined}>
                    <td className="px-4 py-3 align-top">
                      <div className="font-mono text-xs text-indigo-300">
                        {item.namespace}:{item.key}
                      </div>
                      {item.contextNote && (
                        <div className="mt-1 text-xs text-slate-500">{item.contextNote}</div>
                      )}
                      {item.placeholders.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {item.placeholders.map((p) => (
                            <span
                              key={p}
                              className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
                            >
                              {`{${p}}`}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    {locales.map((loc) => {
                      const missing = item.qa.missingPlaceholders[loc];
                      return (
                        <td key={loc} className="px-4 py-3 align-top">
                          <input
                            value={getDraftValue(item, loc)}
                            onChange={(e) => setDraftValue(item.id, loc, e.target.value)}
                            className={`w-full rounded border bg-slate-950 px-3 py-1.5 text-sm ${
                              missing ? 'border-rose-500' : 'border-slate-700'
                            }`}
                          />
                          {missing && (
                            <div className="mt-1 text-[11px] text-rose-400">
                              누락 변수: {missing.join(', ')}
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-4 py-3 text-right align-top">
                      <div className="inline-flex gap-2">
                        <button
                          type="button"
                          disabled={busy || !isDirty}
                          onClick={() => void handleRowSave(item)}
                          className="rounded bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
                        >
                          저장
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onArchiveString(item.id)}
                          className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-400 hover:border-rose-500/50 hover:text-rose-300"
                        >
                          삭제
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
