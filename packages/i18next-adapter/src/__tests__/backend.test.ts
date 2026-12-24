import { describe, expect, it, vi } from 'vitest';
import type { BundlePayload, Manifest } from '@lingopulse/core';
import { createLingoPulseBackend } from '../index.js';

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function readAsync(
  backend: ReturnType<typeof createLingoPulseBackend>,
  language: string,
  namespace: string
): Promise<{ error: Error | null; data?: Record<string, unknown> | false }> {
  return new Promise((resolve) => {
    backend.read(language, namespace, (error, data) => {
      resolve({ error, data });
    });
  });
}

describe('createLingoPulseBackend (i18next-adapter)', () => {
  const manifest: Manifest = {
    schemaVersion: 1,
    project: 'my-saas',
    env: 'prod',
    releaseVersion: 3,
    publishedAt: '2026-12-24T00:00:00Z',
    defaultLocale: 'ko',
    locales: {
      ko: {
        common: {
          url: 'https://cdn.lingopulse.app/v1/my-saas/prod/bundles/v3/ko.common.aaa.json',
          hash: 'aaa',
          bytes: 100,
        },
        auth: {
          url: 'https://cdn.lingopulse.app/v1/my-saas/prod/bundles/v3/ko.auth.bbb.json',
          hash: 'bbb',
          bytes: 80,
        },
      },
    },
    activeExperiments: [],
  };

  it('fetches manifest + bundle, unflattens dot-keys by default, and caches manifest within TTL', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/manifest.json')) return makeJsonResponse(manifest);
      if (url.includes('ko.common')) {
        const payload: BundlePayload = {
          locale: 'ko',
          namespace: 'common',
          version: 3,
          messages: { 'nav.pricing': '요금제', 'checkout.cta': '시작하기' },
        };
        return makeJsonResponse(payload);
      }
      const authPayload: BundlePayload = {
        locale: 'ko',
        namespace: 'auth',
        version: 3,
        messages: { 'login.title': '로그인' },
      };
      return makeJsonResponse(authPayload);
    });

    const backend = createLingoPulseBackend({
      project: 'my-saas',
      publishableKey: 'pk_live_test',
      manifestTtlMs: 60_000,
      fetchImpl: fetchMock,
    });

    const common = await readAsync(backend, 'ko', 'common');
    expect(common.error).toBeNull();
    expect(common.data).toEqual({
      nav: { pricing: '요금제' },
      checkout: { cta: '시작하기' },
    });

    const auth = await readAsync(backend, 'ko', 'auth');
    expect(auth.error).toBeNull();
    expect(auth.data).toEqual({ login: { title: '로그인' } });

    // Manifest should have been fetched only once across both namespace reads
    const manifestCalls = fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/manifest.json'));
    expect(manifestCalls).toHaveLength(1);
  });

  it('returns flat dot-keys when unflatten is set to false', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/manifest.json')) return makeJsonResponse(manifest);
      return makeJsonResponse({
        locale: 'ko',
        namespace: 'common',
        version: 3,
        messages: { 'nav.pricing': '요금제' },
      } satisfies BundlePayload);
    });

    const backend = createLingoPulseBackend({
      project: 'my-saas',
      publishableKey: 'pk_live_test',
      unflatten: false,
      fetchImpl: fetchMock,
    });

    const res = await readAsync(backend, 'ko', 'common');
    expect(res.error).toBeNull();
    expect(res.data).toEqual({ 'nav.pricing': '요금제' });
  });

  it('returns false without error when requested locale/namespace is absent in manifest', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => makeJsonResponse(manifest));
    const backend = createLingoPulseBackend({
      project: 'my-saas',
      publishableKey: 'pk_live_test',
      fetchImpl: fetchMock,
    });

    const res = await readAsync(backend, 'ja', 'common');
    expect(res.error).toBeNull();
    expect(res.data).toBe(false);
  });

  it('propagates bundle fetch HTTP errors to callback cleanly', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      if (String(input).endsWith('/manifest.json')) return makeJsonResponse(manifest);
      return makeJsonResponse({ error: 'internal' }, 500);
    });

    const backend = createLingoPulseBackend({
      project: 'my-saas',
      publishableKey: 'pk_live_test',
      fetchImpl: fetchMock,
    });

    const res = await readAsync(backend, 'ko', 'common');
    expect(res.error).toBeInstanceOf(Error);
    expect(res.error?.message).toContain('500');
  });
});
