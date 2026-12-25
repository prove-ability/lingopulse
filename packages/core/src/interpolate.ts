/**
 * Placeholder syntax:
 * - Standard interpolation: `{name}`
 * - Korean particle (조사) selection: `{name|이/가}`, `{planName|으로/로}`, etc.
 * - Zero-dep CLDR pluralization via `Intl.PluralRules`:
 *   `{count|one:# item/other:# items}` or `{count|=0:No seats/one:1 seat/other:# seats}`
 *   (`#` is replaced with the numeric value)
 *
 * NOTE for maintainers/agents:
 * Keep `TOKEN_PATTERN` in sync with `extractPlaceholders` because the release gate
 * in `apps/api/src/routes/releases.ts` relies on it to block deploys with missing vars.
 */
const TOKEN_PATTERN = /\{([a-zA-Z0-9_]+)(?:\|([^}]+))?\}/g;

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const JONGSEONG_COUNT = 28;
/** Index of ㄹ (rieul) in Hangul jongseong table (0 = no batchim, 8 = ㄹ). */
const RIEUL_JONGSEONG = 8;

const DIGIT_HAS_BATCHIM: Record<string, boolean> = {
  '0': true, // 영 / 공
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
  '1': true, // 일 (ㄹ 받침)
  '7': true, // 칠 (ㄹ 받침)
  '8': true, // 팔 (ㄹ 받침)
};

/**
 * Canonical Korean josa pairs normalized to `[withBatchim, withoutBatchim]`.
 * Allows translators to write either order (e.g. `이/가` or `가/이`, `으로/로` or `로/으로`)
 * without accidentally inverting the grammatical rule.
 */
const NORMALIZED_JOSA_PAIRS: Record<string, readonly [withBatchim: string, withoutBatchim: string]> = {
  '이/가': ['이', '가'],
  '가/이': ['이', '가'],
  '을/를': ['을', '를'],
  '를/을': ['을', '를'],
  '은/는': ['은', '는'],
  '는/은': ['은', '는'],
  '과/와': ['과', '와'],
  '와/과': ['과', '와'],
  '으로/로': ['으로', '로'],
  '로/으로': ['으로', '로'],
  '이나/나': ['이나', '나'],
  '나/이나': ['이나', '나'],
  '이랑/랑': ['이랑', '랑'],
  '랑/이랑': ['이랑', '랑'],
};

interface BatchimInfo {
  hasBatchim: boolean;
  isRieul: boolean;
}

/**
 * Strips trailing whitespace and closing punctuation so strings like `"서울!"` or `"프로)"`
 * still evaluate the final spoken syllable accurately.
 */
function getLastMeaningfulChar(input: string): string | null {
  const trimmed = input.trim().replace(/[)\]}"'.,!?]+$/, '');
  if (!trimmed) return null;
  return trimmed.charAt(trimmed.length - 1);
}

function getBatchimInfo(value: string): BatchimInfo {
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

  // Non-Hangul/non-digit characters default to no batchim to avoid awkward over-insertion.
  return { hasBatchim: false, isRieul: false };
}

/**
 * Selects the natural Korean particle (조사) for a substituted value.
 * Handles the Korean ㄹ-받침 exception for `으로/로` (e.g. "서울로", "1로", "부산으로").
 */
export function pickKoreanJosa(value: string, pair: string): string {
  const trimmedPair = pair.trim();
  const normalized = NORMALIZED_JOSA_PAIRS[trimmedPair];

  let withBatchim: string;
  let withoutBatchim: string;

  if (normalized) {
    [withBatchim, withoutBatchim] = normalized;
  } else {
    const parts = trimmedPair.split('/');
    if (parts.length !== 2) return pair;
    withBatchim = parts[0] ?? '';
    withoutBatchim = parts[1] ?? '';
  }

  const { hasBatchim, isRieul } = getBatchimInfo(value);

  // Special Korean rule: ㄹ 받침 takes "로" instead of "으로" (e.g. 서울로, 하늘로, 1로).
  if (withBatchim === '으로' && withoutBatchim === '로') {
    return hasBatchim && !isRieul ? withBatchim : withoutBatchim;
  }

  return hasBatchim ? withBatchim : withoutBatchim;
}

/**
 * Extracts unique placeholder variable names for QA validation.
 * Example: `"{planName} {planName|으로/로} {count}명"` -> `["planName", "count"]`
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
 * Selects the grammatically accurate plural form for any global language using
 * runtime-native `Intl.PluralRules` (zero external dependencies).
 *
 * Supported clauses separated by `/`:
 * - Exact match: `=0:No items`, `=1:Only one`
 * - CLDR categories: `zero:`, `one:`, `two:`, `few:`, `many:`, `other:`
 * - `#` inside a clause is replaced with the substituted numeric value.
 */
export function pickPluralForm(
  value: number,
  spec: string,
  locale = 'en'
): string {
  const clauses = spec.split('/');
  const map = new Map<string, string>();
  for (const clause of clauses) {
    const colonIdx = clause.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = clause.slice(0, colonIdx).trim().toLowerCase();
    const text = clause.slice(colonIdx + 1);
    map.set(key, text);
  }

  let selected = map.get(`=${value}`);

  if (selected === undefined) {
    let category = value === 1 ? 'one' : 'other';
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.PluralRules === 'function') {
        category = new Intl.PluralRules(locale).select(value);
      }
    } catch {
      // Fallback to basic one/other if an invalid locale tag is passed
    }
    selected =
      map.get(category) ?? map.get('other') ?? clauses[clauses.length - 1] ?? String(value);
  }

  return selected.replace(/#/g, String(value));
}

/**
 * Interpolates `{var}` placeholders, Korean josa `{var|으로/로}`, and CLDR plural rules
 * `{count|one:# item/other:# items}` using `Intl.PluralRules(locale)`.
 * Preserves unresolved tokens as-is (e.g. `{missing}`) so broken templates fail visibly
 * instead of silently rendering `"undefined"`.
 */
export function interpolate(
  template: string,
  values?: Record<string, string | number>,
  locale = 'en'
): string {
  if (!values) return template;

  TOKEN_PATTERN.lastIndex = 0;
  return template.replace(TOKEN_PATTERN, (raw, name: string, modifier?: string) => {
    if (!Object.prototype.hasOwnProperty.call(values, name)) {
      return raw;
    }
    const value = values[name];
    if (value === undefined || value === null) return raw;

    const str = String(value);
    if (!modifier) return str;

    // Plural syntax (`one:... / other:...` or `=0:...`) contains ':'
    if (modifier.includes(':')) {
      const numeric = typeof value === 'number' ? value : Number(value);
      if (!Number.isNaN(numeric)) {
        return pickPluralForm(numeric, modifier, locale);
      }
    }

    return pickKoreanJosa(str, modifier);
  });
}
