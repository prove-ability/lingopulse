import type { MessageMap } from './types.js';

/**
 * Disallowed path segments to prevent prototype pollution when unflattening
 * untrusted or user-imported dot-keys into nested objects.
 */
const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Converts nested JSON translation objects (e.g. i18next format) into flat dot-keys.
 * - `null` / `undefined` leaf entries are skipped.
 * - Primitive non-strings (numbers, booleans) are stringified safely.
 */
export function flattenMessages(
  input: Record<string, unknown>,
  prefix = ''
): MessageMap {
  const result: MessageMap = {};

  for (const [key, value] of Object.entries(input)) {
    if (!key || FORBIDDEN_SEGMENTS.has(key)) continue;

    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      result[fullKey] = value;
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(
        result,
        flattenMessages(value as Record<string, unknown>, fullKey)
      );
    } else if (value !== undefined && value !== null) {
      result[fullKey] = String(value);
    }
  }

  return result;
}

/**
 * Restores flat dot-keys back into nested JSON objects for i18next compatibility.
 *
 * NOTE for maintainers/agents:
 * - Keys containing `__proto__`, `constructor`, or `prototype` segments are ignored
 *   to guarantee zero prototype pollution.
 * - If both `a` and `a.b` exist in flat input, the nested object takes precedence
 *   over the primitive leaf without throwing.
 */
export function unflattenMessages(flat: MessageMap): Record<string, unknown> {
  const root: Record<string, unknown> = {};

  for (const [fullKey, value] of Object.entries(flat)) {
    const segments = fullKey.split('.').filter(Boolean);
    if (segments.length === 0) continue;
    if (segments.some((seg) => FORBIDDEN_SEGMENTS.has(seg))) continue;

    let cursor: Record<string, unknown> = root;

    for (let i = 0; i < segments.length - 1; i += 1) {
      const segment = segments[i]!;
      const existing = cursor[segment];
      if (!existing || typeof existing !== 'object' || Array.isArray(existing)) {
        cursor[segment] = {};
      }
      cursor = cursor[segment] as Record<string, unknown>;
    }

    const leaf = segments[segments.length - 1]!;
    cursor[leaf] = value;
  }

  return root;
}
