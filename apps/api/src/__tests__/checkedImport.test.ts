import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from '../../../../packages/cli/src/cli.js';
import { placeholderCases } from '../../../../tests/placeholder-cases.js';
import app from '../index.js';
import { generateApiKey } from '../lib/auth.js';
import { signUserSession } from '../lib/session.js';
import type { Env } from '../types.js';

// Run the real schema, query, auth and HTTP handler without connecting to Neon.
const pg = new PGlite();
vi.mock('../lib/db.js', () => ({ createDb: () => drizzle(pg) }));

const projectId = crypto.randomUUID();
const userId = crypto.randomUUID();
const base = `/api/v1/projects/${projectId}`;
const env = {
  ADMIN_BOOTSTRAP_TOKEN: 'local-import-test',
  AUTH_SESSION_SECRET: 'local-import-session-test',
  BUNDLES: { put: vi.fn() },
} as unknown as Env;
const hello = { key: 'home.hello', expected: null, value: '안녕 {name}' };

async function issueSecret() {
  const { rawKey, keyHash, keyPrefix } = await generateApiKey('secret');
  await pg.query(`
    INSERT INTO api_keys(project_id, name, key_type, key_prefix, key_hash)
    VALUES ($1, 'CLI', 'secret', $2, $3)
  `, [projectId, keyPrefix, keyHash]);
  return rawKey;
}

const request: typeof fetch = async (url, init) => {
  if (typeof url !== 'string') throw new Error('Expected an API URL');
  const tasks: Promise<unknown>[] = [];
  const response = await app.request(url, init, env, {
    waitUntil(task) { tasks.push(task); }, passThroughOnException() {}, props: {},
  });
  await Promise.all(tasks);
  return response;
};

function post(path: string, body: unknown, token = env.ADMIN_BOOTSTRAP_TOKEN) {
  return app.request(base + path, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: JSON.stringify(body),
  }, env);
}

function push(changes: unknown[], locale = 'ko', namespace = 'common', token?: string) {
  return post('/import/checked', { locale, namespace, changes }, token);
}

async function messages() {
  return (await pg.query(`
    SELECT k.key, k.placeholders, k.is_archived, t.locale, t.value, t.status, t.version
    FROM translations t JOIN string_keys k ON k.id = t.string_key_id
    ORDER BY k.key, t.locale
  `)).rows;
}

beforeAll(async () => {
  const schema = await readFile(new URL('../../../../packages/db/schema.sql', import.meta.url), 'utf8');
  // gen_random_uuid is built into the embedded PostgreSQL version.
  await pg.exec(schema.replace('CREATE EXTENSION IF NOT EXISTS pgcrypto;', ''));
}, 30_000);

beforeEach(async () => {
  await pg.exec(`
    DELETE FROM organizations;
    INSERT INTO organizations(name, slug) VALUES ('Sample', 'sample');
    INSERT INTO projects(id, org_id, name, slug, delivery_key)
      SELECT '${projectId}', id, 'Shop', 'shop', 'shop' FROM organizations;
    INSERT INTO environments(project_id, name) VALUES ('${projectId}', 'prod');
  `);
});

afterAll(() => pg.close());

it('extends the original API key constraint without rewriting grants or key hashes', async () => {
  const migration = await readFile(
    new URL('../../../../packages/db/migrations/002-cli-key-types.sql', import.meta.url), 'utf8'
  );
  await pg.exec('BEGIN');
  try {
    // Run the upgrade against the previous constraints in the in-memory database.
    await pg.exec(`
      ALTER TABLE api_keys DROP CONSTRAINT api_keys_cli_project_scope,
        DROP CONSTRAINT api_keys_key_type_check,
        ADD CONSTRAINT api_keys_key_type_check CHECK (key_type IN ('publishable', 'secret'));
      INSERT INTO api_keys(project_id, name, key_type, key_prefix, key_hash)
      SELECT id, 'local', kind, 'sample', kind FROM projects
      CROSS JOIN (VALUES ('secret'), ('publishable')) AS fixture(kind);
    `);
    const previous = (await pg.query('SELECT * FROM api_keys ORDER BY id')).rows;
    await pg.exec(migration);
    await pg.exec(migration);
    expect((await pg.query('SELECT * FROM api_keys ORDER BY id')).rows).toEqual(previous);
    const insert = (type: string, scoped: boolean) => pg.query(`
      INSERT INTO api_keys(project_id, environment_id, name, key_type, key_prefix, key_hash)
      SELECT project_id, CASE WHEN $1 THEN id ELSE NULL END, 'local', $2, 'sample', $3 FROM environments
    `, [scoped, type, crypto.randomUUID()]);
    for (const type of ['cli_read', 'cli_write']) await insert(type, false);
    for (const type of ['cli_read', 'cli_write', 'unknown']) {
      await pg.exec('SAVEPOINT invalid_key');
      await expect(insert(type, type !== 'unknown')).rejects.toMatchObject({ code: '23514' });
      await pg.exec('ROLLBACK TO SAVEPOINT invalid_key');
    }
  } finally {
    await pg.exec('ROLLBACK');
  }
});

it('syncs real CLI files through Hono, dashboard edits and the PostgreSQL schema', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lingopulse-sync-'));
  try {
    const secret = await issueSecret();
    const cli = (...args: string[]) => run(args, directory, { LINGOPULSE_SECRET_KEY: secret }, request);
    expect(await cli('init', '--project-id', projectId)).toMatchObject({ code: 0 });
    expect(await readFile(join(directory, 'lingopulse.config.json'), 'utf8')).not.toContain(secret);
    const sourceDir = join(directory, 'locales', 'ko');
    await mkdir(sourceDir, { recursive: true });
    await writeFile(join(sourceDir, 'common.json'), JSON.stringify({ home: { hello: hello.value } }));
    expect(await cli('push', '--locale', 'ko', '--dry-run')).toMatchObject({ code: 0, counts: { add: 1 } });
    expect(await messages()).toEqual([]);
    expect(await cli('push', '--locale', 'ko')).toMatchObject({ code: 0, counts: { add: 1 } });
    const translation = 'Hi {name}';
    const edit = await app.request(base + '/strings', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${env.ADMIN_BOOTSTRAP_TOKEN}` },
      body: JSON.stringify({ namespace: 'common', key: hello.key, translations: { en: translation } }),
    }, env);
    expect(edit.status).toBe(200);
    expect(await cli('pull', '--locale', 'en', '--check')).toMatchObject({ code: 2 });
    expect(await cli('pull', '--locale', 'en')).toMatchObject({ code: 0, counts: { add: 1 } });
    const output = await readFile(join(directory, 'locales', 'en', 'common.json'), 'utf8');
    expect(JSON.parse(output)).toEqual({ home: { hello: translation } });
    expect(await cli('pull', '--check')).toMatchObject({ code: 0 });
    expect(await cli('push', '--check')).toMatchObject({ code: 0 });

    const next = { home: { hello: '반가워요 {name}' } };
    await writeFile(join(sourceDir, 'common.json'), JSON.stringify(next));
    expect(await cli('push')).toMatchObject({ code: 3, counts: { conflict: 1 } });
    expect(await cli('push', '--overwrite')).toMatchObject({ code: 0, counts: { update: 1 } });
    expect(await cli('pull', '--check')).toMatchObject({ code: 0 });

    // An archived key looks new to the CLI. The checked endpoint gets the last word.
    await pg.exec('UPDATE string_keys SET is_archived = true');
    const archived = await messages();
    expect(await cli('push', '--locale', 'ko', '--overwrite')).toMatchObject({
      code: 3, files: [{ status: 'failed' }], errors: [expect.stringContaining(hello.key)],
    });
    expect(await messages()).toEqual(archived);
    expect(env.BUNDLES.put).not.toHaveBeenCalled();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

describe('POST /projects/:projectId/import/checked', () => {
  it('accepts the CLI secret only for its own project and until revoked', async () => {
    const rawKey = await issueSecret();
    const other = crypto.randomUUID();
    await pg.query(
      "INSERT INTO projects(id, org_id, name, slug, delivery_key) SELECT $1, id, 'Other', 'other', 'other' FROM organizations",
      [other]
    );
    const submit = (id: string) => request(`/api/v1/projects/${id}/import/checked`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${rawKey}` },
      body: JSON.stringify({ locale: 'ko', namespace: 'common', changes: [hello] }),
    });
    expect((await submit(other)).status).toBe(401);
    expect((await submit(projectId)).status).toBe(200);
    await pg.exec('UPDATE api_keys SET revoked_at = now()');
    expect((await submit(projectId)).status).toBe(401);
    expect((await pg.query('SELECT project_id FROM namespaces')).rows).toEqual([{ project_id: projectId }]);
  });

  it('requires authentication and editor privileges', async () => {
    expect((await push([hello], 'ko', 'common', '')).status).toBe(401);
    const { token } = await signUserSession(
      { userId, name: 'Viewer', email: 'viewer@example.com' }, env.AUTH_SESSION_SECRET!
    );
    await pg.exec(`
      INSERT INTO org_members(org_id, user_id, email, role)
      SELECT id, '${userId}', 'viewer@example.com', 'viewer' FROM organizations;
    `);
    expect((await push([hello], 'ko', 'common', token)).status).toBe(403);
    expect(await messages()).toEqual([]);
    await pg.exec("UPDATE org_members SET role = 'editor'");
    expect((await push([hello], 'ko', 'common', token)).status).toBe(200);
    expect((await pg.query('SELECT updated_by FROM translations')).rows).toEqual([{ updated_by: userId }]);
  });

  it('validates every change and locale before creating a namespace', async () => {
    for (const changes of [
      [], [hello, hello], [{ key: 'a', value: 'missing expected' }],
      [hello, { ...hello, key: 'a.__proto__.b' }], [{ ...hello, key: 'a..b' }],
      [{ ...hello, value: '\u0000' }], [{ ...hello, value: false }],
    ]) {
      expect((await push(changes)).status).toBe(400);
    }
    expect((await push([hello], 'ja')).status).toBe(400);
    expect((await push([hello], 'ko', '../escape')).status).toBe(400);
    expect((await push([hello], 'en')).status).toBe(422);
    expect((await pg.query('SELECT id FROM namespaces')).rows).toEqual([]);
  });

  it('updates only changed drafts, preserves empty strings and increments versions', async () => {
    const empty = { key: 'empty', value: '', expected: null };
    expect(await (await push([hello, empty])).json()).toEqual({ ok: true, created: 2, updated: 0 });
    await pg.exec("UPDATE translations SET status = 'approved'");
    const next = { ...hello, expected: hello.value, value: '{user}{user|이/가} 접속' };
    const res = await push([next, { ...empty, expected: '' }, { ...hello, key: 'buy' }]);
    expect(await res.json()).toEqual({ ok: true, created: 1, updated: 1 });
    expect(await messages()).toEqual([
      expect.objectContaining({ key: 'buy', status: 'draft', version: 1 }),
      expect.objectContaining({ key: 'empty', value: '', status: 'approved', version: 1 }),
      expect.objectContaining({ key: hello.key, value: next.value, status: 'draft', version: 2, placeholders: ['user'] }),
    ]);
    expect(env.BUNDLES.put).not.toHaveBeenCalled();
    expect((await pg.query('SELECT id FROM releases')).rows).toEqual([]);
  });

  it('rejects the entire file on archived keys or stale values without exposing values', async () => {
    await push([hello, { ...hello, key: 'old' }]);
    await pg.exec("UPDATE string_keys SET is_archived = true WHERE key = 'old'");
    const before = await messages();
    const res = await push([
      { ...hello, key: 'new' },
      { ...hello, expected: 'stale', value: 'attempted edit' },
      { ...hello, key: 'old', expected: hello.value },
    ]);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      ok: false, error: expect.any(String), conflicts: [hello.key, 'old'],
    });
    expect(await messages()).toEqual(before);
  });

  it('accepts only one of two competing creates or edits', async () => {
    const race = async (expected: string | null, choices: string[]) => {
      const responses = await Promise.all(choices.map((value) =>
        push([{ key: 'same', expected, value }])
      ));
      expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
      return choices[responses.findIndex((r) => r.status === 200)]!;
    };
    const original = await race(null, ['a', 'b']);
    const winner = await race(original, ['c', 'd']);
    expect(await messages()).toEqual([expect.objectContaining({ value: winner, version: 2 })]);
  });

  it('rolls back a file when a concurrent insert causes a unique violation', async () => {
    // PGlite uses one connection. Create the competing row after the statement
    // takes its snapshot, immediately before its INSERT checks uniqueness.
    await pg.exec(`
      CREATE FUNCTION compete() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO translations(string_key_id, locale, value)
        VALUES (NEW.string_key_id, NEW.locale, 'other editor');
        RETURN NEW;
      END $$;
      CREATE TRIGGER compete BEFORE INSERT ON translations FOR EACH ROW
      WHEN (NEW.value = 'race') EXECUTE FUNCTION compete();
    `);
    try {
      const res = await push([hello, { key: 'z', expected: null, value: 'race' }]);
      expect(res.status).toBe(409);
      expect((await pg.query('SELECT id FROM namespaces')).rows).toEqual([]);
      expect(await messages()).toEqual([]);
    } finally {
      await pg.exec('DROP TRIGGER compete ON translations; DROP FUNCTION compete()');
    }
  });

  it.each(placeholderCases)('checks the shared QA case %s and %s', async (source, target, missing) => {
    expect((await push([{ ...hello, value: source }])).status).toBe(200);
    const result = await push([{ ...hello, value: target }], 'en');
    expect(result.status).toBe(missing.length ? 422 : 200);
    if (missing.length) expect(await result.json()).toMatchObject({ keys: [hello.key] });
  });

  it('validates i18next variables against the source even with legacy metadata', async () => {
    const price = { key: 'price', value: '{{price}}', expected: null };
    const greeting = { key: 'greeting', value: '{{- user.name}}', expected: null };
    expect((await push([price, greeting])).status).toBe(200);
    await pg.exec(`UPDATE string_keys SET placeholders = CASE key
      WHEN 'price' THEN '["price"]'::jsonb ELSE '[]'::jsonb END`);
    const before = await messages();
    const amount = { ...price, value: 'Total {{ price, number }}' };
    const name = { ...greeting, value: 'Hi {{ user.name }}' };

    for (const [changes, key] of [
      [[amount, { ...name, value: 'Hi {{user.id}}' }], greeting.key],
      [[{ ...amount, value: 'Total {price}' }, name], price.key],
    ] as const) {
      const response = await push([...changes], 'en');
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({ keys: [key] });
      expect(await messages()).toEqual(before);
    }
    expect(await (await push([amount, name], 'en')).json()).toEqual({ ok: true, created: 2, updated: 0 });
  });

  it('keeps additional explicit requirements and both syntaxes of the same name', async () => {
    await push([{ ...hello, value: '{{name}} {name}' }]);
    await pg.exec(`UPDATE string_keys SET placeholders = '["name","extra"]'`);
    for (const value of ['{{name}} {extra}', '{name} {extra}', '{{ name }} {name}']) {
      expect((await push([{ ...hello, value }], 'en')).status).toBe(422);
    }
    expect((await push([{ ...hello, value: '{{ name }} {name} {extra}' }], 'en')).status).toBe(200);
  });

  it.each([
    "UPDATE translations SET value = '안녕 {{name}}' WHERE locale = 'ko'",
    `UPDATE string_keys SET placeholders = '["name","extra"]'`,
    "UPDATE projects SET default_locale = 'en'",
  ])('rejects a stale QA snapshot on %s', async (mutation) => {
    await push([hello]);
    // Simulate another editor committing between the batch read and the locked write.
    const query = pg.query.bind(pg);
    vi.spyOn(pg, 'query').mockImplementationOnce(async (...args) => {
      const snapshot = await query(...args);
      await pg.exec(mutation);
      return snapshot;
    });
    const response = await push([{ ...hello, value: 'Hello {name}' }], 'en');
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ conflicts: [hello.key] });
    expect((await pg.query("SELECT id FROM translations WHERE locale = 'en'")).rows).toEqual([]);
  });

  it('checks target placeholders and retains release validation after a source edit', async () => {
    await push([hello]);
    expect((await push([{ ...hello, value: 'Hello' }], 'en')).status).toBe(422);
    expect((await push([{ ...hello, value: 'Hello {{name}}' }], 'en')).status).toBe(422);
    expect((await push([{ ...hello, value: 'Hello {name}' }], 'en')).status).toBe(200);
    await push([{ ...hello, expected: hello.value, value: '안녕 {user}' }]);
    const review = await app.request(base + '/releases/diff?env=prod', {
      headers: { Authorization: `Bearer ${env.ADMIN_BOOTSTRAP_TOKEN}` },
    }, env);
    expect(review.status).toBe(200);
    const { reviewToken } = await review.json() as { reviewToken: string };
    const release = await post('/releases', { env: 'prod', reviewToken });
    expect(release.status).toBe(422);
    expect(await release.json()).toMatchObject({
      details: [{ key: 'common:home.hello', locale: 'en', missing: ['user'] }],
    });
    expect(env.BUNDLES.put).not.toHaveBeenCalled();
  });
});
