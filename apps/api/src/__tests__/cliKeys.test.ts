import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { run } from '../../../../packages/cli/src/cli.js';
import app from '../index.js';
import { signUserSession } from '../lib/session.js';
import type { Env } from '../types.js';

const pg = new PGlite();
vi.mock('../lib/db.js', () => ({ createDb: () => drizzle(pg) }));
const env = {
  AUTH_SESSION_SECRET: 'local-cli-key-session-test',
  BUNDLES: { put: vi.fn() },
} as unknown as Env;
const scopes = ['cli_read', 'cli_write'] as const;
const draft = { key: 'title', translations: { ko: '안녕하세요' } };
const checked = {
  namespace: 'common', locale: 'ko',
  changes: [{ key: 'title', expected: null, value: draft.translations.ko }],
};

// Route both CLI and dashboard requests through Hono. Drain key usage updates before asserting or resetting.
const request: typeof fetch = async (url, init) => {
  if (typeof url !== 'string') throw new Error('Expected an API URL');
  const tasks: Promise<unknown>[] = [];
  const response = await app.request(url, init, env, {
    waitUntil(task) { tasks.push(task); }, passThroughOnException() {}, props: {},
  });
  await Promise.all(tasks);
  return response;
};

function api(token: string, path: string, method = 'GET', body?: object) {
  return request('/api/v1' + path, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
}

async function bootstrap(orgSlug: string) {
  const res = await api(owner, '/admin/bootstrap', 'POST', { orgSlug, projectSlug: 'shop' });
  expect(res.status).toBe(201);
  return await res.json() as {
    project: { id: string };
    environments: { id: string }[];
    keys: { secretKey: string; publishableKey: string };
  };
}

let owner: string;
let fixture: Awaited<ReturnType<typeof bootstrap>>;
let base: string;

beforeAll(async () => {
  const schema = await readFile(new URL('../../../../packages/db/schema.sql', import.meta.url), 'utf8');
  await pg.exec(schema.replace('CREATE EXTENSION IF NOT EXISTS pgcrypto;', ''));
  const user = { userId: crypto.randomUUID(), name: 'Owner', email: 'owner@example.test' };
  owner = (await signUserSession(user, env.AUTH_SESSION_SECRET!)).token;
}, 30_000);

beforeEach(async () => {
  await pg.exec('TRUNCATE organizations CASCADE');
  fixture = await bootstrap('sample');
  base = '/projects/' + fixture.project.id;
});

afterAll(() => pg.close());

async function issue(keyType: typeof scopes[number]) {
  const res = await api(owner, base + '/keys', 'POST', { name: 'CI', keyType });
  expect(res.status).toBe(201);
  expect(res.headers.get('cache-control')).toBe('no-store');
  const { rawKey, key } = await res.json() as { rawKey: string; key: { id: string; keyPrefix: string } };
  expect(key).toMatchObject({ keyType, name: 'CI' });
  expect(rawKey).toMatch(new RegExp(`^sk_${keyType}_[A-Za-z0-9]{32}$`));
  expect(key.keyPrefix).toBe(rawKey.slice(0, `sk_${keyType}_`.length + 6));
  expect(key).not.toHaveProperty('keyHash');
  return { token: rawKey, id: key.id };
}

it.each(scopes)('limits %s to translation reads and its assigned import permission', async (keyType) => {
  const { token, id } = await issue(keyType);
  const overview = await api(token, base + '/overview');
  expect(overview.status).toBe(200);
  expect(overview.headers.get('cache-control')).toBe('no-store');
  expect(await overview.json()).toEqual({
    ok: true, project: { id: fixture.project.id, defaultLocale: 'ko', supportedLocales: ['ko', 'en'] },
    namespaces: [{ name: 'common' }],
  });

  const result = await api(token, base + '/import/checked', 'POST', checked);
  if (keyType === 'cli_read') {
    expect(result.status).toBe(403);
    expect((await pg.query('SELECT id FROM string_keys')).rows).toEqual([]);
    expect((await api(owner, base + '/strings', 'PUT', draft)).status).toBe(200);
  } else {
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ created: 1, updated: 0 });
  }
  const exported = await api(token, base + '/export?locale=ko&namespace=common&format=flat');
  expect(exported.status).toBe(200);
  expect(await exported.json()).toMatchObject({ ok: true, messages: { title: draft.translations.ko } });
  const strings = await api(token, base + '/strings?namespace=common');
  expect(strings.status).toBe(200);
  expect(await strings.json()).toEqual({
    ok: true, items: [{
      namespace: 'common', key: 'title', placeholders: [], translations: { ko: { value: draft.translations.ko } },
    }],
  });

  const list = await (await api(owner, base + '/keys')).json() as { keys: { id: string }[] };
  expect(list.keys.find((k) => k.id === id)).toMatchObject({
    keyType, environmentId: null, lastUsedAt: expect.any(String),
  });
  expect(JSON.stringify(list)).not.toContain(token);
  expect(JSON.stringify(list)).not.toContain('keyHash');
});

it.each(scopes)('rejects project management for %s before route handlers run', async (keyType) => {
  const { token, id } = await issue(keyType);
  const denied: [string, string, object?][] = [
    ['HEAD', '/overview'], ['HEAD', '/export'], ['HEAD', '/strings'],
    ['PATCH', '', { name: 'Changed' }],
    ['GET', '/keys'], ['POST', '/keys', { name: 'extra', keyType: 'secret' }], ['DELETE', '/keys/' + id],
    ['GET', '/members'], ['POST', '/members'], ['PATCH', '/members/' + id], ['DELETE', '/members/' + id],
    ['GET', '/slack/approvals'], ['PUT', '/slack/approvals', { enabled: true }],
    ['POST', '/slack/approvals/link', { code: 'a'.repeat(32) }], ['DELETE', '/slack/approvals/link'],
    ['GET', '/releases'], ['GET', '/releases/diff?env=staging'], ['GET', '/releases/audit?env=prod'],
    ['GET', '/releases/requests?env=dev'], ['POST', '/releases/requests', { env: 'prod' }],
    ['POST', '/releases/requests/' + id + '/reject', {}], ['POST', '/releases', { env: 'prod', requestId: id }],
    ['GET', '/releases/compare?env=prod&from=active&to=' + id],
    ['GET', '/releases/compare?env=staging&from=' + id + '&to=' + crypto.randomUUID()],
    ['GET', '/releases/diff?env=prod'], ['POST', '/releases', { env: 'prod' }],
    ['POST', '/releases', { env: 'staging' }], ['POST', '/releases/' + id + '/rollback'],
    ['PUT', '/strings', draft], ['DELETE', '/strings/' + id],
    ['POST', '/import', { locale: 'ko', messages: { title: 'legacy' } }],
    ['POST', '/ai/translate'], ['POST', '/edit-sessions'], ['POST', '/webhooks/slack/test'], ['POST', '/seed-sample'],
    ['GET', '/glossary'], ['POST', '/glossary'], ['DELETE', '/glossary/' + id],
    ['GET', '/qa/issues'], ['PATCH', '/qa/issues/' + id],
    ['GET', '/experiments'], ['POST', '/experiments'], ['PATCH', '/experiments/' + id + '/status'],
    ['POST', '/experiments/' + id + '/promote'],
  ];
  for (const [method, path, body] of denied) {
    const res = await api(token, base + path, method, body);
    expect(res.status, `${method} ${base}${path}`).toBe(403);
  }
  const alternate = await request('/api/v1' + base + '/keys', { headers: { 'x-lp-secret': token } });
  expect(alternate.status).toBe(403);
  expect((await api(token, '/admin/projects')).status).toBe(401);
  expect(env.BUNDLES.put).not.toHaveBeenCalled();
});

it.each(scopes)('rejects invalid, cross-project and revoked %s credentials', async (keyType) => {
  const { token, id } = await issue(keyType);
  const other = await bootstrap('other');
  expect((await api(token, '/projects/' + other.project.id + '/overview')).status).toBe(401);
  for (const invalid of [`sk_${keyType}_`, token.slice(0, -1), token + 'x', `sk_${keyType}_${'0'.repeat(32)}`]) {
    expect((await api(invalid, base + '/overview')).status).toBe(401);
  }
  expect((await api(token, base + '/overview')).status).toBe(200);
  expect((await api(owner, base + '/keys/' + id, 'DELETE')).status).toBe(200);
  expect((await api(token, base + '/overview')).status).toBe(401);
  expect((await api(token, base + '/import/checked', 'POST', checked)).status).toBe(401);
  expect(await (await api(owner, base + '/keys')).text()).not.toContain(id);
});

it('uses the stored grant even if the original prefix indicates write access', async () => {
  const { token, id } = await issue('cli_write');
  await pg.query("UPDATE api_keys SET key_type = 'cli_read' WHERE id = $1", [id]);
  expect((await api(token, base + '/overview')).status).toBe(200);
  expect((await api(token, base + '/import/checked', 'POST', checked)).status).toBe(403);
  expect((await pg.query('SELECT id FROM string_keys')).rows).toEqual([]);
});

it.each(scopes)('enforces role and environment restrictions for %s issuance', async (keyType) => {
  const key = { name: 'CI', keyType };
  for (const extra of [{ environmentId: fixture.environments[0]!.id }, { envTag: 'live' }]) {
    expect((await api(owner, base + '/keys', 'POST', { ...key, ...extra })).status).toBe(400);
  }
  const outsider = { userId: crypto.randomUUID(), name: 'Other', email: 'other@example.test' };
  const { token } = await signUserSession(outsider, env.AUTH_SESSION_SECRET!);
  expect((await api(token, base + '/keys', 'POST', key)).status).toBe(403);
  for (const role of ['editor', 'viewer']) {
    await pg.query('UPDATE org_members SET role = $1', [role]);
    expect((await api(owner, base + '/overview')).status).toBe(200);
    expect((await api(owner, base + '/keys', 'POST', key)).status).toBe(403);
  }
  expect((await pg.query('SELECT id FROM api_keys WHERE key_type = $1', [keyType])).rows).toEqual([]);
  await pg.exec("UPDATE org_members SET role = 'admin'");
  await issue(keyType);
});

it('preserves full project secrets, dashboard sessions and publishable SDK keys', async () => {
  const { secretKey, publishableKey } = fixture.keys;
  expect(secretKey).toMatch(/^sk_live_/);
  expect(publishableKey).toMatch(/^pk_live_/);
  for (const token of [secretKey, owner]) {
    const res = await api(token, base + '/overview');
    expect(await res.json()).toMatchObject({
      project: { slug: 'shop' }, environments: expect.any(Array), releases: [],
    });
    expect((await api(token, base + '/keys')).status).toBe(200);
  }
  expect((await api(secretKey, base + '/strings', 'PUT', draft)).status).toBe(200);
  expect((await api(publishableKey, base + '/overview')).status).toBe(401);
  const telemetry = await api(publishableKey, '/sdk/telemetry', 'POST', {
    project: 'shop', env: 'prod', publishableKey,
    events: [{ type: 'key_seen', namespace: 'common', key: 'title', ts: Date.now() }],
  });
  expect(telemetry.status).toBe(202);
});

it('requires a fresh production review for a full secret after a CLI write', async () => {
  const { secretKey } = fixture.keys;
  const write = await issue('cli_write');
  const path = base + '/releases';
  const review = await api(secretKey, path + '/diff?env=prod');
  expect(review.status).toBe(200);
  const { reviewToken } = await review.json() as { reviewToken: string };
  expect((await api(secretKey, path, 'POST', { env: 'prod' })).status).toBe(409);
  expect((await api(write.token, path, 'POST', { env: 'prod', reviewToken })).status).toBe(403);
  expect((await api(write.token, base + '/import/checked', 'POST', checked)).status).toBe(200);
  expect((await api(secretKey, path, 'POST', { env: 'prod', reviewToken })).status).toBe(409);
  expect(env.BUNDLES.put).not.toHaveBeenCalled();
});

it('shows normalized i18next badges to the editor without changing legacy CLI metadata', async () => {
  const read = await issue('cli_read');
  const write = await issue('cli_write');
  const save = await api(owner, base + '/strings', 'PUT', {
    key: 'title', translations: { ko: '{{price}} {{user.name}}' },
  });
  expect(save.status).toBe(200);
  const list = async (token: string) => (await api(token, base + '/strings')).json();
  expect(await list(owner)).toMatchObject({ items: [{ placeholders: ['{{price}}', '{{user.name}}'] }] });
  for (const token of [read.token, write.token, fixture.keys.secretKey]) {
    expect(await list(token)).toMatchObject({ items: [{ placeholders: ['price'] }] });
  }
});

it('runs CLI init, pull and preview with read access but only applies a push with write access', async () => {
  const read = await issue('cli_read');
  const write = await issue('cli_write');
  expect((await api(owner, base + '/strings', 'PUT', draft)).status).toBe(200);
  const directory = await mkdtemp(join(tmpdir(), 'lingopulse-cli-keys-'));
  try {
    const cli = (token: string, ...args: string[]) => run(args, directory, { LINGOPULSE_SECRET_KEY: token }, request);
    expect(await cli(read.token, 'init', '--project-id', fixture.project.id)).toMatchObject({ code: 0 });
    expect(await readFile(join(directory, 'lingopulse.config.json'), 'utf8')).not.toContain(read.token);
    expect(await cli(read.token, 'pull', '--locale', 'ko')).toMatchObject({ code: 0, counts: { add: 1 } });
    const file = join(directory, 'locales', 'ko', 'common.json');
    const original = JSON.parse(await readFile(file, 'utf8'));
    expect(original).toEqual({ title: draft.translations.ko });
    const edited = { ...original, subtitle: '반갑습니다' };
    await writeFile(file, JSON.stringify(edited));
    expect(await cli(read.token, 'push', '--locale', 'ko', '--dry-run')).toMatchObject({ code: 0, counts: { add: 1 } });
    const denied = await cli(read.token, 'push', '--locale', 'ko');
    expect(denied).toMatchObject({ code: 1, errors: [expect.stringContaining('403')] });
    expect(JSON.stringify(denied)).not.toContain(read.token);
    expect((await pg.query('SELECT key FROM string_keys')).rows).toEqual([{ key: 'title' }]);
    expect(await cli(write.token, 'push', '--locale', 'ko')).toMatchObject({ code: 0, counts: { add: 1 } });
    expect(await (await api(read.token, base + '/export')).json()).toMatchObject({ messages: edited });
    expect(await cli(read.token, 'pull', '--check')).toMatchObject({ code: 0 });
    expect(env.BUNDLES.put).not.toHaveBeenCalled();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
