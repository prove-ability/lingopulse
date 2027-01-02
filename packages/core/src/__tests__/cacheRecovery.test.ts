import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { LingoPulseClient } from '../client.js';
import type { ApplyMode, Manifest } from '../types.js';

const legacyKey = 'lp_cache_v1:shop:staging';
// v0.2.0 after v2 -> v1. Even the remaining v1 hash looks current.
const legacy = JSON.stringify({
  releaseVersion: 1, hashes: { 'en:common': 'h1' }, activeExperiments: [],
  messages: { en: { common: { title: 'First', coupon: 'v2 only', local: 'Old app' } } },
});
const data = new Map<string, string>();
const storage = {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => data.set(key, value),
  removeItem: (key: string) => data.delete(key),
};
const manifest: Manifest = {
  schemaVersion: 1, project: 'shop', env: 'staging', releaseVersion: 1,
  defaultLocale: 'en', publishedAt: '2027-01-01T00:00:00Z', activeExperiments: [],
  locales: { en: { common: { url: 'https://cdn.example.com/h1.json', hash: 'h1', bytes: 86 } } },
};
const payload = { version: 1, locale: 'en', namespace: 'common', messages: { title: 'First' } };
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  data.clear();
  data.set(legacyKey, legacy);
  data.set('lp_cache_v1:anon_id', 'keep');
  data.set('lp_cache_v1:shop:prod', 'other environment');
  data.set('lp_cache_v1:books:staging', 'other app');
  vi.stubGlobal('window', { localStorage: storage, addEventListener() {}, removeEventListener() {} });
  fetchMock.mockReset().mockImplementation(async url =>
    Response.json(String(url).endsWith('manifest.json') ? manifest : payload));
});

afterEach(() => vi.unstubAllGlobals());

function boot(mode: ApplyMode, local = 'Current app', ssrSafe = false) {
  const client = new LingoPulseClient({
    project: 'shop', env: 'staging', locale: 'en', publishableKey: 'public',
    fallback: { en: { common: { local, title: 'Bundled' } } },
    applyMode: mode, ssrSafe, seenSampleRate: 0, fetchImpl: fetchMock,
  });
  onTestFinished(() => client.destroy());
  return client;
}

it.each(['immediate', 'next-load'] as const)('recovers a merged 0.2.0 cache in %s mode', async mode => {
  const client = boot(mode);
  expect(client.t('coupon')).toBe('coupon');
  expect(client.t('local')).toBe('Current app');
  expect(client.getReleaseVersion()).toBe(0);
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  await client.load();
  expect(data.get(legacyKey)).toBe(legacy);
  expect(client.t('title')).toBe('Bundled');

  await client.load();
  expect(fetchMock).toHaveBeenCalledTimes(3); // manifest twice, v1 bundle once
  expect(data.has(legacyKey)).toBe(false);
  expect(data.get('lp_cache_v1:anon_id')).toBe('keep');
  expect(data.get('lp_cache_v1:shop:prod')).toBe('other environment');
  expect(data.get('lp_cache_v1:books:staging')).toBe('other app');
  expect(client.t('title')).toBe(mode === 'immediate' ? 'First' : 'Bundled');

  const recovered = boot(mode, 'New app', true);
  expect(recovered.t('title')).toBe('Bundled');
  expect(recovered.hydrateCache()).toBe(true);
  expect(recovered.getReleaseVersion()).toBe(1);
  expect(recovered.t('title')).toBe('First');
  expect(recovered.t('coupon')).toBe('coupon');
  expect(recovered.t('local')).toBe('New app');
  recovered.setLocalOverride('common', 'title', 'Editor preview');
  await recovered.load();
  expect(fetchMock).toHaveBeenCalledTimes(4); // clean v2 cache reuses h1
  expect(boot(mode).t('title')).toBe('First');
});

it('keeps legacy data on a denied write and retries persistence on the next load', async () => {
  vi.spyOn(storage, 'setItem').mockImplementationOnce(() => { throw new Error('quota'); });
  const client = boot('immediate');
  await client.load();
  expect(client.t('title')).toBe('First');
  expect(data.get(legacyKey)).toBe(legacy);
  await client.load();
  expect(data.has(legacyKey)).toBe(false);
  expect(boot('immediate').t('title')).toBe('First');
});

it('discards an in-flight response on destroy, even after start()', async () => {
  const client = boot('immediate');
  const pending = client.load();
  client.destroy();
  client.start();
  await pending;
  expect(client.getReleaseVersion()).toBe(0);
  expect(data.get(legacyKey)).toBe(legacy);
  await client.load();
  expect(client.getReleaseVersion()).toBe(1);
});

it('defers experiment metadata and the manifest default locale alongside next-load copy', async () => {
  const experiment = { id: 'test', namespace: 'common', stringKey: 'title', trafficPercent: 100,
    variants: [{ key: 'a', weight: 100, messages: { en: 'Variant' } }] };
  fetchMock.mockResolvedValueOnce(Response.json({ ...manifest, activeExperiments: [experiment] }));
  const client = boot('next-load');
  await client.load();
  expect(client.t('title')).toBe('Bundled');
  const restored = boot('next-load');
  expect(restored.t('title')).toBe('Variant');
  restored.setLocale('fr');
  // The regular copy falls back to en. Its experiment only targets English.
  expect(restored.t('title')).toBe('First');
});

it('does not restore a superseded v2 response from a second instance after rollback', async () => {
  const slow = boot('immediate');
  const fast = boot('immediate');
  let resume!: () => void;
  const wait = new Promise<void>(resolve => { resume = resolve; });
  fetchMock.mockImplementationOnce(async () => {
    await wait;
    return Response.json({ ...manifest, releaseVersion: 2 });
  });
  const pending = slow.load();
  await fast.load();
  fetchMock.mockResolvedValueOnce(Response.json({ ...payload, version: 2 }));
  resume();
  await pending;
  expect(boot('immediate').getReleaseVersion()).toBe(1);
});

it('preserves other locales cached by independent clients of one immutable release', async () => {
  const first = boot('next-load');
  const second = boot('next-load');
  const locales = { ...manifest.locales, ko: { common: { url: 'ko.json', hash: 'ko1', bytes: 60 } } };
  fetchMock.mockImplementation(async url => {
    if (url === 'ko.json') return Response.json({ ...payload, locale: 'ko', messages: { title: '첫째' } });
    return Response.json(String(url).endsWith('manifest.json') ? { ...manifest, locales } : payload);
  });
  await first.load('ko');
  await second.load('en');
  const restored = boot('next-load');
  expect(restored.t('title')).toBe('First');
  restored.setLocale('ko');
  expect(restored.t('title')).toBe('첫째');
});

it('accepts an empty release and removes every OTA key', async () => {
  const client = boot('immediate');
  await client.load();
  expect(client.t('title')).toBe('First');
  fetchMock.mockResolvedValueOnce(Response.json({ ...manifest, releaseVersion: 2, locales: {} }));
  await client.load();
  expect(client.getReleaseVersion()).toBe(2);
  expect(client.t('title')).toBe('Bundled');
  expect(boot('immediate').t('title')).toBe('Bundled');
});

it.each([
  { project: 'other' }, { env: 'prod' }, { locales: null }, { activeExperiments: [{}] },
])('ignores an invalid manifest %o without replacing a good snapshot', async invalid => {
  const client = boot('immediate');
  await client.load();
  fetchMock.mockResolvedValueOnce(Response.json({ ...manifest, releaseVersion: 2, locales: {}, ...invalid }));
  await client.load();
  expect(client.getReleaseVersion()).toBe(1);
  expect(boot('immediate').t('title')).toBe('First');
});

it('rejects broken or mixed-version snapshots before hydration and repairs them online', async () => {
  await boot('immediate').load();
  const key = [...data.keys()].find(k => k.startsWith('lp_cache_v2:'))!;
  const snapshot = JSON.parse(data.get(key)!);
  snapshot.bundles[0].version = 2;
  for (const broken of ['{bad', JSON.stringify(snapshot)]) {
    data.set(key, broken);
    const client = boot('immediate');
    expect(client.getReleaseVersion()).toBe(0);
    expect(client.t('title')).toBe('Bundled');
    await client.load();
    expect(boot('immediate').t('title')).toBe('First');
  }
});
