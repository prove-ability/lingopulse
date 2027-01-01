import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { LingoPulseClient, type Manifest } from '@lingopulse/core';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import app from '../index.js';
import { signUserSession } from '../lib/session.js';
import type { Env } from '../types.js';

const pg = new PGlite();
vi.mock('../lib/db.js', () => ({ createDb: () => drizzle(pg) }));
const migration = new URL('../../../../packages/db/migrations/001-project-delivery-key.sql', import.meta.url);

// Use the real Hono routes, auth, PostgreSQL schema and SDK. Only storage is local.
const objects = new Map<string, string>();
type WriteOptions = { onlyIf?: Headers | { etagMatches: string } };
async function writeObject(key: string, body: string, options?: WriteOptions) {
  const condition = options?.onlyIf;
  if (condition instanceof Headers) {
    if (condition.get('If-None-Match') === '*' && objects.has(key)) return null;
  } else if (condition && condition.etagMatches !== objects.get(key)) return null;
  objects.set(key, body);
  return { etag: body };
}
const put = vi.fn<(key: string, body: string, options?: WriteOptions) => Promise<unknown>>(writeObject);
const env = {
  ADMIN_BOOTSTRAP_TOKEN: 'local-release-test',
  AUTH_SESSION_SECRET: 'local-release-session-test',
  CDN_BASE_URL: 'https://edge.example.test',
  BUNDLES: {
    put,
    async head(key: string) { return objects.has(key) ? { etag: objects.get(key) } : null; },
    async get(key: string) {
      const body = objects.get(key);
      return body ? { body, etag: body, httpEtag: '"test"', async json() { return JSON.parse(body); }, writeHttpMetadata() {} } : null;
    },
  },
} as unknown as Env;

beforeAll(async () => {
  const schema = await readFile(new URL('../../../../packages/db/schema.sql', import.meta.url), 'utf8');
  await pg.exec(schema.replace('CREATE EXTENSION IF NOT EXISTS pgcrypto;', ''));
}, 30_000);

beforeEach(async () => {
  objects.clear();
  await pg.exec('TRUNCATE organizations CASCADE');
});

afterAll(() => pg.close());

// Reconstruct the old schema only in a disposable transaction of the in-memory database.
async function withLegacySchema(test: (sql: string) => Promise<void>) {
  const sql = await readFile(migration, 'utf8');
  await pg.exec('BEGIN');
  try {
    await pg.exec(`
      ALTER TABLE projects DROP COLUMN delivery_key;
      INSERT INTO organizations(name, slug) VALUES ('A', 'alpha'), ('B', 'beta');
      INSERT INTO projects(org_id, name, slug) SELECT id, 'Shop', 'shop' FROM organizations WHERE slug = 'alpha';
    `);
    await test(sql);
  } finally {
    await pg.exec('ROLLBACK');
  }
}

it.each(['shop', 'bad/path'])('aborts migration before backfill for an ambiguous or unsafe path (%s)', async (slug) => {
  await withLegacySchema(async (sql) => {
    await pg.query("INSERT INTO projects(org_id, name, slug) SELECT id, 'Shop', $1 FROM organizations WHERE slug = 'beta'", [slug]);
    await pg.exec('SAVEPOINT pre_migration');
    await expect(pg.exec(sql)).rejects.toThrow(/duplicate or unsafe/i);
    await pg.exec('ROLLBACK TO SAVEPOINT pre_migration');
    const columns = await pg.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'delivery_key'
    `);
    expect(columns.rows).toEqual([]);
  });
});

it('backfills legacy routes only once and enforces unique, safe, non-null delivery keys', async () => {
  await withLegacySchema(async (sql) => {
    await pg.exec(sql);
    const fresh = await bootstrap('beta');
    await pg.exec(sql);
    const result = await pg.query('SELECT delivery_key FROM projects');
    expect(result.rows).toEqual(expect.arrayContaining([
      { delivery_key: 'shop' }, { delivery_key: fresh.deliveryKey },
    ]));
    for (const [value, code] of [['shop', '23505'], ['bad/path', '23514'], [null, '23502']]) {
      await pg.exec('SAVEPOINT before_insert');
      await expect(pg.query(`
        INSERT INTO projects(org_id, name, slug, delivery_key)
        SELECT id, 'Other', 'other', $1 FROM organizations WHERE slug = 'beta'
      `, [value])).rejects.toMatchObject({ code });
      await pg.exec('ROLLBACK TO SAVEPOINT before_insert');
    }
  });
});

interface Project {
  id: string;
  slug: string;
  deliveryKey: string;
}

function request(path: string, body?: object, token = env.ADMIN_BOOTSTRAP_TOKEN, method?: string) {
  return app.request('https://api.example.test/api/v1' + path, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  }, env);
}

async function bootstrap(orgSlug: string, token?: string) {
  const response = await request('/admin/bootstrap', { orgSlug, projectSlug: 'shop' }, token);
  expect(response.status).toBe(201);
  const { project } = await response.json() as { project: Project };
  expect(project.slug).toBe('shop');
  expect(project.deliveryKey).toMatch(/^lp-[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i);
  return project;
}

function manifestKey(project: Project) {
  return `v1/${project.deliveryKey}/staging/manifest.json`;
}

async function publish(project: Project, version: number, value: string) {
  const base = `/projects/${project.id}`;
  const edit = await request(base + '/strings', { key: 'title', translations: { ko: value } }, undefined, 'PUT');
  expect(edit.status).toBe(200);
  const res = await request(base + '/releases', { env: 'staging' });
  expect(res.status).toBe(201);
  const { release, manifest } = await res.json() as { release: { id: string }; manifest: Manifest };
  expect(manifest).toMatchObject({ project: project.deliveryKey, env: 'staging', releaseVersion: version });
  expect(JSON.parse(objects.get(manifestKey(project))!)).toEqual(manifest);
  const ref = manifest.locales.ko!.common!;
  const bundleKey = `v1/${project.deliveryKey}/staging/bundles/v${version}/ko.common.${ref.hash}.json`;
  expect(ref.url).toBe(`${env.CDN_BASE_URL}/${bundleKey}`);
  expect(JSON.parse(objects.get(bundleKey)!)).toMatchObject({ version, messages: { title: value } });
  return { id: release.id, manifest };
}

async function activeRelease(project: Project) {
  const res = await request(`/projects/${project.id}/releases?env=staging`);
  const { releases } = await res.json() as { releases: { id: string; isActive: boolean }[] };
  return releases.filter((row) => row.isActive).map((row) => row.id);
}

function comparePath(project: Project, from: string, to: string, environment = 'staging') {
  return `/projects/${project.id}/releases/compare?env=${environment}&from=${from}&to=${to}`;
}

async function rollbackReview(project: Project, target: string, environment = 'staging', token?: string) {
  const response = await request(comparePath(project, 'active', target, environment), undefined, token);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  const result = await response.json() as { reviewToken: string; changes: unknown[] };
  expect(result.reviewToken).toMatch(/^[a-f0-9]{64}$/);
  return result;
}

async function reviewedRollback(project: Project, target: string, environment = 'staging') {
  const { reviewToken } = await rollbackReview(project, target, environment);
  return request(`/projects/${project.id}/releases/${target}/rollback`, { reviewToken });
}

async function auditPage(project: Project, environment = 'staging', token?: string) {
  const response = await request(`/projects/${project.id}/releases/audit?env=${environment}`, undefined, token);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  return await response.json() as {
    events: { id: string; action: string; status: string; createdAt: string }[];
    nextCursor: string | null;
  };
}

it('migrates an existing history without inventing publishers or changing original releases', async () => {
  const project = await bootstrap('audit-migration');
  const first = await publish(project, 1, 'One');
  const sql = await readFile(new URL('003-release-audit.sql', migration), 'utf8');
  await pg.exec('BEGIN');
  try {
    // Simulate a pre-migration release in this disposable in-memory transaction only.
    await pg.exec('DROP TABLE release_audit_events');
    await pg.exec(sql);
    await pg.exec(sql);
    expect((await auditPage(project)).events).toEqual([]);
    const history = await request(`/projects/${project.id}/releases?env=staging`);
    expect(await history.json()).toMatchObject({
      releases: [{ id: first.id, isActive: true, publisher: null, publishStatus: null }],
    });
    // A legacy activation with an interrupted first delivery can still recover.
    objects.delete(manifestKey(project));
    await publish(project, 2, 'Two');
    await pg.exec(sql);
    expect((await auditPage(project)).events).toMatchObject([
      { action: 'publish', fromVersion: 1, toVersion: 2, status: 'succeeded' },
    ]);
  } finally {
    await pg.exec('ROLLBACK');
  }
});

it('records verified actors, distinct notes and both rollback directions without overwriting the publisher', async () => {
  const user = { userId: crypto.randomUUID(), name: 'Kira', email: 'owner@example.test' };
  const { token } = await signUserSession(user, env.AUTH_SESSION_SECRET!);
  const project = await bootstrap('audit-owner', token);
  const path = `/projects/${project.id}/releases`;
  const spoof = { actor: { type: 'admin' }, publishedBy: crypto.randomUUID(), status: 'failed' };
  const first = await request(path, {
    ...spoof, env: 'prod', reviewToken: (await productionReview(project)).reviewToken, notes: '  첫 배포\nOK  ',
  }, token);
  expect(first.status).toBe(201);
  const { release } = await first.json() as { release: { id: string } };
  expect(release).toMatchObject({ publishedBy: user.userId, notes: '첫 배포\nOK' });
  expect(release).not.toHaveProperty('activation');
  const admin = { type: 'admin', id: null, name: null };
  const actor = { type: 'user', id: user.userId, name: user.name };
  const second = await request(path, {
    env: 'prod', reviewToken: (await productionReview(project)).reviewToken, notes: '  ',
  });
  const secondId = (await second.json() as { release: { id: string } }).release.id;
  const { reviewToken } = await rollbackReview(project, release.id, 'prod', token);
  const restore = () => request(path + '/' + release.id + '/rollback', {
    ...spoof, notes: '  Revert copy  ', reviewToken,
  }, token);
  expect((await restore()).status).toBe(200);
  await expectReviewRequired(await restore());
  expect((await reviewedRollback(project, secondId, 'prod')).status).toBe(200);
  await pg.exec("UPDATE org_members SET role = 'viewer'");
  const page = await auditPage(project, 'prod', token);
  expect(page).toMatchObject({
    ok: true, env: 'prod', nextCursor: null,
    events: [
      { action: 'rollback', actor: admin, notes: null, fromVersion: 1, toVersion: 2 },
      { action: 'rollback', actor, notes: 'Revert copy', fromVersion: 2, toVersion: 1 },
      { action: 'publish', actor: admin, notes: null, fromVersion: 1, toVersion: 2 },
      { action: 'publish', actor, notes: '첫 배포\nOK', fromVersion: null, toVersion: 1 },
    ],
  });
  expect(page.events.every(e => e.status === 'succeeded' && Number.isFinite(Date.parse(e.createdAt)))).toBe(true);
  expect(JSON.stringify(page)).not.toContain(user.email);
  expect(JSON.stringify(page)).not.toContain(reviewToken);
  expect(JSON.stringify(page)).not.toContain(env.ADMIN_BOOTSTRAP_TOKEN);
  expect(JSON.stringify(page)).not.toContain(token);
  const history = await request(path + '?env=prod', undefined, token);
  expect(await history.json()).toMatchObject({
    releases: [
      { versionNumber: 2, publisher: admin, publishStatus: 'succeeded', notes: null },
      { versionNumber: 1, publisher: actor, publishStatus: 'succeeded', notes: '첫 배포\nOK' },
    ],
  });
  expect((await auditPage(project, 'dev', token)).events).toEqual([]);
  const other = await bootstrap('other');
  expect((await request(`/projects/${other.id}/releases/audit?env=prod`, undefined, token)).status).toBe(403);
  expect((await request(path + '/audit?env=prod', undefined, 'no-access')).status).toBe(401);
});

it('identifies a full secret only by database UUID and preserves it after revocation', async () => {
  const response = await request('/admin/bootstrap', { orgSlug: 'audit-secret', projectSlug: 'test' });
  const { project, keys } = await response.json() as { project: Project; keys: { secretKey: string } };
  const path = `/projects/${project.id}/releases`;
  const tasks: Promise<unknown>[] = [];
  const res = await app.request('/api/v1' + path, {
    method: 'POST', headers: { Authorization: 'Bearer ' + keys.secretKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ env: 'dev' }),
  }, env, { waitUntil(task) { tasks.push(task); }, passThroughOnException() {}, props: {} });
  await Promise.all(tasks);
  expect(res.status).toBe(201);
  const { rows } = await pg.query<{ id: string }>("UPDATE api_keys SET revoked_at = now() WHERE key_type='secret' RETURNING id");
  const page = await auditPage(project, 'dev');
  expect(page.events).toMatchObject([
    { actor: { type: 'secret', id: rows[0]!.id, name: null }, status: 'succeeded' },
  ]);
  expect(JSON.stringify(page)).not.toContain(keys.secretKey.slice(0, 8));
  expect((await pg.query('SELECT published_by FROM releases')).rows).toEqual([{ published_by: null }]);
});

it('rejects invalid notes before writes and normalizes blank text without disturbing the review', async () => {
  const project = await bootstrap('audit-notes');
  const first = await publish(project, 1, 'One');
  await publish(project, 2, 'Two');
  const path = `/projects/${project.id}/releases`;
  const { reviewToken } = await rollbackReview(project, first.id);
  const rollback = (notes: unknown) => request(path + '/' + first.id + '/rollback', { notes, reviewToken });
  put.mockClear();
  for (const notes of [1, [], {}, 'x\0y', '😀'.repeat(251)]) {
    expect((await request(path, { env: 'staging', notes })).status).toBe(400);
    expect((await rollback(notes)).status).toBe(400);
  }
  expect(put).not.toHaveBeenCalled();
  expect((await auditPage(project)).events).toHaveLength(2);
  expect((await rollback('😀'.repeat(250))).status).toBe(200);
  expect((await auditPage(project)).events[0]).toMatchObject({ notes: '😀'.repeat(250) });
});

it('paginates tied audit times without gaps and confines cursors to a project and environment', async () => {
  const project = await bootstrap('audit-paging');
  const other = await bootstrap('audit-other');
  await pg.query(`
    INSERT INTO release_audit_events (environment_id, action, from_version, to_version, actor_type, created_at)
    SELECT id, 'rollback', 3, 1, 'admin', '2026-12-01T12:00:00.123456Z'
    FROM environments CROSS JOIN generate_series(1, 21)
    WHERE project_id = $1 AND name = 'staging'
  `, [project.id]);
  const page = await auditPage(project);
  expect(page.events).toHaveLength(20);
  expect(page.nextCursor).toBe(page.events[19]!.id);
  const path = `/projects/${project.id}/releases/audit`;
  for (const query of ['', '?env=all', '?env=prod&env=dev', '?env=staging&cursor=', '?env=staging&cursor=0',
    `?env=staging&cursor=${page.nextCursor}&cursor=${page.nextCursor}`]) {
    expect((await request(path + query)).status).toBe(400);
  }
  expect((await request(`/projects/${other.id}/releases/audit?env=staging&cursor=${page.nextCursor}`)).status).toBe(404);
  expect((await request(path + '?env=dev&cursor=' + page.nextCursor)).status).toBe(404);
  await publish(project, 1, 'newer');
  const more = await auditPage(project, 'staging&cursor=' + page.nextCursor);
  expect(more.events).toHaveLength(1);
  expect(more.nextCursor).toBeNull();
  const all = [...page.events, ...more.events].map(e => e.id);
  expect(new Set(all).size).toBe(21);
  expect(all).toEqual([...all].sort().reverse());
});

it('records pending and failed manifest deliveries and restores only the prior activation', async () => {
  const project = await bootstrap('audit-delivery');
  const path = `/projects/${project.id}/releases`;
  const capture: string[] = [];
  put.mockImplementationOnce(async () => {
    capture.push((await auditPage(project, 'dev')).events[0]!.status);
    throw new Error('storage failure');
  });
  expect((await request(path, { env: 'dev' })).status).toBe(503);
  expect(capture).toEqual(['pending']);
  expect((await auditPage(project, 'dev')).events).toMatchObject([{ status: 'failed', action: 'publish' }]);
  const history = await request(path + '?env=dev');
  expect(await history.json()).toMatchObject({ releases: [{ versionNumber: 1, isActive: false, publishStatus: 'failed' }] });
  expect((await request(path, { env: 'dev' })).status).toBe(201);
  expect((await auditPage(project, 'dev')).events[0]).toMatchObject({
    action: 'publish', status: 'succeeded', fromVersion: null, toVersion: 2,
  });
});

it.each([false, true])('blocks overlapping publications before an undelivered version can be restored (existing manifest %s)', async (existing) => {
  const project = await bootstrap('audit-overlap');
  const publishEmpty = () => request(`/projects/${project.id}/releases`, { env: 'staging' });
  if (existing) expect((await publishEmpty()).status).toBe(201);
  const before = await activeRelease(project);
  const previous = objects.get(manifestKey(project));
  let overlap: Response | undefined;
  put.mockClear();
  put.mockImplementationOnce(async () => {
    overlap = await publishEmpty();
    throw new Error('first delivery failed');
  });
  expect((await publishEmpty()).status).toBe(503);
  await expectDeliveryUnconfirmed(overlap!);
  expect(put).toHaveBeenCalledTimes(1);
  expect(await activeRelease(project)).toEqual(before);
  expect(objects.get(manifestKey(project))).toBe(previous);
  const events = (await auditPage(project)).events;
  expect(events).toHaveLength(existing ? 2 : 1);
  expect(events[0]).toMatchObject({ action: 'publish', status: 'failed', fromVersion: existing ? 1 : null });
  expect((await publishEmpty()).status).toBe(201);
});

it('rejects an absent or invalid manifest for an audited activation without changing history', async () => {
  const project = await bootstrap('audit-missing');
  const first = await publish(project, 1, 'One');
  const key = manifestKey(project);
  for (const body of [null, 'invalid', JSON.stringify({ ...first.manifest, project: 'other' })]) {
    if (body === null) objects.delete(key);
    else objects.set(key, body);
    await expectDeliveryUnconfirmed(await request(`/projects/${project.id}/releases`, { env: 'staging' }));
    expect(await activeRelease(project)).toEqual([first.id]);
    expect((await auditPage(project)).events).toHaveLength(1);
  }
});

it('compares only saved, publishable translations by namespace, key and locale', async () => {
  const project = await bootstrap('alpha');
  const base = `/projects/${project.id}`;
  const compare = async (env: string) => {
    const res = await request(base + '/releases/diff?env=' + env);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    return res.json();
  };
  const edit = async (namespace: string, translations: Record<string, string>) => {
    const res = await request(base + '/strings', { namespace, key: 'cart.title', translations }, undefined, 'PUT');
    expect(res.status).toBe(200);
    return (await res.json() as { id: string }).id;
  };
  expect(await compare('staging')).toEqual({ ok: true, env: 'staging', activeVersion: null, changes: [] });
  expect((await request(base + '/releases', { env: 'dev' })).status).toBe(201);
  await edit('common', { ko: '구매', en: 'Shop', ar: 'تسوق' });
  const id = await edit('checkout/buttons', { en: '' });
  expect((await request(base + '/releases', { env: 'staging' })).status).toBe(201);
  expect(await compare('staging')).toEqual({ ok: true, env: 'staging', activeVersion: 1, changes: [] });
  await edit('common', { 'zh-Hant': '', en: 'Shop \n', ko: '' });
  expect((await request(base + '/strings/' + id, undefined, undefined, 'DELETE')).status).toBe(200);
  put.mockClear();
  const common = { namespace: 'common', key: 'cart.title' };
  expect(await compare('staging')).toEqual({
    ok: true, env: 'staging', activeVersion: 1,
    changes: [
      { namespace: 'checkout/buttons', key: 'cart.title', locale: 'en', kind: 'removed', before: '', after: null },
      { ...common, locale: 'en', kind: 'changed', before: 'Shop', after: 'Shop \n' },
      { ...common, locale: 'ko', kind: 'changed', before: '구매', after: '' },
      { ...common, locale: 'zh-Hant', kind: 'added', before: null, after: '' },
    ],
  });
  const additions = [
    { ...common, locale: 'ar', kind: 'added', before: null, after: 'تسوق' },
    { ...common, locale: 'en', kind: 'added', before: null, after: 'Shop \n' },
    { ...common, locale: 'ko', kind: 'added', before: null, after: '' },
    { ...common, locale: 'zh-Hant', kind: 'added', before: null, after: '' },
  ];
  expect(await compare('prod')).toEqual({
    ok: true, env: 'prod', activeVersion: null, changes: additions, reviewToken: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(await compare('dev')).toEqual({ ok: true, env: 'dev', activeVersion: 1, changes: additions });
  expect(put).not.toHaveBeenCalled();
  expect((await request(base + '/releases', { env: 'staging' })).status).toBe(201);
  expect(await compare('staging')).toEqual({ ok: true, env: 'staging', activeVersion: 2, changes: [] });
});

async function productionReview(project: Project, token?: string) {
  const response = await request(`/projects/${project.id}/releases/diff?env=prod`, undefined, token);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  const diff = await response.json() as { activeVersion: number | null; reviewToken: string; changes: unknown[] };
  expect(diff.reviewToken).toMatch(/^[a-f0-9]{64}$/);
  return diff;
}

async function expectDeliveryUnconfirmed(response: Response) {
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ ok: false, details: { code: 'DELIVERY_UNCONFIRMED' } });
}

async function expectReviewRequired(response: Response) {
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ ok: false, details: { code: 'REVIEW_REQUIRED' } });
}

it('requires a project-specific production review before any upload, including first publish', async () => {
  const project = await bootstrap('alpha');
  const other = await bootstrap('beta');
  const path = `/projects/${project.id}/releases`;
  const empty = await productionReview(project);
  expect(empty.changes).toEqual([]);
  expect(await productionReview(project)).toEqual(empty);
  const foreign = await productionReview(other);
  expect(foreign.reviewToken).not.toBe(empty.reviewToken);
  for (const env of ['production', ['prod'], 1, null]) {
    expect((await request(path, { env })).status).toBe(400);
  }
  for (const reviewToken of [undefined, null, 123, [empty.reviewToken], 'bad', '0'.repeat(64), foreign.reviewToken]) {
    await expectReviewRequired(await request(path, { env: 'prod', reviewToken }));
  }
  expect((await request(path, { env: 'prod', reviewToken: empty.reviewToken }, 'invalid')).status).toBe(401);
  expect(put).not.toHaveBeenCalled();
  expect((await pg.query('SELECT id FROM releases')).rows).toEqual([]);
});

it('keeps production publishing role checks even with a valid review token', async () => {
  const { token } = await signUserSession({
    userId: crypto.randomUUID(), name: 'Owner', email: 'owner@example.test',
  }, env.AUTH_SESSION_SECRET!);
  const project = await bootstrap('alpha', token);
  const path = `/projects/${project.id}/releases`;
  const { reviewToken } = await productionReview(project, token);
  await pg.exec("UPDATE org_members SET role = 'viewer'");
  expect((await request(path, { env: 'prod', reviewToken }, token)).status).toBe(403);
  expect(put).not.toHaveBeenCalled();
  await pg.exec("UPDATE org_members SET role = 'editor'");
  await expectReviewRequired(await request(path, { env: 'prod' }, token));
  expect((await request(path, { env: 'prod', reviewToken }, token)).status).toBe(201);
  expect(await productionReview(project, token)).toMatchObject({ activeVersion: 1, changes: [] });
});

it('rejects stale additions, same-count edits, archives, prior releases and rollbacks in prod', async () => {
  const project = await bootstrap('alpha');
  const base = `/projects/${project.id}`;
  const edit = async (en: string) => {
    const res = await request(base + '/strings', { key: 'banner', translations: { en, ko: '안내' } }, undefined, 'PUT');
    expect(res.status).toBe(200);
    return (await res.json() as { id: string }).id;
  };
  const deploy = (reviewToken: string) => request(base + '/releases', { env: 'prod', reviewToken, notes: 'reviewed' });
  const stale = async (reviewToken: string) => {
    put.mockClear();
    const history = await pg.query('SELECT id FROM releases ORDER BY id');
    await expectReviewRequired(await deploy(reviewToken));
    expect(put).not.toHaveBeenCalled();
    expect((await pg.query('SELECT id FROM releases ORDER BY id')).rows).toEqual(history.rows);
  };
  const empty = await productionReview(project);
  await edit('Alpha');
  await stale(empty.reviewToken);
  const initial = await productionReview(project);
  const id = await edit('Beta');
  const updated = await productionReview(project);
  expect(updated.changes).toHaveLength(initial.changes.length);
  await stale(initial.reviewToken);
  const first = await deploy(updated.reviewToken);
  expect(first.status).toBe(201);
  const { release, manifest } = await first.json() as { release: { id: string }; manifest: Manifest };
  expect(release).toMatchObject({ versionNumber: 1, notes: 'reviewed' });
  const key = `v1/${project.deliveryKey}/prod`;
  expect(JSON.parse(objects.get(`${key}/bundles/v1/en.common.${manifest.locales.en!.common!.hash}.json`)!))
    .toMatchObject({ messages: { banner: 'Beta' } });
  await stale(updated.reviewToken);
  const unchanged = await productionReview(project);
  expect(unchanged.changes).toEqual([]);
  expect((await request(base + '/strings/' + id, undefined, undefined, 'DELETE')).status).toBe(200);
  await stale(unchanged.reviewToken);
  const removed = await productionReview(project);
  expect(removed.changes).toMatchObject([
    { kind: 'removed', key: 'banner', locale: 'en', before: 'Beta' },
    { kind: 'removed', key: 'banner', locale: 'ko', before: '안내' },
  ]);
  expect((await deploy(removed.reviewToken)).status).toBe(201);
  const second = await productionReview(project);
  expect(second).toMatchObject({ activeVersion: 2, changes: [] });
  expect((await reviewedRollback(project, release.id, 'prod')).status).toBe(200);
  await stale(second.reviewToken);
  expect(await productionReview(project)).toMatchObject({ activeVersion: 1, changes: removed.changes });
  expect(JSON.parse(objects.get(key + '/manifest.json')!)).toEqual(manifest);
});

it('does not activate a release if another editor saves while its immutable bundles upload', async () => {
  const project = await bootstrap('alpha');
  const base = `/projects/${project.id}`;
  await request(base + '/strings', { key: 'title', translations: { ko: '첫 문구' } }, undefined, 'PUT');
  const { reviewToken } = await productionReview(project);
  put.mockImplementationOnce(async () => {
    await pg.exec("UPDATE translations SET value = '나중에 저장한 문구'");
  });
  await expectReviewRequired(await request(base + '/releases', { env: 'prod', reviewToken }));
  expect(put).toHaveBeenCalledTimes(1);
  expect(put.mock.calls[0]![0]).toContain('/bundles/');
  expect((await pg.query('SELECT id FROM releases')).rows).toEqual([]);
  expect(await productionReview(project)).toMatchObject({
    activeVersion: null, changes: [{ kind: 'added', after: '나중에 저장한 문구' }],
  });
});

it('permits only one activation when two requests confirm the same review', async () => {
  const project = await bootstrap('alpha');
  const base = `/projects/${project.id}`;
  await request(base + '/strings', { key: 'title', translations: { ko: '안내' } }, undefined, 'PUT');
  const { reviewToken } = await productionReview(project);
  const deploy = () => request(base + '/releases', { env: 'prod', reviewToken });
  put.mockImplementationOnce(async () => {
    expect((await deploy()).status).toBe(201);
  });
  await expectReviewRequired(await deploy());
  expect(put.mock.calls.filter(([key]) => key.endsWith('/manifest.json'))).toHaveLength(1);
  expect((await pg.query('SELECT version_number FROM releases')).rows).toEqual([{ version_number: 1 }]);
  expect(await productionReview(project)).toMatchObject({ activeVersion: 1, changes: [] });
});

it('preserves literal key names in both the draft and the published snapshot', async () => {
  const project = await bootstrap('alpha');
  const base = `/projects/${project.id}`;
  const edit = await request(base + '/strings', {
    key: '__proto__', translations: { ko: 'literal' },
  }, undefined, 'PUT');
  expect(edit.status).toBe(200);
  const compare = async () => (await request(base + '/releases/diff?env=staging')).json();
  expect(await compare()).toMatchObject({ changes: [{ key: '__proto__', kind: 'added', after: 'literal' }] });
  expect((await request(base + '/releases', { env: 'staging' })).status).toBe(201);
  expect(await compare()).toMatchObject({ activeVersion: 1, changes: [] });
});

it('compares snapshots in either direction even when neither version is active and drafts have changed', async () => {
  const project = await bootstrap('alpha');
  const base = `/projects/${project.id}`;
  const edit = async (namespace: string, key: string, translations: Record<string, string>) => {
    const res = await request(base + '/strings', { namespace, key, translations }, undefined, 'PUT');
    expect(res.status).toBe(200);
    return (await res.json() as { id: string }).id;
  };
  const title = { namespace: 'common', key: 'title' };
  const legacy = { namespace: 'checkout/buttons', key: 'title' };
  const archived = await edit(legacy.namespace, legacy.key, { en: '' });
  await edit('common', '__proto__', { ar: 'خصم' });
  const first = await publish(project, 1, '구매');
  expect((await request(base + '/strings/' + archived, undefined, undefined, 'DELETE')).status).toBe(200);
  await edit('common', '__proto__', { ar: 'سعر' });
  await edit('common', 'title', { en: '' });
  const second = await publish(project, 2, '결제');
  const third = await publish(project, 3, '결제');
  await edit('common', 'title', { ko: 'unpublished' });
  put.mockClear();
  const compare = async (from: string, to: string) => {
    const res = await request(comparePath(project, from, to));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    return res.json();
  };
  const changes = [
    { ...legacy, locale: 'en', kind: 'removed', before: '', after: null },
    { namespace: 'common', key: '__proto__', locale: 'ar', kind: 'changed', before: 'خصم', after: 'سعر' },
    { ...title, locale: 'en', kind: 'added', before: null, after: '' },
    { ...title, locale: 'ko', kind: 'changed', before: '구매', after: '결제' },
  ];
  expect(await compare(first.id, second.id)).toEqual({
    ok: true, env: 'staging', experimentsChanged: false,
    from: { id: first.id, versionNumber: 1, experimentCount: 0, defaultLocale: 'ko' },
    to: { id: second.id, versionNumber: 2, experimentCount: 0, defaultLocale: 'ko' }, changes,
  });
  const reverse = changes.map(({ before, after, ...row }) => ({
    ...row, before: after, after: before,
    kind: after === null ? 'added' : before === null ? 'removed' : 'changed',
  }));
  expect(await compare(second.id, first.id)).toMatchObject({ changes: reverse });
  expect(await rollbackReview(project, first.id)).toMatchObject({
    from: { id: third.id, versionNumber: 3 }, changes: reverse,
  });
  expect(await compare(third.id, second.id)).toMatchObject({ changes: [] });
  expect(await activeRelease(project)).toEqual([third.id]);
  expect(put).not.toHaveBeenCalled();
});

it('reviews a genuinely empty target as removing every live translation', async () => {
  const project = await bootstrap('alpha');
  const base = `/projects/${project.id}/releases`;
  const { release } = await (await request(base, { env: 'dev' })).json() as { release: { id: string } };
  await request(`/projects/${project.id}/strings`, { key: 'title', translations: { en: 'One', ko: '' } }, undefined, 'PUT');
  expect((await request(base, { env: 'dev' })).status).toBe(201);
  const review = await rollbackReview(project, release.id, 'dev');
  expect(review.changes).toEqual([
    { namespace: 'common', key: 'title', locale: 'en', before: 'One', after: null, kind: 'removed' },
    { namespace: 'common', key: 'title', locale: 'ko', before: '', after: null, kind: 'removed' },
  ]);
  expect((await reviewedRollback(project, release.id, 'dev')).status).toBe(200);
  expect(JSON.parse(objects.get(`v1/${project.deliveryKey}/dev/manifest.json`)!)).toMatchObject({ releaseVersion: 1, locales: {} });
});

it('shows default locale and A/B differences even when translation and experiment counts are identical', async () => {
  const project = await bootstrap('alpha');
  const first = await publish(project, 1, 'Same');
  const second = await publish(project, 2, 'Same');
  const experiment = { id: crypto.randomUUID(), namespace: 'common', stringKey: 'title', variants: [] };
  for (const [release, trafficPercent, defaultLocale] of [[first, 5, 'ko'], [second, 15, 'en']] as const) {
    const manifest = { ...release.manifest, defaultLocale, activeExperiments: [{ ...experiment, trafficPercent }] };
    await pg.query('UPDATE releases SET manifest_json = $1 WHERE id = $2', [JSON.stringify(manifest), release.id]);
  }
  const review = await rollbackReview(project, first.id);
  expect(review).toMatchObject({
    changes: [], experimentsChanged: true,
    from: { defaultLocale: 'en', experimentCount: 1 }, to: { defaultLocale: 'ko', experimentCount: 1 },
  });
  expect(JSON.stringify(review)).not.toContain(experiment.id);
  await pg.query("UPDATE releases SET manifest_json = jsonb_set(manifest_json, '{activeExperiments}', '[]') WHERE id = $1", [first.id]);
  put.mockClear();
  await expectReviewRequired(await request(`/projects/${project.id}/releases/${first.id}/rollback`, { reviewToken: review.reviewToken }));
  expect(put).not.toHaveBeenCalled();
});

it('binds rollback to the reviewed active and target releases, never drafts, and can reactivate newer versions', async () => {
  const project = await bootstrap('alpha');
  const first = await publish(project, 1, 'One');
  const second = await publish(project, 2, 'Two');
  const old = await rollbackReview(project, first.id);
  const third = await publish(project, 3, 'Three');
  const current = await rollbackReview(project, first.id);
  expect(current.reviewToken).not.toEqual(old.reviewToken);
  const path = `/projects/${project.id}/releases`;
  const rollback = (id: string, reviewToken?: unknown) => request(path + '/' + id + '/rollback', { reviewToken });
  const stored = new Map(objects);
  put.mockClear();
  for (const token of [undefined, null, ['a'], 123, 'bad', '0'.repeat(64), old.reviewToken]) {
    await expectReviewRequired(await rollback(first.id, token));
  }
  await expectReviewRequired(await rollback(second.id, current.reviewToken));
  await expectReviewRequired(await rollback(third.id, current.reviewToken));
  const alreadyActive = await request(comparePath(project, 'active', third.id));
  expect(alreadyActive.status).toBe(409);
  expect(await alreadyActive.json()).toMatchObject({ details: { code: 'ALREADY_ACTIVE' } });
  expect(await activeRelease(project)).toEqual([third.id]);
  expect(put).not.toHaveBeenCalled();
  expect(objects).toEqual(stored);

  await pg.exec("UPDATE translations SET value = 'draft after review'");
  expect(await rollbackReview(project, first.id)).toEqual(current);
  const attempts = await Promise.all([rollback(first.id, current.reviewToken), rollback(first.id, current.reviewToken)]);
  expect(attempts.map(res => res.status).sort()).toEqual([200, 409]);
  expect(await activeRelease(project)).toEqual([first.id]);
  expect(put).toHaveBeenCalledTimes(1);
  expect(await (await request(path + '/diff?env=staging')).json()).toMatchObject({
    activeVersion: 1, changes: [{ before: 'One', after: 'draft after review' }],
  });
  const response = await reviewedRollback(project, third.id);
  expect(await response.json()).toEqual({ ok: true, rolledBackTo: 3 });
  expect(await activeRelease(project)).toEqual([third.id]);
  expect(put.mock.calls.map(([key]) => key)).toEqual([manifestKey(project), manifestKey(project)]);
  expect((await pg.query('SELECT id FROM releases')).rows).toHaveLength(3);
  expect(JSON.parse(objects.get(manifestKey(project))!)).toEqual(third.manifest);
});

it('blocks an in-flight reversal and invalidates reviews after switching away and back', async () => {
  const project = await bootstrap('alpha');
  const first = await publish(project, 1, 'One');
  const second = await publish(project, 2, 'Two');
  const old = await rollbackReview(project, first.id);
  put.mockImplementationOnce(async (key, body, options) => {
    await expectDeliveryUnconfirmed(await reviewedRollback(project, second.id));
    return writeObject(key, body, options);
  });
  expect((await reviewedRollback(project, first.id)).status).toBe(200);
  expect((await reviewedRollback(project, second.id)).status).toBe(200);
  await expectReviewRequired(await request(`/projects/${project.id}/releases/${first.id}/rollback`, old));
  expect(await activeRelease(project)).toEqual([second.id]);
  expect(JSON.parse(objects.get(manifestKey(project))!)).toEqual(second.manifest);
});

it('rejects a publication when the active pointer switched away and back during upload', async () => {
  const project = await bootstrap('publish-aba');
  const first = await publish(project, 1, 'One');
  const second = await publish(project, 2, 'Two');
  put.mockImplementationOnce(async (key, body, options) => {
    expect((await reviewedRollback(project, first.id)).status).toBe(200);
    expect((await reviewedRollback(project, second.id)).status).toBe(200);
    return writeObject(key, body, options);
  });
  const response = await request(`/projects/${project.id}/releases`, { env: 'staging' });
  expect(response.status).toBe(409);
  expect(await activeRelease(project)).toEqual([second.id]);
  expect(JSON.parse(objects.get(manifestKey(project))!)).toEqual(second.manifest);
  expect((await auditPage(project)).events).toHaveLength(4);
});

it('prevents a delayed rollback from overwriting a newer published manifest', async () => {
  const project = await bootstrap('alpha');
  const first = await publish(project, 1, 'One');
  await publish(project, 2, 'Two');
  put.mockImplementationOnce(async (key, body, options) => {
    // A lost acknowledgement can cause a late replay after a new publication.
    await writeObject(key, body, options);
    await publish(project, 3, 'Three');
    return writeObject(key, body, options);
  });
  await expectReviewRequired(await reviewedRollback(project, first.id));
  const { releases } = await (await request('/projects/' + project.id + '/releases?env=staging')).json() as {
    releases: { versionNumber: number; isActive: boolean }[];
  };
  expect(releases.find(r => r.isActive)?.versionNumber).toBe(3);
  expect(JSON.parse(objects.get(manifestKey(project))!).releaseVersion).toBe(3);
  expect((await auditPage(project)).events[1]).toMatchObject({ action: 'rollback', status: 'superseded' });
});

it('rechecks the active release on a storage conflict without repeating the rollback', async () => {
  const project = await bootstrap('alpha');
  const first = await publish(project, 1, 'One');
  await publish(project, 2, 'Two');
  put.mockClear();
  put.mockImplementationOnce(async (key, body, options) => {
    objects.set(key, 'changed while waiting');
    return writeObject(key, body, options);
  });
  expect((await reviewedRollback(project, first.id)).status).toBe(200);
  expect(await activeRelease(project)).toEqual([first.id]);
  expect(put).toHaveBeenCalledTimes(2);
  expect(JSON.parse(objects.get(manifestKey(project))!)).toEqual(first.manifest);
});

it('does not leave the DB pointing to a failed rollback after a rejected manifest write', async () => {
  const project = await bootstrap('alpha');
  const first = await publish(project, 1, 'One');
  const second = await publish(project, 2, 'Two');
  const stored = new Map(objects);
  put.mockRejectedValueOnce(new Error('temporary storage failure'));
  expect((await reviewedRollback(project, first.id)).status).toBe(503);
  expect(await activeRelease(project)).toEqual([second.id]);
  expect(objects).toEqual(stored);
  expect((await auditPage(project)).events[0]).toMatchObject({ action: 'rollback', status: 'failed' });
  expect((await reviewedRollback(project, first.id)).status).toBe(200);
});

it('scopes both releases to the same project and environment, requiring editor role to confirm', async () => {
  const { token } = await signUserSession({
    userId: crypto.randomUUID(), name: 'Owner', email: 'owner@example.test',
  }, env.AUTH_SESSION_SECRET!);
  const project = await bootstrap('alpha', token);
  const other = await bootstrap('beta');
  const first = await publish(project, 1, 'One');
  const second = await publish(project, 2, 'Two');
  const foreign = await publish(other, 1, 'Foreign text');
  const base = `/projects/${project.id}/releases`;
  const dev = await (await request(base, { env: 'dev' })).json() as { release: { id: string } };
  put.mockClear();
  const valid = comparePath(project, first.id, second.id);
  for (const invalid of [
    base + '/compare', valid + '&env=staging', valid + '&from=active', valid + '&to=' + second.id,
    comparePath(project, first.id, first.id), comparePath(project, first.id, 'active'),
    comparePath(project, '123', second.id), comparePath(project, 'active', first.id, 'production'),
  ]) {
    expect((await request(invalid)).status).toBe(400);
  }
  for (const ref of [foreign, dev.release]) {
    for (const url of [comparePath(project, 'active', ref.id), comparePath(project, first.id, ref.id),
      comparePath(project, ref.id, first.id)]) {
      const res = await request(url);
      expect(res.status).toBe(404);
      expect(await res.text()).not.toContain('Foreign text');
    }
  }
  expect((await request(comparePath(other, 'active', foreign.id), undefined, token)).status).toBe(403);
  expect((await request(valid, undefined, 'invalid')).status).toBe(401);
  await pg.exec("UPDATE org_members SET role = 'viewer'");
  const { reviewToken } = await rollbackReview(project, first.id, 'staging', token);
  const confirm = () => request(base + '/' + first.id + '/rollback', { reviewToken }, token);
  expect((await confirm()).status).toBe(403);
  expect(put).not.toHaveBeenCalled();
  await pg.exec("UPDATE org_members SET role = 'editor'");
  expect((await confirm()).status).toBe(200);
});

it('fails closed for corrupted or incomplete inputs and incompatible rollback CDN paths', async () => {
  const project = await bootstrap('alpha');
  const first = await publish(project, 1, 'One');
  const second = await publish(project, 2, 'Two');
  const compare = () => request(comparePath(project, second.id, first.id));
  const review = () => request(comparePath(project, 'active', first.id));
  const { reviewToken } = await rollbackReview(project, first.id);
  const confirm = () => request(`/projects/${project.id}/releases/${first.id}/rollback`, { reviewToken });
  put.mockClear();
  const otherCdn = JSON.stringify(first.manifest).replace(env.CDN_BASE_URL!, 'https://old.example.test');
  await pg.query('UPDATE releases SET manifest_json = $1 WHERE id = $2', [otherCdn, first.id]);
  expect((await compare()).status).toBe(200);
  expect((await review()).status).toBe(409);
  await expectReviewRequired(await confirm());
  await pg.query('UPDATE releases SET manifest_json = $1 WHERE id = $2', [JSON.stringify(first.manifest), first.id]);
  for (const [id, value] of [[first.id, 'One'], [second.id, 'Two']] as const) {
    for (const invalid of ['[]', '{"title":true}', '{}']) {
      await pg.query('UPDATE release_snapshots SET messages = $1 WHERE release_id = $2', [invalid, id]);
      expect((await compare()).status).toBe(409);
      expect((await review()).status).toBe(409);
      await expectReviewRequired(await confirm());
    }
    await pg.query('UPDATE release_snapshots SET messages = $1 WHERE release_id = $2', [JSON.stringify({ title: value }), id]);
  }
  await pg.query('DELETE FROM release_snapshots WHERE release_id = $1', [first.id]);
  expect((await compare()).status).toBe(409);
  expect((await review()).status).toBe(409);
  await expectReviewRequired(await confirm());
  expect(await activeRelease(project)).toEqual([second.id]);
  expect(put).not.toHaveBeenCalled();
});

it('reports the active release in history and diff even after a deep rollback', async () => {
  const project = await bootstrap('alpha');
  const path = `/projects/${project.id}/releases`;
  const first = await publish(project, 1, 'One');
  await publish(project, 2, 'Two');
  await pg.query(`
    INSERT INTO releases(environment_id, version_number, manifest_json, bundle_hashes)
    SELECT environment_id, generate_series(3, 32), '{}', '{}' FROM releases WHERE id = $1
  `, [first.id]);
  expect((await reviewedRollback(project, first.id)).status).toBe(200);
  const history = await (await request(path + '?env=staging')).json() as {
    releases: { versionNumber: number; isActive: boolean }[];
  };
  expect(history.releases.map(r => r.versionNumber)).toEqual([...Array.from({ length: 29 }, (_, i) => 32 - i), 1]);
  expect(history.releases.filter(r => r.isActive)).toMatchObject([{ versionNumber: 1 }]);
  const modified = JSON.stringify(first.manifest).replace(env.CDN_BASE_URL!, 'https://old.example.test');
  await pg.query('UPDATE releases SET manifest_json = $1 WHERE id = $2', [modified, first.id]);
  expect((await request(path + '/' + first.id + '/rollback', {})).status).toBe(409);
  put.mockClear();
  expect(await (await request(path + '/diff?env=staging')).json()).toEqual({
    ok: true, env: 'staging', activeVersion: 1,
    changes: [{ namespace: 'common', key: 'title', locale: 'ko', kind: 'changed', before: 'One', after: 'Two' }],
  });
  expect(put).not.toHaveBeenCalled();
});

it('requires a single environment and membership, and refuses incomplete or foreign snapshots', async () => {
  const { token } = await signUserSession({
    userId: crypto.randomUUID(), name: 'Owner', email: 'owner@example.test',
  }, env.AUTH_SESSION_SECRET!);
  const a = await bootstrap('alpha', token);
  const b = await bootstrap('beta');
  const diff = `/projects/${a.id}/releases/diff`;
  for (const query of ['', '?env=', '?env=stg', '?env=prod&env=dev']) {
    expect((await request(diff + query, undefined, token)).status).toBe(400);
  }
  await pg.query("DELETE FROM environments WHERE project_id = $1 AND name = 'dev'", [a.id]);
  expect((await request(diff + '?env=dev', undefined, token)).status).toBe(404);
  const first = await publish(a, 1, 'Alpha');
  const foreign = await publish(b, 1, 'Beta');
  expect((await request(`/projects/${b.id}/releases/diff?env=staging`, undefined, token)).status).toBe(403);
  const compare = () => request(diff + '?env=staging', undefined, token);
  expect((await compare()).status).toBe(200);
  put.mockClear();
  for (const invalid of ['[]', '{"title":true}', '{}']) {
    await pg.query('UPDATE release_snapshots SET messages = $1 WHERE release_id = $2', [invalid, first.id]);
    expect((await compare()).status).toBe(409);
  }
  await pg.query('DELETE FROM release_snapshots WHERE release_id = $1', [first.id]);
  expect((await compare()).status).toBe(409);
  await pg.query("UPDATE environments SET active_release_id = $1 WHERE project_id = $2 AND name = 'staging'", [foreign.id, a.id]);
  const response = await compare();
  expect(response.status).toBe(409);
  expect(await response.text()).not.toContain('Beta');
  expect(put).not.toHaveBeenCalled();
});

function sdk(project: Project) {
  return new LingoPulseClient({
    project: project.deliveryKey, env: 'staging', locale: 'ko', publishableKey: 'pk_test',
    cdnBaseUrl: env.CDN_BASE_URL, applyMode: 'immediate', seenSampleRate: 0,
    fetchImpl: async (url) => app.request('/cdn' + new URL(String(url)).pathname, {}, env),
  });
}

it('keeps the SDK identifier stable across bootstrap, both project lists, overview and settings', async () => {
  const { token } = await signUserSession({
    userId: crypto.randomUUID(), name: 'Owner', email: 'owner@example.test',
  }, env.AUTH_SESSION_SECRET!);
  const a = await bootstrap('alpha', token);
  const b = await bootstrap('beta');
  expect(a.deliveryKey).not.toBe(b.deliveryKey);
  const same = await request('/admin/bootstrap', { orgSlug: 'alpha', projectSlug: 'shop' }, token);
  expect(same.status).toBe(409);

  const listed = await request('/admin/projects', undefined, token);
  const identity = { id: a.id, slug: a.slug, deliveryKey: a.deliveryKey };
  expect(await listed.json()).toMatchObject({ projects: [identity] });
  const admin = await request('/admin/projects');
  expect(await admin.json()).toMatchObject({
    projects: expect.arrayContaining([expect.objectContaining(identity), expect.objectContaining({ deliveryKey: b.deliveryKey })]),
  });
  const base = `/projects/${a.id}`;
  expect(await (await request(base + '/overview', undefined, token)).json()).toMatchObject({ project: identity });
  const updated = await request(base, { name: 'Updated shop' }, token, 'PATCH');
  expect(await updated.json()).toMatchObject({ project: { ...identity, name: 'Updated shop' } });
});

it('isolates two releases and rollbacks for different organizations sharing one slug', async () => {
  const a = await bootstrap('alpha');
  const b = await bootstrap('beta');
  const clients = [sdk(a), sdk(b)];
  async function checkClients(expected: string[]) {
    await Promise.all(clients.map((client) => client.load()));
    expect(clients.map((client) => client.getRawTemplate('title'))).toEqual(expected);
  }
  const firstA = await publish(a, 1, 'Alpha');
  const firstB = await publish(b, 1, 'Beta');
  await checkClients(['Alpha', 'Beta']);
  const secondA = await publish(a, 2, 'Alpha 2');
  await publish(b, 2, 'Beta 2');
  await checkClients(['Alpha 2', 'Beta 2']);
  expect(objects.size).toBe(6); // Four immutable bundles and two staging manifests.
  const before = new Map(objects);
  put.mockClear();

  const attempt = await request(`/projects/${a.id}/releases/${firstB.id}/rollback`, {});
  expect(attempt.status).toBe(404);
  expect(put).not.toHaveBeenCalled();
  for (const [project, target] of [[b, firstB], [a, firstA]] as const) {
    const response = await reviewedRollback(project, target.id);
    expect(response.status).toBe(200);
    expect(await activeRelease(project)).toEqual([target.id]);
    expect(JSON.parse(objects.get(manifestKey(project))!)).toEqual(target.manifest);
    if (project === b) {
      expect(await activeRelease(a)).toEqual([secondA.id]);
      expect(objects.get(manifestKey(a))).toBe(before.get(manifestKey(a)));
      await checkClients(['Alpha 2', 'Beta']);
    }
  }
  expect(put.mock.calls.map(([key]) => key)).toEqual([manifestKey(b), manifestKey(a)]);
  await checkClients(['Alpha', 'Beta']);
});

it('keeps pre-migration slug URLs serving their original project', async () => {
  const { rows } = await pg.query<Project>(`
    WITH org AS (INSERT INTO organizations(name, slug) VALUES ('Legacy', 'legacy') RETURNING id)
    INSERT INTO projects(org_id, name, slug, delivery_key) SELECT id, 'Shop', 'shop', 'shop' FROM org
    RETURNING id, slug, delivery_key AS "deliveryKey"
  `);
  const legacy = rows[0]!;
  await pg.query("INSERT INTO environments(project_id, name) VALUES ($1, 'staging')", [legacy.id]);
  const first = await publish(legacy, 1, 'Legacy');
  const fresh = await bootstrap('fresh');
  await publish(fresh, 1, 'New');
  const freshPointer = objects.get(manifestKey(fresh));
  await publish(legacy, 2, 'Legacy 2');
  const rollback = await reviewedRollback(legacy, first.id);
  expect(rollback.status).toBe(200);
  expect(JSON.parse(objects.get('v1/shop/staging/manifest.json')!)).toEqual(first.manifest);
  expect(objects.get(manifestKey(fresh))).toBe(freshPointer);
  const client = sdk(legacy);
  await client.load();
  expect(client.getRawTemplate('title')).toBe('Legacy');
});

it('rejects a foreign manifest identity or bundle URL before changing either pointer', async () => {
  const a = await bootstrap('alpha');
  const b = await bootstrap('beta');
  const first = await publish(a, 1, 'Alpha');
  const second = await publish(a, 2, 'Alpha 2');
  const other = await publish(b, 1, 'Beta');
  const before = new Map(objects);
  const { reviewToken } = await rollbackReview(a, first.id);
  put.mockClear();
  for (const invalid of [
    { ...first.manifest, project: b.deliveryKey },
    { ...first.manifest, locales: other.manifest.locales },
  ]) {
    await pg.query('UPDATE releases SET manifest_json = $1::jsonb WHERE id = $2', [JSON.stringify(invalid), first.id]);
    expect((await request(comparePath(a, 'active', first.id))).status).toBe(409);
    const response = await request(`/projects/${a.id}/releases/${first.id}/rollback`, { reviewToken });
    expect(response.status).toBe(409);
    expect(await activeRelease(a)).toEqual([second.id]);
    expect(put).not.toHaveBeenCalled();
    expect(objects).toEqual(before);
  }
});

it('preserves nested namespaces and rejects unsafe writes before creating a draft', async () => {
  const project = await bootstrap('alpha');
  const base = `/projects/${project.id}`;
  for (const namespace of ['../other', 'checkout/../buttons', 'test?x', 'test%2F']) {
    const edit = await request(base + '/strings', {
      key: 'title', namespace, translations: { ko: 'Shop' },
    }, undefined, 'PUT');
    expect(edit.status).toBe(400);
    expect((await request(base + '/import', { namespace, locale: 'ko', messages: { title: 'Shop' } })).status).toBe(400);
  }
  expect((await pg.query('SELECT name FROM namespaces')).rows).toEqual([{ name: 'common' }]);
  expect((await request(base + '/import', {
    namespace: 'checkout/buttons', locale: 'ko', messages: { title: 'Shop' },
  })).status).toBe(200);
  const release = await request(base + '/releases', { env: 'staging' });
  expect(release.status).toBe(201);
  const { release: { id } } = await release.json() as { release: { id: string } };
  expect((await request(base + '/releases', { env: 'staging' })).status).toBe(201);
  expect((await reviewedRollback(project, id)).status).toBe(200);
  expect([...objects.keys()].some(k => k.includes('/bundles/v1/ko.checkout/buttons.'))).toBe(true);
});

it('rejects unsafe legacy data before writing release objects', async () => {
  const project = await bootstrap('alpha');
  const base = `/projects/${project.id}`;
  const edit = await request(base + '/strings', { key: 'title', translations: { ko: 'Shop' } }, undefined, 'PUT');
  expect(edit.status).toBe(200);
  await pg.exec("UPDATE namespaces SET name = 'checkout/../buttons'");
  expect((await request(base + '/releases', { env: 'staging' })).status).toBe(422);
  expect(put).not.toHaveBeenCalled();
  expect((await pg.query('SELECT id FROM releases')).rows).toEqual([]);
});

it('uses the project source per namespace for identical editor and publish QA on legacy rows', async () => {
  const project = await bootstrap('alpha');
  const base = `/projects/${project.id}`;
  await pg.query("UPDATE projects SET default_locale = 'en' WHERE id = $1", [project.id]);
  const save = async (namespace: string, translations: Record<string, string>, placeholders?: string[]) => {
    const res = await request(base + '/strings', { namespace, key: 'title', translations, placeholders }, undefined, 'PUT');
    expect(res.status).toBe(200);
  };
  // Target inserted before the source. Older metadata can omit formatted or dotted variables.
  await save('cart', { ko: '가격 {{ price, number }}', en: 'Price {{price}}' }, ['price']);
  await save('profile', { ko: '회원 {name}', en: 'User {{- user.name}}' }, []);
  const editor = await request(base + '/strings');
  const data = await editor.json() as { items: { qa: unknown }[] };
  expect(data.items[0]?.qa).toEqual({ missingPlaceholders: {}, findings: {} });
  expect(data).toMatchObject({
    items: [
      { namespace: 'cart', placeholders: ['{{price}}'] },
      { namespace: 'profile', placeholders: ['{{user.name}}'], qa: {
        missingPlaceholders: { ko: ['{{user.name}}'] },
        findings: { ko: [{ type: 'placeholder_mismatch', metadata: { missing: ['{{user.name}}'] } }] },
      } },
    ],
  });
  const blocked = await request(base + '/releases', { env: 'staging' });
  expect(blocked.status).toBe(422);
  expect(await blocked.json()).toEqual({
    ok: false, error: 'Placeholder validation failed',
    details: [{ key: 'profile:title', locale: 'ko', missing: ['{{user.name}}'] }],
  });
  expect(put).not.toHaveBeenCalled();
  expect(await activeRelease(project)).toEqual([]);
  expect((await auditPage(project)).events).toEqual([]);

  await save('profile', { ko: '회원 {{ user.name }}' });
  const released = await request(base + '/releases', { env: 'staging' });
  expect(released.status).toBe(201);
  expect(await released.json()).toMatchObject({ manifest: { defaultLocale: 'en', releaseVersion: 1 } });
});

it('rejects mixed syntax and keeps explicit requirements before any bundle write', async () => {
  const project = await bootstrap('alpha');
  const base = `/projects/${project.id}`;
  const edit = await request(base + '/strings', {
    key: 'welcome', translations: { ko: '{name} {{name}}', en: '{{name}}' }, placeholders: ['name', 'extra'],
  }, undefined, 'PUT');
  expect(edit.status).toBe(200);
  const res = await request(base + '/releases', { env: 'staging' });
  expect(res.status).toBe(422);
  expect(await res.json()).toMatchObject({
    details: expect.arrayContaining([
      { key: 'common:welcome', locale: 'ko', missing: ['extra'] },
      { key: 'common:welcome', locale: 'en', missing: expect.arrayContaining(['name', 'extra']) },
    ]),
  });
  expect(put).not.toHaveBeenCalled();
});
