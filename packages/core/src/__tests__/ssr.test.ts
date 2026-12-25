import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LingoPulseClient } from '../client.js';

describe('LingoPulseClient SSR-safe hydration', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    const stubWindow = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    vi.stubGlobal('window', stubWindow);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defers localStorage hydration until hydrateCache() when ssrSafe is true', () => {
    store.set(
      'lp_cache_v1:demo:prod',
      JSON.stringify({
        releaseVersion: 4,
        hashes: { 'ko:common': 'h4' },
        messages: { ko: { common: { 'hero.title': 'OTA 캐시 제목 v4' } } },
        activeExperiments: [],
      })
    );

    const client = new LingoPulseClient({
      project: 'demo',
      publishableKey: 'pk_live_ssr',
      locale: 'ko',
      ssrSafe: true,
      seenSampleRate: 0,
      fallback: {
        ko: { common: { 'hero.title': 'SSR 기본 제목' } },
      },
    });

    // Before client mount effect, render matches server fallback identically (no hydration mismatch)
    expect(client.t('hero.title')).toBe('SSR 기본 제목');

    const listener = vi.fn();
    client.subscribe(listener);

    // Mount effect hydrates cached snapshot and notifies React subscribers once
    expect(client.hydrateCache()).toBe(true);
    expect(client.t('hero.title')).toBe('OTA 캐시 제목 v4');
    expect(listener).toHaveBeenCalledTimes(1);

    // Subsequent hydrateCache() calls are idempotent no-ops
    expect(client.hydrateCache()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    client.destroy();
  });
});
