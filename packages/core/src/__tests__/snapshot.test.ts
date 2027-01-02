import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { LingoPulseClient } from '../client.js';
import type { ApplyMode, BundlePayload, FallbackTree, Manifest } from '../types.js';

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    },
    addEventListener() {},
    removeEventListener() {},
  });
});

afterEach(() => vi.unstubAllGlobals());

const v1 = { en: { common: { title: 'First' }, shop: { title: 'Shop 1' } } };
const v2 = { en: { common: { title: 'Second', sale: 'Sale', extra: 'Limited' }, shop: { title: 'Shop 2' } } };

function app(applyMode: ApplyMode, ssrSafe = false) {
  let manifest: Manifest;
  const bundles = new Map<string, BundlePayload>();
  const cdn = {
    reply(payload: BundlePayload): Response | Promise<Response> {
      return Response.json(payload);
    },
    publish(version: number, tree: FallbackTree) {
      const locales: Manifest['locales'] = {};
      for (const [locale, namespaces] of Object.entries(tree)) {
        for (const [namespace, messages] of Object.entries(namespaces)) {
          const hash = `v${version}-${locale}-${namespace}`;
          const url = `https://cdn.example.test/${hash}.json`;
          const bundle = { locale, namespace, version, messages };
          bundles.set(url, bundle);
          (locales[locale] ??= {})[namespace] = { url, hash, bytes: JSON.stringify(bundle).length };
        }
      }
      manifest = {
        schemaVersion: 1, project: 'demo', env: 'prod', releaseVersion: version,
        publishedAt: '2026-12-24T00:00:00Z', defaultLocale: 'ko', locales, activeExperiments: [],
      };
    },
  };

  function boot() {
    return new LingoPulseClient({
      project: 'demo', publishableKey: 'pk_test', locale: 'en', defaultLocale: 'ko',
      applyMode, ssrSafe, seenSampleRate: 0, namespaces: ['common', 'shop'],
      fallback: { en: { common: { sale: 'Regular price' }, shop: { title: 'Bundled shop' } } },
      fetchImpl: async input => {
        if (String(input).endsWith('/manifest.json')) return Response.json(manifest);
        const bundle = bundles.get(String(input));
        return bundle ? cdn.reply(bundle) : new Response(null, { status: 404 });
      },
    });
  }

  let client = boot();
  onTestFinished(() => client.destroy());
  function restart() {
    client.destroy();
    client = boot();
  }
  async function load() {
    const previous = client.getReleaseVersion();
    await client.load();
    if (applyMode === 'next-load') {
      expect(client.getReleaseVersion()).toBe(previous);
      restart();
    }
  }
  return { cdn, get client() { return client; }, load, restart };
}

function signal() {
  let send!: () => void;
  const received = new Promise<void>(resolve => { send = resolve; });
  return { received, send };
}

describe.each(['immediate', 'next-load'] as const)('%s OTA snapshots', mode => {
  it('restores bundled text and missing-key behavior after a rollback, including on restart', async () => {
    const page = app(mode);
    page.cdn.publish(1, v1);
    await page.load();
    page.cdn.publish(2, v2);
    await page.load();
    expect(page.client.t('sale')).toBe('Sale');
    expect(page.client.t('extra')).toBe('Limited');
    page.cdn.publish(1, v1);
    await page.load();
    const check = () => {
      expect(page.client.getReleaseVersion()).toBe(1);
      expect(page.client.t('title')).toBe('First');
      expect(page.client.t('sale')).toBe('Regular price');
      expect(page.client.t('extra')).toBe('extra');
      expect(page.client.getRawTemplate('sale')).toBe('Regular price');
    };
    check();
    page.restart();
    check();
  });

  it('drops a removed namespace and a removed locale without losing application defaults', async () => {
    const page = app(mode);
    page.cdn.publish(2, v2);
    await page.load();
    expect(page.client.t('title', undefined, 'shop')).toBe('Shop 2');
    page.cdn.publish(3, { en: { common: { title: 'Third' } } });
    await page.load();
    expect(page.client.t('title', undefined, 'shop')).toBe('Bundled shop');
    expect(page.client.t('title')).toBe('Third');
    page.cdn.publish(4, { ko: { common: { title: '기본 언어' } } });
    await page.load();
    expect(page.client.t('title')).toBe('기본 언어');
    page.restart();
    expect(page.client.t('title')).toBe('기본 언어');
    expect(page.client.t('title', undefined, 'shop')).toBe('Bundled shop');
  });

  it.each([
    ['HTTP 503', () => new Response(null, { status: 503 })],
    ['invalid message', (b: BundlePayload) => Response.json({ ...b, messages: { title: 42 } })],
    ['wrong version', (b: BundlePayload) => Response.json({ ...b, version: 1 })],
    ['wrong locale', (b: BundlePayload) => Response.json({ ...b, locale: 'fr' })],
    ['wrong namespace', (b: BundlePayload) => Response.json({ ...b, namespace: 'common' })],
  ] as const)('retains the complete previous release on a partial failure (%s)', async (_, fail) => {
    const page = app(mode);
    page.cdn.publish(1, v1);
    await page.load();
    const update = vi.fn();
    page.client.subscribe(update);
    page.cdn.publish(2, v2);
    page.cdn.reply = b => b.namespace === 'shop' ? fail(b) : Response.json(b);
    await page.client.load();
    expect(update).not.toHaveBeenCalled();
    const check = () => {
      expect(page.client.getReleaseVersion()).toBe(1);
      expect(page.client.t('title')).toBe('First');
      expect(page.client.t('title', undefined, 'shop')).toBe('Shop 1');
    };
    check();
    page.restart();
    check();
    page.cdn.reply = b => Response.json(b);
    await page.load();
    expect(page.client.getReleaseVersion()).toBe(2);
    expect(page.client.t('title')).toBe('Second');
    expect(page.client.t('title', undefined, 'shop')).toBe('Shop 2');
  });

  it.each([[1, 2], [2, 1]])('ignores delayed v%i when a newer request fetched v%i', async (slow, latest) => {
    const page = app(mode);
    const started = signal();
    const finish = signal();
    page.cdn.reply = async b => {
      if (b.version === slow && b.namespace === 'shop') {
        started.send();
        await finish.received;
      }
      return Response.json(b);
    };
    page.cdn.publish(slow, slow === 1 ? v1 : v2);
    const pending = page.client.load();
    await started.received;
    page.cdn.publish(latest, latest === 1 ? v1 : v2);
    await page.client.load();
    finish.send();
    await pending;
    if (mode === 'immediate') expect(page.client.getReleaseVersion()).toBe(latest);
    page.restart();
    expect(page.client.getReleaseVersion()).toBe(latest);
    expect(page.client.t('title', undefined, 'shop')).toBe(`Shop ${latest}`);
  });
});

it.each([false, true])('uses memory when reading window.localStorage throws (ssrSafe=%s)', async ssrSafe => {
  Object.defineProperty(window, 'localStorage', {
    get() { throw new DOMException('Storage blocked', 'SecurityError'); },
  });
  const page = app('immediate', ssrSafe);
  expect(page.client.t('sale')).toBe('Regular price');
  expect(page.client.hydrateCache()).toBe(false);
  page.cdn.publish(2, v2);
  await page.load();
  expect(page.client.t('sale')).toBe('Sale');
  expect(page.client.getReleaseVersion()).toBe(2);
});
