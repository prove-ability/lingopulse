import { describe, expect, it } from 'vitest';
import { flattenMessages, unflattenMessages } from '../flatten.js';

describe('flattenMessages', () => {
  it('flattens deeply nested i18next objects into dot-keys', () => {
    const nested = {
      auth: {
        login: {
          title: '로그인',
          button: { submit: '계속하기' },
        },
      },
      nav: { pricing: '요금제' },
    };

    expect(flattenMessages(nested)).toEqual({
      'auth.login.title': '로그인',
      'auth.login.button.submit': '계속하기',
      'nav.pricing': '요금제',
    });
  });

  it('skips null/undefined leaves and stringifies primitive values', () => {
    const input: Record<string, unknown> = {
      count: 42,
      enabled: true,
      emptyNull: null,
      emptyUndef: undefined,
    };

    expect(flattenMessages(input)).toEqual({
      count: '42',
      enabled: 'true',
    });
  });

  it('returns an empty object for empty input', () => {
    expect(flattenMessages({})).toEqual({});
  });
});

describe('unflattenMessages', () => {
  it('round-trips nested JSON cleanly through flatten -> unflatten', () => {
    const original = {
      checkout: {
        cta: '{planName} 시작하기',
        errors: {
          cardDeclined: '카드가 거절되었습니다',
        },
      },
      common: {
        ok: '확인',
      },
    };

    expect(unflattenMessages(flattenMessages(original))).toEqual(original);
  });

  it('handles conflicting leaf vs nested path without throwing', () => {
    const result = unflattenMessages({
      section: 'leaf',
      'section.title': '제목',
    });
    expect(result).toEqual({
      section: {
        title: '제목',
      },
    });
  });

  it('blocks prototype pollution attempts via __proto__, constructor, and prototype keys', () => {
    const result = unflattenMessages({
      '__proto__.polluted': 'yes',
      'constructor.prototype.polluted': 'yes',
      'safe.key': 'ok',
    });

    expect(result).toEqual({ safe: { key: 'ok' } });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
