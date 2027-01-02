import { expect, it } from 'vitest';
import { placeholderCases } from '../../../../tests/placeholder-cases.js';
import { bootstrap, pg, put, request } from './releaseFixture.js';

const a = { ko: '안녕 {name}', en: 'Hi {name}' };
const b = { ko: '반가워 {name}', en: 'Welcome {name}' };
const variants = (first: unknown, second: unknown) => [
  { variantKey: 'control', isControl: true, weight: 50, messages: first },
  { variantKey: 'treatment', isControl: false, weight: 50, messages: second },
];
const staging = { env: 'staging' };

async function setup(translations: Record<string, string> = a) {
  const project = await bootstrap('copy');
  const base = '/projects/' + project.id;
  const edit = async (values: Record<string, string>) => {
    const res = await request(base + '/strings', { key: 'title', translations: values }, undefined, 'PUT');
    expect(res.status).toBe(200);
    return (await res.json() as { id: string }).id;
  };
  const stringKeyId = await edit(translations);
  const input = { ...staging, name: 'CTA', stringKeyId, variants: variants(a, b) };
  const create = (body = input) => request(base + '/experiments', body);
  const start = async () => {
    const created = await create();
    expect(created.status).toBe(201);
    const id = (await created.json() as { experiment: { id: string } }).experiment.id;
    const path = base + '/experiments/' + id;
    const status = (value = 'running') => request(path + '/status', { status: value }, undefined, 'PATCH');
    const promote = () => request(path + '/promote', { variantKey: 'treatment' });
    return { id, status, promote };
  };
  return { input, base, edit, create, start };
}

async function blocked(res: Response, issue: object) {
  expect(res.status).toBe(422);
  expect(await res.json()).toMatchObject({
    ok: false, details: { code: 'EXPERIMENT_QA_FAILED', issues: expect.arrayContaining([
      expect.objectContaining({ key: 'common:title', ...issue }),
    ]) },
  });
}

it('checks every variant and locale using the same source-aware cases as checked import', async () => {
  const { input, edit, create } = await setup();
  for (const [source, target, missing] of placeholderCases) {
    await edit({ ko: source });
    const response = await create({ ...input, variants: variants({ en: source }, { en: target }) });
    if (missing.length) {
      await blocked(response, { variantKey: 'treatment', locale: 'en', reason: 'missing_placeholders', missing });
    } else {
      expect(response.status).toBe(201);
    }
  }
  await blocked(await create({ ...input, variants: variants({ ko: 'Missing' }, { ko: '{count}' }) }),
    { variantKey: 'control', locale: 'ko', missing: ['count'] });
});

it('requires a current, in-project source and the same supported non-empty locales without partial inserts', async () => {
  const { input, create, base } = await setup({ en: a.en });
  await blocked(await create(), { reason: 'missing_source' });
  await request(base + '/strings', { key: 'title', translations: { ko: ' ' } }, undefined, 'PUT');
  await blocked(await create(), { reason: 'missing_source' });
  const other = await bootstrap('other');
  const res = await request('/projects/' + other.id + '/experiments', input);
  expect(res.status).toBe(404);
  await request(base + '/strings', { key: 'title', translations: a }, undefined, 'PUT');
  for (const [messages, reason] of [
    [{ ko: a.ko }, 'missing_locale'], [{ ko: a.ko, en: b.en, ja: b.en }, 'invalid_locale'],
    [{ ko: a.ko, en: ' ' }, 'empty_message'], [{}, 'invalid_variant'], [null, 'invalid_variant'],
    [{ ko: a.ko, en: 3 }, 'invalid_variant'],
  ] as const) {
    await blocked(await create({ ...input, variants: variants(a, messages) }), { reason, variantKey: 'treatment' });
  }
  const duplicate = variants(a, b);
  duplicate[1]!.variantKey = ' control ';
  await blocked(await create({ ...input, variants: duplicate }), { reason: 'invalid_variant' });
  expect((await pg.query('SELECT id FROM experiments')).rows).toEqual([]);
  expect((await create({ ...input, variants: variants({ en: a.en }, { en: b.en }) })).status).toBe(201);
});

it('rechecks source changes on start, publish, and promotion, and permits pausing a broken experiment', async () => {
  const { start, edit, base } = await setup();
  const { id, status, promote } = await start();
  const issue = { experimentId: id, reason: 'missing_placeholders', missing: ['{{user.name}}'] };
  const changed = { ko: '안녕하세요 {{user.name}}', en: 'Welcome {{user.name}}' };
  await edit(changed);
  await blocked(await status(), issue);
  await edit(a);
  expect((await status()).status).toBe(200);
  await edit(changed);
  await blocked(await request(base + '/releases', staging), issue);
  await blocked(await promote(), issue);
  expect(put).not.toHaveBeenCalled();
  expect((await pg.query('SELECT status, winning_variant_key FROM experiments')).rows).toEqual([
    { status: 'running', winning_variant_key: null },
  ]);
  expect((await pg.query('SELECT value FROM translations ORDER BY locale')).rows).toEqual([
    { value: changed.en }, { value: changed.ko },
  ]);
  expect((await status('paused')).status).toBe(200);
  expect((await request(base + '/releases', staging)).status).toBe(201);
});

it('shows the exact experiment payload for review and promotes localized copy with updated versions', async () => {
  const { start, base } = await setup();
  const { status, promote } = await start();
  expect((await status()).status).toBe(200);
  const preview = await (await request(base + '/releases/diff?env=staging')).json() as {
    reviewToken: string; experiments: unknown[];
  };
  const published = await request(base + '/releases', { ...staging, reviewToken: preview.reviewToken });
  expect(published.status).toBe(201);
  expect(preview.experiments).toMatchObject([{ namespace: 'common', stringKey: 'title', variants: [
    { key: 'control', messages: a }, { key: 'treatment', messages: b },
  ] }]);
  expect(await published.json()).toMatchObject({ manifest: { activeExperiments: preview.experiments } });
  expect((await promote()).status).toBe(200);
  expect((await pg.query('SELECT value, version FROM translations ORDER BY locale')).rows)
    .toEqual([{ value: b.en, version: 2 }, { value: b.ko, version: 2 }]);
});

it('allows targeting a language with no translation yet and promotes only the tested language', async () => {
  const { create, input, base } = await setup({ ko: a.ko });
  const res = await create({ ...input, variants: variants({ en: a.en }, { en: b.en }) });
  expect(res.status).toBe(201);
  const { experiment } = await res.json() as { experiment: { id: string } };
  expect((await request(base + '/experiments/' + experiment.id + '/promote', { variantKey: 'treatment' })).status).toBe(200);
  expect((await pg.query('SELECT value, version FROM translations ORDER BY locale')).rows)
    .toEqual([{ value: b.en, version: 1 }, { value: a.ko, version: 1 }]);
});
