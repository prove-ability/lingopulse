import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, expect, vi } from 'vitest';
import app from '../index.js';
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

async function auditPage(project: Project, environment = 'staging', token?: string) {
  const response = await request(`/projects/${project.id}/releases/audit?env=${environment}`, undefined, token);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  return await response.json() as {
    events: { id: string; action: string; status: string; createdAt: string }[];
    nextCursor: string | null;
  };
}


export { app, auditPage, bootstrap, env, migration, objects, pg, put, request, writeObject, type Project };
