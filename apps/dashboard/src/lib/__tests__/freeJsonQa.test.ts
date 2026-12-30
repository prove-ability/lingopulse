import { describe, expect, it } from 'vitest';
import { analyzeJson, countLabel, type TargetLocale } from '../freeJsonQa.js';

function check(source: string, target: string, lang: TargetLocale = 'ko') {
  const result = analyzeJson(
    JSON.stringify({ title: source }),
    JSON.stringify({ title: target }),
    lang,
    'en'
  );
  if (result.state !== 'checked') throw new Error(result.message);
  return result;
}

describe('Free JSON QA', () => {
  it.each([
    ['zh-Hans', '对象', '语法错误', '个字符', '译文中缺少', '占位符'],
    ['zh-Hant', '物件', '語法錯誤', '個字元', '譯文中缺少', '預留位置'],
  ] as const)('validates Chinese targets with %s diagnostics', (locale, obj, syntax, length, key, token) => {
    const source = '{"a":"Save","b":"Hi {{name}}","c":"OK"}';
    const target = JSON.stringify({ a: '文'.repeat(20), b: '你好' });
    expect(analyzeJson(source, target, locale, locale)).toMatchObject({
      errorCount: 2,
      warningCount: 1,
      rows: [
        { code: 'length_overflow', message: expect.stringContaining(length) },
        { code: 'placeholder_mismatch', message: expect.stringContaining(token) },
        { code: 'missing_key', message: expect.stringContaining(key) },
      ],
    });
    expect(analyzeJson('[]', '{}', locale, locale)).toMatchObject({
      state: 'invalid', message: expect.stringContaining(obj),
    });
    expect(analyzeJson('{}', '{', locale, locale)).toMatchObject({
      state: 'invalid', message: expect.stringContaining(syntax),
    });
    expect(analyzeJson('{"hi":"Hi {name}"}', '{"hi":"你好，{name}"}', locale, 'en'))
      .toMatchObject({ state: 'checked', rows: [] });
  });

  it.each([
    ['Hello {{ name }}', '안녕하세요', 1],
    ['Hello {{name}}', '안녕하세요 {{ name }}', 0],
    ['Hello {{name}}', '안녕하세요 {name}', 1],
    ['Hello {name}', '안녕하세요 {{name}}', 1],
    ['Hello {{name}} {name}', '안녕하세요 {{name}}', 1],
    ['Hi {{user.name}}', 'Hi {{user.id}}', 1],
    ['{{price, number}}', '{{ price }}', 0],
    ['{{- name}}', 'Hello', 1],
    ['{{user}} {{user}}', '{{user}}', 0],
    ['Start with {planName}', '{planName}{planName|으로/로} 시작하기', 0],
    ['Start with {planName}', '{planName|으로/로} 시작하기', 1],
    ['{count} files', '{count|one:# file/other:# files}', 0],
  ] as const)('compares %s with %s', (src, tgt, errors) => {
    const result = check(src, tgt);
    expect(result.errorCount).toBe(errors);
    if (errors) expect(result.rows[0]?.code).toBe('placeholder_mismatch');
  });

  it('keeps the original variable and the matching particle pair', () => {
    const target = '{planName}으로 {user}가 {item}을 {user}가';
    const source = 'Get {item} for {user} with {planName}';
    expect(check(source, target).rows).toMatchObject([
      {
        code: 'korean_josa',
        severity: 'warning',
        suggestions: ['{planName}{planName|으로/로}', '{user}{user|이/가}', '{item}{item|을/를}'],
      },
    ]);
    expect(check(source, target, 'ja').rows).toEqual([]);
  });

  it('distinguishes missing keys from blank source data', () => {
    expect(check('Hi {name}', '  ').rows).toMatchObject([{ code: 'missing_key' }]);
    expect(analyzeJson('{"a":"Hi"}', '{}', 'ko', 'ko')).toMatchObject({ errorCount: 1 });
    for (const source of ['{}', '{"a":null}', '{"a":{}}']) {
      expect(analyzeJson(source, '{}', 'ko', 'en')).toMatchObject({
        state: 'empty',
        message: expect.stringContaining('No keys'),
      });
    }
    expect(analyzeJson('{}', '{}', 'ko', 'ko')).toMatchObject({
      state: 'empty',
      message: expect.stringContaining('검사할'),
    });
  });

  it('prioritizes invalid inputs and recovers on valid JSON', () => {
    for (const json of ['{', 'null', '[]', '42']) {
      expect(analyzeJson(json, json, 'ko', 'en')).toMatchObject({
        state: 'invalid',
        message: expect.stringContaining('Source JSON'),
      });
      expect(analyzeJson('{}', json, 'ko', 'ko')).toMatchObject({
        state: 'invalid',
        message: expect.stringContaining('번역 JSON'),
      });
    }
    expect(check('Save', '저장').rows).toEqual([]);
  });

  it('keeps the length threshold and translates the warning', () => {
    expect(check('Save', 'a'.repeat(18)).rows).toEqual([]);
    expect(check('Save', 'a'.repeat(19)).rows).toMatchObject([
      { code: 'length_overflow', message: expect.stringContaining('4 → 19 characters') },
    ]);
  });

  it('inflects summary labels', () => {
    expect(countLabel(1, 'key')).toBe('1 key');
    expect(countLabel(1, 'error')).toBe('1 error');
    expect(countLabel(1, 'warning')).toBe('1 warning');
    expect(countLabel(0, 'error')).toBe('0 errors');
    expect(countLabel(2, 'warning')).toBe('2 warnings');
  });
});
