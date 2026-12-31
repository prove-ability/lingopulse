import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { run, formatReport, help } from './cli.js';
import { configFile, save } from './files.js';
import type { Change } from './api.js';

const id = '11111111-2222-4333-8444-555555555555';
const secret = 'sk_test_fixture';
const env = { LINGOPULSE_SECRET_KEY: secret, LINGOPULSE_PROJECT_ID: id };
let root: string;
let remote: Record<string, Record<string, string>>;
const writes: { locale: string; changes: Change[] }[] = [];

const api = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  const locale = url.searchParams.get('locale')!;
  const namespace = 'common';
  const ok = (data: object) => Response.json({ ok: true, ...data });
  if (url.pathname.endsWith('/overview')) {
    return ok({
      project: { id, supportedLocales: ['en', 'ko'], defaultLocale: 'ko' },
      namespaces: [{ name: namespace }],
    });
  }
  if (url.pathname.endsWith('/export')) {
    return ok({ namespace, locale, format: 'flat', messages: remote[locale] });
  }
  if (url.pathname.endsWith('/strings')) {
    const keys = new Set(Object.values(remote).flatMap((m) => Object.keys(m)));
    return ok({ items: Array.from(keys, (key) => ({
      key, namespace, placeholders: [],
      translations: Object.fromEntries(Object.entries(remote).filter(([, m]) => Object.hasOwn(m, key))
        .map(([loc, m]) => [loc, { value: m[key] }])),
    })) });
  }
  if (url.pathname.endsWith('/import/checked')) {
    const body = JSON.parse(String(init?.body));
    writes.push(body);
    const changes: Change[] = body.changes;
    for (const change of changes) remote[body.locale]![change.key] = change.value;
    const created = changes.filter((change) => change.expected === null).length;
    return ok({ created, updated: changes.length - created });
  }
  throw Error('Unexpected route');
});
const execute = (...args: string[]) => run(args, root, env, api);
const file = (locale: string) => join(root, 'locales', locale, 'common.json');
async function put(locale: string, value: string) {
  await mkdir(join(root, 'locales', locale), { recursive: true });
  await writeFile(file(locale), value);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'lingopulse-'));
  remote = { ko: {}, en: {} };
  writes.length = 0;
  expect((await execute('init')).code).toBe(0);
});

afterEach(async () => { await rm(root, { recursive: true, force: true }); });

it('creates a secret-free config and refuses existing files or publishable keys', async () => {
  const cfg = await readFile(join(root, configFile), 'utf8');
  expect(cfg).not.toContain(secret);
  expect(JSON.parse(cfg)).toMatchObject({ projectId: id, format: 'nested' });
  expect(api).toHaveBeenCalledWith('https://lingopulse-api.proveailab.dev/api/v1/projects/' + id + '/overview',
    expect.objectContaining({ redirect: 'error', headers: { Authorization: 'Bearer ' + secret } }));
  expect((await execute('init', '--dir', 'bad')).code).toBe(1);
  const res = await run(['pull'], root, { LINGOPULSE_SECRET_KEY: 'pk_fake' }, api);
  expect(res.code).toBe(1);
  expect(res.errors[0]).toContain('CLI read key');
  expect(api).toHaveBeenCalledTimes(1);
});

it('guides a read-only job through preview, denied upload and a verified write', async () => {
  expect(help).toContain('LINGOPULSE_SECRET_KEY');
  expect(help).toContain('CLI read key');
  expect(help).toContain('CLI write key');
  const read = { LINGOPULSE_SECRET_KEY: 'sk_cli_read_fixture' };
  const write = { LINGOPULSE_SECRET_KEY: 'sk_cli_write_fixture' };
  const request = (url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'POST' && new Headers(init.headers).get('Authorization') === 'Bearer ' + read.LINGOPULSE_SECRET_KEY) {
      return Promise.resolve(Response.json({}, { status: 403 }));
    }
    return api(url, init);
  };
  const push = ['push', '--locale', 'ko', '--namespace', 'common'];
  await put('ko', '{"checkout":{"pay":"결제하기"}}');
  const preview = await run([...push, '--dry-run', '--json'], root, read, request);
  expect(preview).toMatchObject({ code: 0, counts: { add: 1, conflict: 0 } });
  const denied = await run(push, root, read, request);
  expect(denied.code).toBe(1);
  expect(denied.errors[0]).toContain('CLI write key');
  expect(writes).toHaveLength(0);
  const applied = await run(push, root, write, request);
  expect(applied).toMatchObject({ code: 0, files: [{ status: 'applied' }] });
  expect((await run([...push, '--check'], root, read, request)).code).toBe(0);
  expect(writes).toHaveLength(1);
});

it('distinguishes invalid credentials from missing upload access without printing the key', async () => {
  const result = await run(['pull'], root, env, async () => Response.json({}, { status: 401 }));
  expect(result.errors[0]).toContain('project UUID');
  expect(result.errors[0]).not.toContain('CLI write');
  expect(JSON.stringify(result)).not.toContain(secret);
});

it('plans, checks, merges without deletion and never reformats an unchanged file', async () => {
  remote.en = { 'checkout.pay': 'Private value', blank: '' };
  await put('en', '{"own":"local"}');
  const preview = await execute('pull', '--dry-run');
  expect(preview.code).toBe(0);
  expect(preview.counts).toEqual({ add: 2, update: 0, conflict: 0, kept: 1 });
  expect(formatReport(preview)).toContain('checkout.pay');
  expect(JSON.stringify(preview)).not.toContain('Private value');
  expect((await execute('pull', '--check')).code).toBe(2);
  expect(await readFile(file('en'), 'utf8')).toBe('{"own":"local"}');
  expect((await execute('pull')).code).toBe(0);
  await expect(readFile(file('ko'))).rejects.toHaveProperty('code', 'ENOENT');
  const output = await readFile(file('en'), 'utf8');
  expect(JSON.parse(output)).toEqual({ checkout: { pay: 'Private value' }, own: 'local', blank: '' });
  expect(output.endsWith('\n')).toBe(true);
  const compact = JSON.stringify(JSON.parse(output));
  await put('en', compact);
  expect((await execute('pull', '--check')).code).toBe(0);
  expect((await execute('pull')).code).toBe(0);
  expect(await readFile(file('en'), 'utf8')).toBe(compact);
});

it('preflights every file before writing and requires explicit overwrite for changed values', async () => {
  remote.ko = { fresh: 'new' };
  remote.en = { old: 'new' };
  await put('en', '{"old":"edited"}');
  expect((await execute('pull')).code).toBe(3);
  await expect(readFile(file('ko'))).rejects.toHaveProperty('code', 'ENOENT');
  expect((await execute('pull', '--overwrite', '--locale', 'en')).code).toBe(0);
  expect(JSON.parse(await readFile(file('en'), 'utf8'))).toEqual({ old: 'new' });
  await expect(save(root, 'locales/en/common.json', 'stale', 'bad')).rejects.toHaveProperty('code', 3);
});

it('uploads changed keys only, default locale first, then becomes a no-op', async () => {
  remote.ko = { same: 's', untouched: 'u', old: 'o' };
  await put('ko', '{"same":"s","old":"next","new":"{name}{name|이/가}"}');
  await put('en', '{"new":"Welcome {name}"}');
  expect((await execute('push', '--check')).code).toBe(2);
  expect((await execute('push')).code).toBe(3);
  expect((await execute('push', '--dry-run')).code).toBe(0);
  expect(writes).toHaveLength(0);
  expect((await execute('push', '--overwrite')).code).toBe(0);
  expect(writes.map((w) => w.locale)).toEqual(['ko', 'en']);
  expect(writes[0]!.changes).toEqual([
    { key: 'new', expected: null, value: '{name}{name|이/가}' },
    { key: 'old', expected: 'o', value: 'next' },
  ]);
  expect((await execute('push')).code).toBe(0);
  expect(writes).toHaveLength(2);
});

it('checks omitted languages and refuses missing files, source keys and placeholders', async () => {
  await put('en', '{"pay":"pay now"}');
  expect((await execute('push', '--locale', 'en')).code).toBe(1);
  expect((await execute('push')).code).toBe(1);
  remote.en = { pay: 'pay now' };
  remote.ko = { pay: '결제' };
  await put('ko', '{"pay":"{name} 결제"}');
  const failed = await execute('push', '--locale', 'ko', '--overwrite');
  expect(failed.code).toBe(1);
  expect(failed.errors[0]).toContain('[en] missing placeholders: name');
  expect(writes).toHaveLength(0);
});

it.each([
  ['Hello {{user.name}}', 'Hello', 1],
  ['Hi {{name}}', 'Hello {name}', 1],
  ['Hello {name}', '{name|이/가}', 1],
  ['{{price, number}}', '{{ price }}', 0],
  ['{{price}}', '{{price, number}}', 1], // server release gate still requires the original syntax
  ['{count} files', '{count|one:# item/other:# items}', 0],
] as const)('checks placeholder syntax for %s and %s', async (source, target, code) => {
  remote.ko = { greeting: source };
  await put('en', JSON.stringify({ greeting: target }));
  expect((await execute('push', '--locale', 'en', '--dry-run')).code).toBe(code);
  expect(writes).toHaveLength(0);
});

it('retains flat dotted keys and rejects lossy nested conversion', async () => {
  remote.ko = { a: 'a', 'a.b': 'b' };
  expect((await execute('pull')).code).toBe(1);
  const path = join(root, configFile);
  const cfg = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(path, JSON.stringify({ ...cfg, format: 'flat' }));
  expect((await execute('pull')).code).toBe(0);
  expect(JSON.parse(await readFile(file('ko'), 'utf8'))).toEqual(remote.ko);
});

it.each(['{"k":"v","k":"w"}', '{"k":false}', '{"k":[]}', '{"k":null}', '{"k":4}', '[]',
  '{"constructor":{"x":"x"}}', '{"a.b":"x","a":{"b":"z"}}', '{"k":{}}', '{'])(
  'rejects unsafe or lossy input %s', async (invalid) => {
    await put('ko', invalid);
    expect((await execute('push', '--locale', 'ko')).code).toBe(1);
    expect(writes).toHaveLength(0);
  });

it('rejects path traversal, config collisions, symlinks and conflicting flags', async () => {
  const path = join(root, configFile);
  const cfg = JSON.parse(await readFile(path, 'utf8'));
  expect((await execute('pull', '--check', '--dry-run')).code).toBe(1);
  expect((await execute('pull', '--locale', 'ko', '--locale', 'en')).code).toBe(1);
  expect((await execute('push', '--namespace', 'missing')).code).toBe(1);
  await mkdir(join(root, 'other'));
  await symlink(join(root, 'other'), join(root, 'locales'), 'junction');
  expect((await execute('pull')).code).toBe(1);
  for (const changes of [{ path: '../{locale}/{namespace}.json' }, { namespaces: ['foo', 'Foo'] },
    { locales: ['lingopulse'], namespaces: ['config'], path: '{locale}.{namespace}.json' }]) {
    await writeFile(path, JSON.stringify({ ...cfg, ...changes }));
    expect((await execute('pull')).code).toBe(1);
  }
});

it('stops on 409, does not replay or downgrade and reports partial success', async () => {
  await put('ko', '{"x":"원본"}');
  await put('en', '{"x":"copy"}');
  const intercepted = vi.fn((url: RequestInfo | URL, init?: RequestInit) =>
    init?.method === 'POST' && JSON.parse(String(init.body)).locale === 'en'
      ? Promise.resolve(Response.json({ conflicts: ['x'], error: secret }, { status: 409 }))
      : api(url, init));
  const result = await run(['push'], root, env, intercepted);
  expect(result.code).toBe(3);
  expect(result.files.map((f) => f.status)).toEqual(['applied', 'failed']);
  expect(JSON.stringify(result)).not.toContain(secret);
  expect(intercepted.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(2);
});

it('reconciles a lost acknowledgement with a read, never a second write', async () => {
  await put('ko', '{"x":"saved"}');
  const result = await run(['push', '--locale', 'ko'], root, env, async (url, init) => {
    const response = await api(url, init);
    if (init?.method === 'POST') throw Error(secret);
    return response;
  });
  expect(result.code).toBe(0);
  expect(writes).toHaveLength(1);
  expect(JSON.stringify(result)).not.toContain(secret);
});
