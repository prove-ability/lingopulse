import { expect, it, onTestFinished, vi } from 'vitest';
import { LingoPulseClient } from '../client.js';
import type { ActiveExperiment, MessageMap, TelemetryEvent } from '../types.js';

const exp = (a: MessageMap, b: MessageMap = a, id = 'cta'): ActiveExperiment => ({
  id, namespace: 'common', stringKey: 'title', trafficPercent: 100,
  variants: [{ key: 'A', weight: 1, messages: a }, { key: 'B', weight: 1, messages: b }],
});

async function load(locale: string, activeExperiments: ActiveExperiment[], source = 'Hello {name}') {
  const sent: TelemetryEvent[] = [];
  const client = new LingoPulseClient({
    project: 'test', publishableKey: 'demo', locale, seenSampleRate: 0,
    anonId: 'stable', applyMode: 'immediate',
    fallback: { en: { common: { title: source } }, ko: { common: { title: '안녕 {name}' } } },
    fetchImpl: vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).endsWith('/telemetry')) {
        sent.push(...JSON.parse(String(init?.body)).events);
        return Response.json({ ok: true });
      }
      return Response.json({
        schemaVersion: 1, project: 'test', env: 'prod', releaseVersion: 1,
        defaultLocale: 'ko', publishedAt: '2027-01-02T00:00:00Z', locales: {}, activeExperiments,
      });
    }),
  });
  onTestFinished(() => client.destroy());
  await client.load();
  return { client, sent };
}

it('keeps the regular translation and sends no experiment events outside a targeted locale', async () => {
  const { client, sent } = await load('en-US', [exp({ ko: '실험 {name}' })]);
  expect(client.resolve('title', { name: 'Alex' })).toEqual({ text: 'Hello Alex' });
  client.setLocale('fr');
  expect(client.resolve('title', { name: 'Alex' })).toEqual({ text: '안녕 Alex' });
  client.trackConversion('cta');
  await client.flush();
  expect(sent).toEqual([]);
});

it('drops stale assignments on language switches and deduplicates exposure per session and locale', async () => {
  const messages = { en: 'Join {name}', ko: '가입 {name}' };
  const { client, sent } = await load('ko-KR', [exp(messages)]);
  const first = client.resolve('title');
  expect(first.text).toBe(messages.ko);
  client.trackConversion('cta');
  client.setLocale('ja');
  client.trackConversion('cta');
  expect(client.resolve('title').experimentId).toBeUndefined();
  client.setLocale('en_US');
  expect(client.resolve('title')).toEqual({ ...first, text: messages.en });
  client.trackConversion('cta');
  client.setLocale('ko-KR');
  expect(client.resolve('title')).toEqual(first);
  await client.flush();
  expect(sent.map(e => [e.type, e.locale])).toEqual([
    ['experiment_exposure', 'ko-KR'], ['experiment_conversion', 'ko-KR'],
    ['experiment_exposure', 'en-US'], ['experiment_conversion', 'en-US'],
  ]);
});

it.each([
  ['zh-TW', 'zh-Hant', '繁體'], ['zh-HK', 'zh_hant', '繁體'], ['zh-CN', 'zh-Hans', '简体'],
  ['en-GB', 'EN', 'English'], ['es-MX', 'es', 'Español'],
])('supports %s via the existing regional chain without default language enrollment', async (locale, matched, label) => {
  const { client } = await load(locale, [exp({ ko: '기본 {name}' }), exp({ [matched]: label + ' {name}' }, undefined, 'regional')]);
  expect(client.resolve('title', { name: 'Kim' })).toMatchObject({ text: label + ' Kim', experimentId: 'regional' });
});

it.each([
  ['Hello {name}', 'Join'],
  ['Hello {name}', 'Join {{name}}'],
  ['Hello {name}', 'Join {name|은/는}'],
  ['Hello {{account.name}}', 'Hello {account}'],
  ['Hello {{price, number}}', 'Hello {price}'],
  ['Hello {name}', '  '],
])('avoids enrolling in legacy experiments with unsafe copy (%s, %s)', async (source, text) => {
  const { client, sent } = await load('en', [exp({ en: text })], source);
  expect(client.resolve('title')).toEqual({ text: source });
  client.trackConversion('cta');
  await client.flush();
  expect(sent).toEqual([]);
});

it('does not condition language eligibility on a visitor’s random bucket', async () => {
  const { client, sent } = await load('en', [exp({ en: 'Try {name}' }, { ko: '시도 {name}' })]);
  expect(client.resolve('title')).toEqual({ text: 'Hello {name}' });
  await client.flush();
  expect(sent).toEqual([]);
});

it('accepts a formatter change for the same i18next variable', async () => {
  const { client } = await load('en', [exp({ en: 'Now {{price, currency}}' })], 'Price {{price, number}}');
  expect(client.resolve('title').experimentId).toBe('cta');
});

it('rechecks variables when a local edit introduces a new requirement', async () => {
  const { client, sent } = await load('en', [exp({ en: 'Offer for {name}' })]);
  expect(client.resolve('title').experimentId).toBe('cta');
  client.setLocalOverride('common', 'title', 'Offer for {name} in {city}');
  expect(client.resolve('title', { name: 'Sue', city: 'London' })).toEqual({ text: 'Offer for Sue in London' });
  client.trackConversion('cta');
  await client.flush();
  expect(sent.map(event => event.type)).toEqual(['experiment_exposure']);
});
