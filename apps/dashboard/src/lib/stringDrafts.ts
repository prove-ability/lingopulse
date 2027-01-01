import type { StringItem } from './api';

type Values = Record<string, string>;
type Row = Pick<StringItem, 'id' | 'translations'>;
export type StringDrafts = Record<string, Values>;

// Reverting a field must also let future refreshes display its server value.
export function editTranslation(drafts: StringDrafts, item: Row, locale: string, value: string): StringDrafts {
  const row = { ...drafts[item.id] };
  if ((item.translations[locale]?.value ?? '') === value) delete row[locale];
  else row[locale] = value;
  const next = { ...drafts };
  if (Object.keys(row).length) next[item.id] = row;
  else delete next[item.id];
  return next;
}

export function dirtyRowIds(items: Row[], locales: string[], drafts: StringDrafts): Set<string> {
  const ids = new Set<string>();
  for (const item of items) {
    const row = drafts[item.id];
    if (row && locales.some(loc => row[loc] !== undefined && row[loc] !== (item.translations[loc]?.value ?? ''))) {
      ids.add(item.id);
    }
  }
  return ids;
}

// The namespace is a persistent preference for the next entry.
export function newStringDraft(key: string, context: string, values: Values, locales: string[]) {
  const translations: Values = {};
  for (const locale of locales) {
    const value = values[locale]?.trim();
    if (value) translations[locale] = value;
  }
  const hasTranslation = Object.keys(translations).length > 0;
  return { translations, hasTranslation, dirty: hasTranslation || Boolean(key.trim() || context.trim()) };
}
