import type { MessageMap } from './types.js';

/**
 * Converts nested JSON translation objects (e.g. i18next format) into flat dot-keys.
 */
export function flattenMessages(
  input: Record<string, unknown>,
  prefix = ''
): MessageMap {
  const result: MessageMap = {};

  for (const [key, value] of Object.entries(input)) {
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
 */
export function unflattenMessages(flat: MessageMap): Record<string, unknown> {
  const root: Record<string, unknown> = {};

  for (const [fullKey, value] of Object.entries(flat)) {
    const segments = fullKey.split('.');
    let cursor: Record<string, unknown> = root;

    for (let i = 0; i < segments.length - 1; i += 1) {
      const segment = segments[i];
      if (!segment) continue;
      const existing = cursor[segment];
      if (!existing || typeof existing !== 'object' || Array.isArray(existing)) {
        cursor[segment] = {};
      }
      cursor = cursor[segment] as Record<string, unknown>;
    }

    const leaf = segments[segments.length - 1];
    if (leaf) {
      cursor[leaf] = value;
    }
  }

  return root;
}
