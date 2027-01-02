import { describe, expect, it, vi } from 'vitest';
import { deliveryUnconfirmed, LingoPulseApiClient, LingoPulseApiError } from '../api.js';

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const reviewFields = { pendingRequest: null, defaultLocale: 'en', activeDefaultLocale: null,
  experimentCount: 0, experimentsChanged: false };

describe('release approvals', () => {
  const pending = {
    id: 'req/one', requestedBy: { type: 'user', id: 'member', name: 'Lee' },
    notes: 'Copy', stale: false, createdAt: '2027-01-01T00:01:00Z',
  };
  const revision = 'c'.repeat(64);
  const review = {
    ok: true, env: 'dev', activeVersion: 1, changes: [], ...reviewFields,
    reviewToken: revision, pendingRequest: pending,
  };

  it('uses separate request, reject and approved publish paths with no alternate write on conflict', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes({ ok: true, env: 'dev', request: null }))
      .mockResolvedValueOnce(jsonRes({ ok: true, request: pending }, 201))
      .mockResolvedValueOnce(jsonRes(review))
      .mockResolvedValueOnce(jsonRes({ ok: false, details: { code: 'REVIEW_REQUIRED' } }, 409))
      .mockResolvedValueOnce(jsonRes({ ok: true }));
    const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
    expect(await client.getPendingRequest('p/q', 'dev')).toBeNull();
    expect(await client.requestRelease('p/q', 'dev', revision, '  Copy ')).toEqual(pending);
    const { pendingRequest, reviewToken } = await client.getReleaseDiff('p/q', 'dev');
    const requestId = pendingRequest!.id;
    await expect(client.publishRelease('p/q', { env: 'dev', reviewToken, requestId })).rejects.toMatchObject({ status: 409 });
    await client.rejectRelease('p/q', requestId, '  Update first ');
    const path = '/api/v1/projects/p%2Fq/releases';
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      [path + '/requests?env=dev', 'GET', undefined],
      [path + '/requests', 'POST', JSON.stringify({ env: 'dev', reviewToken, notes: 'Copy' })],
      [path + '/diff?env=dev', 'GET', undefined],
      [path, 'POST', JSON.stringify({ env: 'dev', reviewToken, requestId })],
      [path + '/requests/req%2Fone/reject', 'POST', JSON.stringify({ notes: 'Update first' })],
    ]);
  });

  it('distinguishes no pending request from a missing field, wrong scope or unverifiable decision', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
    for (const invalid of [{ env: 'prod' }, { request: undefined }, { request: { ...pending, stale: 'no' } },
      { request: { ...pending, requestedBy: { type: 'secret', name: null, id: 'k' } } }]) {
      fetchMock.mockResolvedValueOnce(jsonRes({ ok: true, env: 'dev', request: pending, ...invalid }));
      await expect(client.getPendingRequest('p', 'dev')).rejects.toThrow('Invalid pending');
    }
    for (const invalid of [{ pendingRequest: undefined }, { pendingRequest: { ...pending, id: '' } },
      { reviewToken: '' }, { experimentCount: -1 }, { experimentsChanged: 1 }, { defaultLocale: '' },
      { experimentCount: 1 }, { experimentCount: 1, experiments: [] },
      { experimentCount: 1, experiments: [{ id: 'exp', namespace: 'shop', stringKey: 'cta', trafficPercent: 60,
        variants: [{ key: 'a', weight: 50, messages: { en: false } }] }] }]) {
      fetchMock.mockResolvedValueOnce(jsonRes({ ...review, ...invalid }));
      await expect(client.getReleaseDiff('p', 'dev')).rejects.toThrow('Invalid release comparison');
    }
  });

  it('distinguishes approval decisions from deliveries and validates request links', async () => {
    const event = {
      id: 'event', requestId: pending.id, action: 'request', fromVersion: null, toVersion: null,
      notes: 'Copy', status: 'succeeded', actor: pending.requestedBy, createdAt: pending.createdAt,
    };
    const page = { ok: true, env: 'dev', nextCursor: null, events: [
      { ...event, id: 'publish', action: 'publish', toVersion: 1, status: 'failed' },
      { ...event, id: 'decision', action: 'approve', toVersion: 1 }, event,
      { ...event, id: 'reject', requestId: 'other', action: 'reject' },
      { ...event, id: 'older', requestId: 'earlier', status: 'superseded' },
    ] };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonRes(page));
    const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
    expect(await client.getReleaseAudit('p', 'dev')).toEqual(page);
    for (const invalid of [{ requestId: null }, { actor: { type: 'admin', id: null, name: null } },
      { action: 'approve' }, { action: 'reject', toVersion: 2 }, { status: 'failed' }]) {
      fetchMock.mockResolvedValueOnce(jsonRes({ ...page, events: [{ ...event, ...invalid }] }));
      await expect(client.getReleaseAudit('p', 'dev')).rejects.toThrow('Invalid release audit');
    }
  });
});

describe('release audit trail', () => {
  const event = {
    id: 'first', action: 'rollback', fromVersion: 2, toVersion: 1, status: 'succeeded',
    actor: { type: 'user', id: 'member', name: 'Tester' }, notes: 'Undo a typo', createdAt: '2027-01-01T00:01:00Z',
  };
  const page = { ok: true, env: 'prod', events: [event], nextCursor: 'next/one' };
  it('scopes the first and following pages and never writes on a read', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes(page))
      .mockResolvedValueOnce(jsonRes({ ...page, events: [], nextCursor: null }));
    const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
    const first = await client.getReleaseAudit('p/q', 'prod');
    expect(first.events).toEqual([event]);
    await client.getReleaseAudit('p/q', 'prod', first.nextCursor!);
    expect(fetchMock.mock.calls.map(([path, options]) => [path, options?.method])).toEqual([
      ['/api/v1/projects/p%2Fq/releases/audit?env=prod', 'GET'],
      ['/api/v1/projects/p%2Fq/releases/audit?env=prod&cursor=next%2Fone', 'GET'],
    ]);
  });
  it('rejects mismatched scope, malformed records and looping pages', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
    for (const invalid of [
      { env: 'dev' }, { events: [{ ...event, status: 'ok' }] }, { events: [{ ...event, fromVersion: null }] },
      { events: [{ ...event, actor: null }] }, { events: [{ ...event, createdAt: 'invalid' }] }, { nextCursor: 'again' },
    ]) {
      fetchMock.mockResolvedValueOnce(jsonRes({ ...page, ...invalid }));
      await expect(client.getReleaseAudit('p', 'prod', 'again')).rejects.toThrow('Invalid release audit');
    }
  });
  it('distinguishes an unconfirmed delivery from an outdated review', () => {
    expect(deliveryUnconfirmed(new LingoPulseApiError('check delivery', 409, { code: 'DELIVERY_UNCONFIRMED' }))).toBe(true);
    expect(deliveryUnconfirmed(new LingoPulseApiError('check review', 409, { code: 'REVIEW_REQUIRED' }))).toBe(false);
    expect(deliveryUnconfirmed(new LingoPulseApiError('conflict', 409))).toBe(false);
  });
  it('keeps the rollback reason separate from the original publish note', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => jsonRes({ ok: true }));
    const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
    const reviewToken = 'a'.repeat(64);
    await client.publishRelease('p', { env: 'prod', reviewToken, notes: 'Initial release' });
    await client.rollbackRelease('p', 'r', reviewToken, '  Undo a typo  ');
    await client.rollbackRelease('p', 'r', reviewToken, '  ');
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { env: 'prod', reviewToken, notes: 'Initial release' }, { reviewToken, notes: 'Undo a typo' }, { reviewToken },
    ]);
  });
});

describe('release history API', () => {
  const pair = {
    ok: true, env: 'prod', experimentsChanged: false, changes: [],
    from: { id: 'a', versionNumber: 5, experimentCount: 0, defaultLocale: 'en' },
    to: { id: 'b', versionNumber: 1, experimentCount: 1, defaultLocale: 'en' },
  };
  const reviewToken = 'f'.repeat(64);

  it('fetches a distinct active review and sends only the reviewed token without retrying', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes(pair))
      .mockResolvedValueOnce(jsonRes({ ...pair, reviewToken }))
      .mockResolvedValueOnce(jsonRes({ ok: false, details: { code: 'REVIEW_REQUIRED' } }, 409));
    const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
    await client.compareReleases('p/q', 'prod', 'a', 'b');
    const preview = await client.compareReleases('p/q', 'prod', 'active', 'b');
    await expect(client.rollbackRelease('p/q', preview.to.id, preview.reviewToken))
      .rejects.toMatchObject({ status: 409, details: { code: 'REVIEW_REQUIRED' } });
    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method, init?.body])).toEqual([
      ['/api/v1/projects/p%2Fq/releases/compare?env=prod&from=a&to=b', 'GET', undefined],
      ['/api/v1/projects/p%2Fq/releases/compare?env=prod&from=active&to=b', 'GET', undefined],
      ['/api/v1/projects/p%2Fq/releases/b/rollback', 'POST', JSON.stringify({ reviewToken })],
    ]);
  });

  it('refuses mismatched versions, environments and malformed rollback previews', async () => {
    const bad = [
      { reviewToken: undefined }, { reviewToken: 'short' }, { env: 'dev' },
      { from: pair.to }, { to: { ...pair.to, id: 'x' } }, { to: null },
      { changes: [{ kind: 'removed' }] }, { experimentsChanged: null },
    ];
    const fetchMock = vi.fn<typeof fetch>();
    const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
    for (const change of bad) {
      fetchMock.mockResolvedValueOnce(jsonRes({ ...pair, reviewToken, ...change }));
      await expect(client.compareReleases('p', 'prod', 'active', 'b')).rejects.toThrow('Invalid version');
    }
    fetchMock.mockResolvedValueOnce(jsonRes(pair));
    await expect(client.compareReleases('p', 'prod', 'x', 'b')).rejects.toThrow('Invalid version');
  });
});

describe('LingoPulseApiClient', () => {
  it('sends the reviewed production revision once and surfaces a conflict without retrying', async () => {
    const reviewToken = 'a'.repeat(64);
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes({ ...reviewFields, ok: true, env: 'prod', reviewToken, activeVersion: null, changes: [] }))
      .mockResolvedValueOnce(jsonRes({ ok: false, details: { code: 'REVIEW_REQUIRED' } }, 409));
    const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
    const review = await client.getReleaseDiff('project', 'prod');
    await expect(client.publishRelease('project', { env: 'prod', reviewToken: review.reviewToken }))
      .rejects.toMatchObject({ status: 409, details: { code: 'REVIEW_REQUIRED' } });
    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method, init?.body])).toEqual([
      ['/api/v1/projects/project/releases/diff?env=prod', 'GET', undefined],
      ['/api/v1/projects/project/releases', 'POST', JSON.stringify({ env: 'prod', reviewToken })],
    ]);
  });

  it('rejects a production review with no valid revision or malformed changes', async () => {
    const review = { ...reviewFields, ok: true, env: 'prod', activeVersion: 1, changes: [] };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes(review))
      .mockResolvedValueOnce(jsonRes({ ...review, reviewToken: 'invalid' }))
      .mockResolvedValueOnce(jsonRes({ ...review, reviewToken: 'a'.repeat(64), changes: [{ kind: 'removed' }] }));
    const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
    for (let i = 0; i < 3; i++) {
      await expect(client.getReleaseDiff('project', 'prod')).rejects.toThrow('Invalid release comparison');
    }
  });

  it.each(['dev', 'staging'] as const)('keeps direct %s publishing unchanged', async env => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonRes({ ok: true }, 201));
    const client = new LingoPulseApiClient({ token: 'fixture', fetchImpl: fetchMock });
    await client.publishRelease('project', { env });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/v1/projects/project/releases',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ env }) }));
  });

  it('requests an authenticated, environment-specific comparison without sending editor input', async () => {
    const result = { ...reviewFields, reviewToken: 'a'.repeat(64), ok: true, env: 'staging', activeVersion: 2, changes: [] };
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
      await client.publishRelease('proj_1', { env: 'prod', notes: 'v1', reviewToken: 'a'.repeat(64) });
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
