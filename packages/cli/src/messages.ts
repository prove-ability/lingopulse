import { flattenMessages, unflattenMessages, type MessageMap } from '@lingopulse/core';
import { visit } from 'jsonc-parser';

export type Format = 'flat' | 'nested';

// Only these messages may be printed. Parser, filesystem and fetch errors can contain secrets.
export class CliError extends Error {
  constructor(message: string, readonly code: 1 | 3 = 1) {
    super(message);
  }
}

export function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new CliError(message);
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function stringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function parseJson(input: string, source: string): unknown {
  const raw = input.replace(/^\uFEFF/, '');
  // JSON.parse alone silently discards earlier duplicate properties.
  const scopes: Set<string>[] = [];
  try {
    const parsed: unknown = JSON.parse(raw);
    visit(raw, {
      onObjectBegin: () => { scopes.push(new Set()); },
      onObjectProperty: (name) => {
        const keys = scopes.at(-1)!;
        ensure(!keys.has(name), source + ': duplicate JSON key');
        keys.add(name);
      },
      onObjectEnd: () => { scopes.pop(); },
    });
    return parsed;
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError(source + ': invalid JSON');
  }
}

const forbidden = new Set(['prototype', '__proto__', 'constructor']);

export function validKey(key: string) {
  return !/[\0\uD800-\uDFFF]/u.test(key) &&
    key.split('.').every((part) => part && !forbidden.has(part));
}

export function messages(value: unknown, format: Format, source: string): MessageMap {
  const invalid = source + ': expected a JSON object with safe keys and string values';
  ensure(isObject(value), invalid);
  function check(obj: Record<string, unknown>, depth: number) {
    ensure(depth < 100, source + ': excessive nesting');
    for (const [key, item] of Object.entries(obj)) {
      ensure(validKey(key) && (format === 'flat' || !key.includes('.')), invalid);
      if (isObject(item)) {
        ensure(format === 'nested' && Object.keys(item).length, invalid);
        check(item, depth + 1);
      } else {
        ensure(typeof item === 'string' && !/[\0\uD800-\uDFFF]/u.test(item), invalid);
      }
    }
  }
  check(value, 0);
  return flattenMessages(value);
}

export function serialize(flat: MessageMap, format: Format, source: string): string {
  const sorted = Object.fromEntries(Object.keys(flat).sort().map((key) => [key, flat[key]!]));
  if (format === 'flat') return JSON.stringify(sorted, null, 2) + '\n';
  // Reject a leaf/branch collision before unflattenMessages can discard either value.
  for (const key of Object.keys(sorted)) {
    const parts = key.split('.');
    ensure(parts.length <= 100, source + ': excessive nesting');
    while (parts.length > 1) {
      parts.pop();
      ensure(!Object.hasOwn(sorted, parts.join('.')), source + ': nested key collision at ' + key);
    }
  }
  return JSON.stringify(unflattenMessages(sorted), null, 2) + '\n';
}
