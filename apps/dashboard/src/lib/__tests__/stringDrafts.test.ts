import { describe, expect, it } from 'vitest';
import { dirtyRowIds, editTranslation, newStringDraft } from '../stringDrafts';

const item = {
  id: 'hello',
  translations: { en: { value: 'Hello', status: 'draft', version: 1 } },
};
const locales = ['en', 'ko'];

describe('edited translations before publication', () => {
  it('keeps a deliberate deletion and drops a reverted edit without masking a refresh', () => {
    const cleared = editTranslation({}, item, 'en', '');
    expect(dirtyRowIds([item], locales, cleared)).toEqual(new Set(['hello']));
    const restored = editTranslation(cleared, item, 'en', 'Hello');
    expect(restored).toEqual({});
    expect(dirtyRowIds([item], locales, restored).size).toBe(0);
  });

  it('keeps edits in other locales and treats an absent translation like an empty field', () => {
    const en = editTranslation({}, item, 'en', 'Welcome');
    const both = editTranslation(en, item, 'ko', '환영합니다');
    expect(editTranslation(both, item, 'ko', '')).toEqual(en);
    expect(editTranslation(both, item, 'en', 'Hello')).toEqual({ hello: { ko: '환영합니다' } });
    expect(both.hello).toEqual({ en: 'Welcome', ko: '환영합니다' });
  });

  it('ignores archived rows, removed locales and values already reflected in the server response', () => {
    const drafts = editTranslation({}, item, 'ko', '안녕');
    const updated = { ...item, translations: { ko: { value: '안녕', status: 'draft', version: 1 } } };
    expect(dirtyRowIds([], locales, drafts).size).toBe(0);
    expect(dirtyRowIds([item], ['en'], drafts).size).toBe(0);
    expect(dirtyRowIds([updated], locales, drafts).size).toBe(0);
    expect(dirtyRowIds([item], locales, drafts).has(item.id)).toBe(true);
  });

  it('distinguishes unfinished new entries from a blank form and saves only visible nonblank inputs', () => {
    expect(newStringDraft(' ', ' ', { en: ' ', ja: 'hidden' }, locales)).toEqual({
      translations: {}, hasTranslation: false, dirty: false,
    });
    expect(newStringDraft('title', '', {}, locales)).toMatchObject({ dirty: true, hasTranslation: false });
    expect(newStringDraft('', 'context', {}, locales).dirty).toBe(true);
    expect(newStringDraft('', '', { en: ' ', ko: ' 제목 ', ja: 'hidden' }, locales)).toEqual({
      translations: { ko: '제목' }, hasTranslation: true, dirty: true,
    });
  });
});
