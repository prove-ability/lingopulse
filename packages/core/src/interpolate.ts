const TOKEN_PATTERN = /\{([a-zA-Z0-9_]+)(?:\|([^}]+))?\}/g;

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const JONGSEONG_COUNT = 28;
const RIEUL_JONGSEONG = 8;

const DIGIT_HAS_BATCHIM: Record<string, boolean> = {
  '0': true, // 영/공
  '1': true, // 일
  '2': false, // 이
  '3': true, // 삼
  '4': false, // 사
  '5': false, // 오
  '6': true, // 육
  '7': true, // 칠
  '8': true, // 팔
  '9': false, // 구
};

const DIGIT_IS_RIEUL: Record<string, boolean> = {
  '1': true, // 일
  '7': true, // 칠
  '8': true, // 팔
};

function getLastMeaningfulChar(input: string): string | null {
  const trimmed = input.trim().replace(/[)\]}"'.,!?]+$/, '');
  if (!trimmed) return null;
  return trimmed.charAt(trimmed.length - 1);
}

function getBatchimInfo(value: string): { hasBatchim: boolean; isRieul: boolean } {
  const last = getLastMeaningfulChar(value);
  if (!last) return { hasBatchim: false, isRieul: false };

  const code = last.charCodeAt(0);
  if (code >= HANGUL_START && code <= HANGUL_END) {
    const jong = (code - HANGUL_START) % JONGSEONG_COUNT;
    return {
      hasBatchim: jong !== 0,
      isRieul: jong === RIEUL_JONGSEONG,
    };
  }

  if (last in DIGIT_HAS_BATCHIM) {
    return {
      hasBatchim: Boolean(DIGIT_HAS_BATCHIM[last]),
      isRieul: Boolean(DIGIT_IS_RIEUL[last]),
    };
  }

  return { hasBatchim: false, isRieul: false };
}

/**
 * Selects the natural Korean particle (조사) for a substituted value.
 * Supports pairs like "이/가", "을/를", "은/는", "와/과", "으로/로".
 */
export function pickKoreanJosa(value: string, pair: string): string {
  const parts = pair.split('/');
  if (parts.length !== 2) return pair;

  const first = parts[0] ?? '';
  const second = parts[1] ?? '';
  const { hasBatchim, isRieul } = getBatchimInfo(value);

  // Special Korean rule: ㄹ 받침 takes "로" instead of "으로"
  if (first === '으로' && second === '로') {
    return hasBatchim && !isRieul ? first : second;
  }

  // "와/과" is commonly written reversed relative to batchim order
  if (first === '와' && second === '과') {
    return hasBatchim ? second : first;
  }

  return hasBatchim ? first : second;
}

/**
 * Extracts unique placeholder variable names for QA validation.
 * Example: "{planName} {planName|으로/로} {count}명" -> ["planName", "count"]
 */
export function extractPlaceholders(template: string): string[] {
  const found = new Set<string>();
  TOKEN_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_PATTERN.exec(template)) !== null) {
    const name = match[1];
    if (name) found.add(name);
  }
  return Array.from(found);
}

/**
 * Interpolates `{var}` placeholders and optional Korean josa `{var|으로/로}`.
 */
export function interpolate(
  template: string,
  values?: Record<string, string | number>
): string {
  if (!values) return template;

  TOKEN_PATTERN.lastIndex = 0;
  return template.replace(TOKEN_PATTERN, (raw, name: string, josaPair?: string) => {
    const value = values[name];
    if (value === undefined || value === null) return raw;

    const str = String(value);
    if (josaPair) {
      return pickKoreanJosa(str, josaPair);
    }
    return str;
  });
}
