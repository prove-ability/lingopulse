import { describe, expect, it } from 'vitest';
import {
  extractPlaceholders,
  interpolate,
  pickKoreanJosa,
} from '../interpolate.js';

describe('extractPlaceholders', () => {
  it('extracts unique variable names across plain and josa tokens', () => {
    const vars = extractPlaceholders(
      '{planName} {planName|으로/로} {count}명 ({planName})'
    );
    expect(vars).toEqual(['planName', 'count']);
  });

  it('returns an empty array when no placeholders exist', () => {
    expect(extractPlaceholders('요금제 안내')).toEqual([]);
    expect(extractPlaceholders('')).toEqual([]);
  });

  it('ignores malformed braces', () => {
    expect(extractPlaceholders('{unclosed and } stray {}')).toEqual([]);
  });
});

describe('pickKoreanJosa', () => {
  it('selects standard 받침 / 무받침 particles accurately', () => {
    expect(pickKoreanJosa('수박', '이/가')).toBe('이');
    expect(pickKoreanJosa('사과', '이/가')).toBe('가');

    expect(pickKoreanJosa('책', '을/를')).toBe('을');
    expect(pickKoreanJosa('커피', '을/를')).toBe('를');

    expect(pickKoreanJosa('사람', '은/는')).toBe('은');
    expect(pickKoreanJosa('나무', '은/는')).toBe('는');

    expect(pickKoreanJosa('책', '과/와')).toBe('과');
    expect(pickKoreanJosa('커피', '과/와')).toBe('와');
  });

  it('normalizes reversed pair ordering written by translators', () => {
    expect(pickKoreanJosa('수박', '가/이')).toBe('이');
    expect(pickKoreanJosa('사과', '가/이')).toBe('가');
    expect(pickKoreanJosa('책', '를/을')).toBe('을');
    expect(pickKoreanJosa('책', '와/과')).toBe('과');
    expect(pickKoreanJosa('부산', '로/으로')).toBe('으로');
    expect(pickKoreanJosa('프로', '로/으로')).toBe('로');
  });

  it('applies the Korean ㄹ-받침 exception for 으로/로', () => {
    // ㄹ 받침 -> 로 (not 으로)
    expect(pickKoreanJosa('서울', '으로/로')).toBe('로');
    expect(pickKoreanJosa('하늘', '으로/로')).toBe('로');
    expect(pickKoreanJosa('메일', '으로/로')).toBe('로');

    // Non-ㄹ 받침 -> 으로
    expect(pickKoreanJosa('부산', '으로/로')).toBe('으로');
    expect(pickKoreanJosa('팀플랜', '으로/로')).toBe('으로');

    // No 받침 -> 로
    expect(pickKoreanJosa('프로', '으로/로')).toBe('로');
  });

  it('handles Arabic numerals according to Korean reading (including ㄹ digits 1, 7, 8)', () => {
    expect(pickKoreanJosa('0', '으로/로')).toBe('으로'); // 영 (ㅇ)
    expect(pickKoreanJosa('1', '으로/로')).toBe('로'); // 일 (ㄹ)
    expect(pickKoreanJosa('2', '으로/로')).toBe('로'); // 이 (무받침)
    expect(pickKoreanJosa('3', '으로/로')).toBe('으로'); // 삼 (ㅁ)
    expect(pickKoreanJosa('7', '으로/로')).toBe('로'); // 칠 (ㄹ)
    expect(pickKoreanJosa('8', '으로/로')).toBe('로'); // 팔 (ㄹ)
    expect(pickKoreanJosa('1', '이/가')).toBe('이');
    expect(pickKoreanJosa('2', '이/가')).toBe('가');
  });

  it('strips trailing whitespace and closing punctuation before evaluating batchim', () => {
    expect(pickKoreanJosa('서울!', '으로/로')).toBe('로');
    expect(pickKoreanJosa('부산) ', '으로/로')).toBe('으로');
    expect(pickKoreanJosa('"수박"', '이/가')).toBe('이');
  });

  it('falls back safely on empty strings, English words, or malformed pairs', () => {
    expect(pickKoreanJosa('', '이/가')).toBe('가');
    expect(pickKoreanJosa('Pro', '으로/로')).toBe('로');
    expect(pickKoreanJosa('수박', 'single')).toBe('single');
  });
});

describe('interpolate', () => {
  it('interpolates multiple variables and Korean josa together', () => {
    const template = '{planName} {planName|으로/로} {seats}명 팀을 시작하세요';
    expect(interpolate(template, { planName: '프로', seats: 5 })).toBe(
      '프로 로 5명 팀을 시작하세요'
    );
    expect(interpolate(template, { planName: '엔터프라이즈팀', seats: 0 })).toBe(
      '엔터프라이즈팀 으로 0명 팀을 시작하세요'
    );
  });

  it('handles falsy numeric 0 without treating it as missing', () => {
    expect(interpolate('남은 크레딧: {count}', { count: 0 })).toBe('남은 크레딧: 0');
  });

  it('leaves missing variables visible rather than rendering "undefined"', () => {
    expect(interpolate('안녕 {name}, {missing}님', { name: '민수' })).toBe(
      '안녕 민수, {missing}님'
    );
  });

  it('does not leak Object.prototype properties as placeholder values', () => {
    expect(interpolate('키: {toString}', {})).toBe('키: {toString}');
  });

  it('returns template unchanged when values map is omitted', () => {
    expect(interpolate('Hello {name}')).toBe('Hello {name}');
  });
});
