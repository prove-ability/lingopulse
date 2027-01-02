import { mergeCachedBundles, parseSnapshot, type Snapshot } from './snapshot.js';
import type { Manifest } from './types.js';

function read(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

// Share ordering only while requests overlap. An older response cannot undo
// another provider's completed rollback, even if it has a higher version.
const writers = new Map<string, { issued: number; active: number; committed: number; raw: string | null }>();

export function beginRefresh(key: string) {
  const group = writers.get(key) ?? { issued: 0, active: 0, committed: 0, raw: read(key) };
  const order = ++group.issued;
  group.active++;
  writers.set(key, group);
  return {
    commit(next: Snapshot, manifest: Manifest, legacyKey: string): boolean {
      if (typeof window === 'undefined') return true;
      const raw = read(key);
      const current = raw ? parseSnapshot(raw) : undefined;
      // Also check for a conflicting change from another tab during download.
      if ((order < group.committed || raw !== group.raw) &&
          current?.releaseVersion !== next.releaseVersion) return false;
      if (current) mergeCachedBundles(next, current, manifest);
      group.committed = Math.max(group.committed, order);
      try {
        const storage = window.localStorage;
        const serialized = JSON.stringify(next);
        storage.setItem(key, serialized);
        group.raw = serialized;
        // Retire only this app and environment, once the replacement is durable.
        storage.removeItem(legacyKey);
      } catch {
        // Privacy settings or quota can prevent writes. Still allow memory use.
      }
      return true;
    },
    finish() {
      if (--group.active === 0) writers.delete(key);
    },
  };
}
