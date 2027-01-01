import { describe, expect, it, vi } from 'vitest';
import { LingoPulseApiClient, LingoPulseApiError } from '../api.js';

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('LingoPulseApiClient', () => {
  it('requests an authenticated, environment-specific comparison without sending editor input', async () => {
    const result = { ok: true, env: 'staging', activeVersion: 2, changes: [] };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonRes(result));
    const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
    expect(await client.getReleaseDiff('org/project', 'staging')).toEqual(result);
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/projects/org%2Fproject/releases/diff?env=staging',
      expect.objectContaining({
        method: 'GET', body: undefined, headers: expect.objectContaining({ Authorization: 'Bearer fixture' }),
      }));
  });

  it('never turns a missing snapshot or a response for a different environment into zero changes', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes({ ok: false, error: 'No snapshot' }, 409))
      .mockResolvedValueOnce(jsonRes({ ok: true, env: 'dev', activeVersion: null, changes: [] }))
      .mockResolvedValueOnce(jsonRes({ ok: true, env: 'prod', activeVersion: 3 }));
    const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
    await expect(client.getReleaseDiff('p', 'prod')).rejects.toMatchObject({ status: 409 });
    await expect(client.getReleaseDiff('p', 'prod')).rejects.toThrow('Invalid release comparison');
    await expect(client.getReleaseDiff('p', 'prod')).rejects.toThrow('Invalid release comparison');
  });

  it.each(['cli_read', 'cli_write', 'publishable', 'secret'] as const)(
    'creates, lists and revokes a %s key for just the selected project',
    async (keyType) => {
      const key = {
        id: 'key/1', name: 'Sync', keyType,
        keyPrefix: { cli_read: 'sk_cli_read_', cli_write: 'sk_cli_write_', publishable: 'pk_live_', secret: 'sk_live_' }[keyType],
        createdAt: '2026-12-24T00:00:00Z',
      };
      const rawKey = key.keyPrefix + 'fixture';
      const fetchMock = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(jsonRes({ ok: true, key, rawKey }, 201))
        .mockResolvedValueOnce(jsonRes({ ok: true, keys: [{ ...key, environmentId: null, lastUsedAt: null }] }))
        .mockResolvedValueOnce(jsonRes({ ok: true, revokedId: key.id }));
      const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
      const issued = await client.createKey('org/project', { name: key.name, keyType });
      expect(issued.rawKey).toBe(rawKey);
      expect(await client.listKeys('org/project')).toEqual([{ ...key, environmentId: null, lastUsedAt: null }]);
      await client.revokeKey('org/project', issued.key.id);
      const path = '/api/v1/projects/org%2Fproject/keys';
      expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
        [path, 'POST', JSON.stringify({ name: key.name, keyType })],
        [path, 'GET', undefined],
        [path + '/key%2F1', 'DELETE', undefined],
      ]);
    }
  );

  it('attaches Bearer token header and parses project list cleanly', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonRes({
        ok: true,
        projects: [
          {
            id: 'proj_1',
            orgId: 'org_1',
            name: 'My SaaS',
            slug: 'my-saas',
            deliveryKey: 'lp-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
            defaultLocale: 'ko',
            supportedLocales: ['ko', 'en'],
            createdAt: '2026-12-24T00:00:00Z',
          },
        ],
      })
    );

    const client = new LingoPulseApiClient({
      baseUrl: 'http://127.0.0.1:8787',
      token: 'lp_admin_secret',
      fetchImpl: fetchMock,
    });

    const projects = await client.listProjects();
    expect(projects).toHaveLength(1);
    expect(projects[0]?.slug).toBe('my-saas');
    expect(projects[0]?.deliveryKey).toBe('lp-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:8787/api/v1/admin/projects');
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      'Bearer lp_admin_secret'
    );
  });

  it('surfaces structured 422 placeholder validation details via LingoPulseApiError', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonRes(
        {
          ok: false,
          error: 'Placeholder validation failed',
          details: [{ key: 'common:checkout.cta', locale: 'en', missing: ['planName'] }],
        },
        422
      )
    );

    const client = new LingoPulseApiClient({
      token: 'sk_live_abc',
      fetchImpl: fetchMock,
    });

    try {
      await client.publishRelease('proj_1', 'prod', 'v1');
      expect.unreachable('Expected publishRelease to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(LingoPulseApiError);
      const apiErr = err as LingoPulseApiError;
      expect(apiErr.status).toBe(422);
      expect(apiErr.message).toBe('Placeholder validation failed');
      expect(apiErr.details).toEqual([
        { key: 'common:checkout.cta', locale: 'en', missing: ['planName'] },
      ]);
    }
  });

  it('handles non-JSON error responses gracefully without crashing', async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response('Bad Gateway', { status: 502 })
    );

    const client = new LingoPulseApiClient({
      token: 'sk_live_abc',
      fetchImpl: fetchMock,
    });

    await expect(client.getStrings('proj_1')).rejects.toMatchObject({
      name: 'LingoPulseApiError',
      status: 502,
      message: 'HTTP 502 error',
    });
  });

  it('invokes default globalThis.fetch with globalThis receiver (prevents browser Illegal invocation)', async () => {
    const strictFetch = function (
      this: unknown,
      _input: RequestInfo | URL,
      _init?: RequestInit
    ): Promise<Response> {
      if (this !== globalThis) {
        throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      }
      return Promise.resolve(jsonRes({ ok: true, projects: [] }));
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = strictFetch as typeof fetch;
    try {
      const client = new LingoPulseApiClient({ token: 'lp_admin_test' });
      const projects = await client.listProjects();
      expect(projects).toEqual([]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
