import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LingoPulseClient } from '../client.js';
import type { BundlePayload, Manifest, TelemetryEvent } from '../types.js';

interface MemoryStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  clear: () => void;
}

function createMemoryStorage(): MemoryStorage {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

function installBrowserStub(storage: MemoryStorage) {
  const listeners = new Map<string, Set<EventListener>>();
  const stubWindow = {
    localStorage: storage,
    addEventListener: (event: string, fn: EventListener) => {
      const set = listeners.get(event) ?? new Set<EventListener>();
      set.add(fn);
      listeners.set(event, set);
    },
    removeEventListener: (event: string, fn: EventListener) => {
      listeners.get(event)?.delete(fn);
    },
  };
  vi.stubGlobal('window', stubWindow);
}

function makeManifest(version: number, hash: string, overrides: Partial<Manifest> = {}): Manifest {
  return {
    schemaVersion: 1,
    project: 'my-saas',
    env: 'prod',
    releaseVersion: version,
    publishedAt: '2026-12-24T00:00:00Z',
    defaultLocale: 'ko',
    locales: {
      ko: {
        common: {
          url: `https://cdn.lingopulse.app/v1/my-saas/prod/bundles/v${version}/ko.common.${hash}.json`,
          hash,
          bytes: 120,
        },
      },
    },
    activeExperiments: [],
    ...overrides,
  };
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('LingoPulseClient', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = createMemoryStorage();
    installBrowserStub(storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders fallback copy synchronously before CDN load and returns key if missing', () => {
    const client = new LingoPulseClient({
      project: 'my-saas',
      publishableKey: 'pk_live_test',
      locale: 'ko',
      seenSampleRate: 0,
      fallback: {
        ko: {
          common: {
            'checkout.cta': '{planName} {planName|으로/로} 시작하기',
          },
        },
      },
    });

    expect(client.t('checkout.cta', { planName: '프로' })).toBe('프로 로 시작하기');
    expect(client.t('unknown.key')).toBe('unknown.key');
    client.destroy();
  });

  it('preserves current render in next-load mode (SSR-safe) and applies cached v2 on next boot', async () => {
    const manifestV2 = makeManifest(2, 'hash_v2');
    const bundleV2: BundlePayload = {
      locale: 'ko',
      namespace: 'common',
      version: 2,
      messages: { 'nav.pricing': '신규 요금제 v2' },
    };

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/manifest.json')) return makeJsonResponse(manifestV2);
      return makeJsonResponse(bundleV2);
    });

    const onUpdate = vi.fn();
    const client1 = new LingoPulseClient({
      project: 'my-saas',
      publishableKey: 'pk_live_test',
      locale: 'ko',
      applyMode: 'next-load',
      seenSampleRate: 0,
      fallback: { ko: { common: { 'nav.pricing': '기존 요금제 v1' } } },
      fetchImpl: fetchMock,
    });
    client1.subscribe(onUpdate);

    await client1.load();

    // In next-load mode, active session stays stable to avoid hydration mismatch / flicker
    expect(client1.t('nav.pricing')).toBe('기존 요금제 v1');
    expect(onUpdate).not.toHaveBeenCalled();
    client1.destroy();

    // Next page load hydrates directly from localStorage with v2 immediately
    const client2 = new LingoPulseClient({
      project: 'my-saas',
      publishableKey: 'pk_live_test',
      locale: 'ko',
      applyMode: 'next-load',
      seenSampleRate: 0,
      fallback: { ko: { common: { 'nav.pricing': '기존 요금제 v1' } } },
      fetchImpl: fetchMock,
    });
    expect(client2.t('nav.pricing')).toBe('신규 요금제 v2');
    expect(client2.getReleaseVersion()).toBe(2);
    client2.destroy();
  });

  it('updates live copy and notifies subscribers immediately when applyMode is immediate', async () => {
    const manifestV2 = makeManifest(2, 'hash_v2');
    const bundleV2: BundlePayload = {
      locale: 'ko',
      namespace: 'common',
      version: 2,
      messages: { 'nav.pricing': '즉시 반영 요금제' },
    };

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/manifest.json')) return makeJsonResponse(manifestV2);
      return makeJsonResponse(bundleV2);
    });

    const onUpdate = vi.fn();
    const client = new LingoPulseClient({
      project: 'my-saas',
      publishableKey: 'pk_live_test',
      locale: 'ko',
      applyMode: 'immediate',
      seenSampleRate: 0,
      fallback: { ko: { common: { 'nav.pricing': '초기 요금제' } } },
      fetchImpl: fetchMock,
    });
    client.subscribe(onUpdate);

    await client.load();

    expect(client.t('nav.pricing')).toBe('즉시 반영 요금제');
    expect(onUpdate).toHaveBeenCalledTimes(1);

    // Second load with unchanged hash must NOT re-download the immutable bundle
    await client.load();
    const bundleCalls = fetchMock.mock.calls.filter(([u]) => !String(u).endsWith('/manifest.json'));
    expect(bundleCalls).toHaveLength(1);
    client.destroy();
  });

  it('never crashes host app on CDN 500, network errors, or corrupt localStorage cache', async () => {
    storage.setItem('lp_cache_v1:my-saas:prod', '{not-valid-json');

    const failingFetch = vi.fn<typeof fetch>(async () => {
      throw new Error('Network offline');
    });

    const client = new LingoPulseClient({
      project: 'my-saas',
      publishableKey: 'pk_live_test',
      locale: 'ko',
      seenSampleRate: 0,
      fallback: { ko: { common: { greeting: '안전 폴백' } } },
      fetchImpl: failingFetch,
    });

    await expect(client.load()).resolves.toBeUndefined();
    expect(client.t('greeting')).toBe('안전 폴백');
    client.destroy();
  });

  it('deduplicates active A/B experiment exposures per session and tracks conversions', async () => {
    const sentBatches: TelemetryEvent[][] = [];
    const manifestWithExp = makeManifest(5, 'hash_v5', {
      activeExperiments: [
        {
          id: 'exp_cta',
          namespace: 'common',
          stringKey: 'checkout.cta',
          trafficPercent: 100,
          variants: [
            { key: 'variant_b', weight: 100, messages: { ko: '지금 무료 체험' } },
          ],
        },
      ],
    });
    const bundleV5: BundlePayload = {
      locale: 'ko',
      namespace: 'common',
      version: 5,
      messages: { 'checkout.cta': '기본 시작하기' },
    };

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/sdk/telemetry')) {
        const parsed = JSON.parse(String(init?.body)) as { events: TelemetryEvent[] };
        sentBatches.push(parsed.events);
        return makeJsonResponse({ ok: true }, 202);
      }
      if (url.endsWith('/manifest.json')) return makeJsonResponse(manifestWithExp);
      return makeJsonResponse(bundleV5);
    });

    const client = new LingoPulseClient({
      project: 'my-saas',
      publishableKey: 'pk_live_test',
      locale: 'ko',
      applyMode: 'immediate',
      seenSampleRate: 0,
      anonId: 'anon_fixed',
      fetchImpl: fetchMock,
    });

    await client.load();

    // Call resolve 5 times -> must only record 1 exposure for this session
    for (let i = 0; i < 5; i += 1) {
      const resolved = client.resolve('checkout.cta');
      expect(resolved.text).toBe('지금 무료 체험');
      expect(resolved.experimentId).toBe('exp_cta');
      expect(resolved.variantKey).toBe('variant_b');
    }

    client.trackConversion('exp_cta', 'click');
    // Unenrolled experiment ID must be safely ignored
    client.trackConversion('exp_nonexistent', 'click');
    client.reportOverflow('common', 'checkout.cta', 240, 180, '/pricing');

    await client.flush();

    expect(sentBatches).toHaveLength(1);
    const events = sentBatches[0]!;
    expect(events.filter((e) => e.type === 'experiment_exposure')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'experiment_conversion')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'overflow')).toHaveLength(1);

    client.destroy();
  });

  it('applies immediate local overrides and exposes raw templates for in-context editing', () => {
    const onUpdate = vi.fn();
    const client = new LingoPulseClient({
      project: 'my-saas',
      publishableKey: 'pk_live_test',
      locale: 'ko',
      seenSampleRate: 0,
      fallback: { ko: { common: { 'checkout.cta': '{planName} 시작' } } },
    });
    client.subscribe(onUpdate);

    expect(client.getRawTemplate('checkout.cta', 'common')).toBe('{planName} 시작');
    client.setLocalOverride('common', 'checkout.cta', '{planName} {planName|으로/로} 바로 시작');
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(client.t('checkout.cta', { planName: '프로' })).toBe('프로 로 바로 시작');
    client.destroy();
  });
});
