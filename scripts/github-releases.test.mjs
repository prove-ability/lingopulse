import { afterEach, expect, it, vi } from 'vitest';
import { candidates, sync } from './github-releases.mjs';

afterEach(() => vi.unstubAllGlobals());

const head = 'a'.repeat(40);
const sdk = 'b'.repeat(40);
const cli = 'c'.repeat(40);
const fix = 'd'.repeat(40);
const historical = candidates(() => '');

function fixture(backfill = false) {
  const releases = historical.filter(r => !backfill || r.tag === 'v0.2.0')
    .map(r => ({ tag_name: r.tag, body: 'Original notes' }));
  const tags = new Map(historical.map(r => [r.tag, r.sha]));
  const remoteTags = new Map(tags);
  const posts = [];
  const changes = { sdk: [], cli: [] };
  const versions = {};
  const times = new Map();
  const registry = {};
  const red = new Set();
  function add(commit, track, version, published = true) {
    versions[commit] = version;
    changes[track].push(commit);
    const date = new Date(times.size * 10000).toISOString();
    times.set(date, commit);
    for (const pkg of track === 'cli' ? ['cli'] : ['core', 'react', 'i18next-adapter']) {
      const meta = registry[pkg] ??= { versions: {}, time: {} };
      if (published) {
        meta.versions[version] = { name: `@lingopulse/${pkg}`, version, dist: { integrity: 'sha512-ok' } };
        meta.time[version] = date;
      }
    }
  }
  for (const r of historical) add(r.sha, r.track, r.version);
  changes.sdk = [];
  changes.cli = [];

  const run = (command, ...args) => {
    if (command === 'tag') return [...tags.keys()].join('\n');
    if (command === 'rev-parse') return args[0] === 'HEAD' ? head : tags.get(args[0].split('/')[2].split('^')[0]);
    if (command === 'rev-list') return Object.keys(versions).join('\n');
    if (command === 'show') return JSON.stringify({ version: versions[args[0].split(':')[0]] });
    if (command === 'log') {
      const track = args.at(-1).startsWith('packages/cli') ? 'cli' : 'sdk';
      if (args.includes('--reverse')) return changes[track].join('\n');
      const before = args.find(v => v.startsWith('--before='));
      if (before) return times.get(before.slice(9));
      return `${args.find(v => v.includes('..')).split('..')[1]} Improve ${track} (#10)`;
    }
    throw new Error(`Unexpected git command ${command}`);
  };

  const request = vi.fn(async (url, options) => {
    const { hostname, pathname, searchParams } = new URL(url);
    if (hostname === 'registry.npmjs.org') {
      expect(options.headers).toBeUndefined();
      return Response.json(registry[decodeURIComponent(pathname).split('/').at(-1)]);
    }
    if (pathname.endsWith('/ci.yml/runs')) {
      const sha = searchParams.get('head_sha');
      return Response.json({ workflow_runs: [{ head_sha: sha, conclusion: red.has(sha) ? 'failure' : 'success' }] });
    }
    if (pathname.includes('/commits/refs/tags/')) {
      return Response.json({ sha: remoteTags.get(pathname.split('/').at(-1)) });
    }
    if (pathname.endsWith('/releases') && options.method === 'GET') return Response.json(releases);
    if (pathname.endsWith('/releases') && options.method === 'POST') {
      const body = JSON.parse(options.body);
      posts.push(body);
      releases.push(body);
      if (body.target_commitish) tags.set(body.tag_name, body.target_commitish);
      return Response.json({ html_url: body.tag_name }, { status: 201 });
    }
    throw new Error(`Unexpected fetch ${url}`);
  });
  vi.stubGlobal('fetch', request);
  return { add, run, tags, remoteTags, releases, posts, red, registry };
}

it('previews pinned historical notes and never overwrites v0.2.0 or duplicates a release', async () => {
  const { run, posts, releases } = fixture(true);
  const preview = await sync({ run });
  expect(posts).toEqual([]);
  expect(preview.map(r => r.tag_name)).toEqual(['v0.1.0', 'v0.3.0']);
  expect(preview[0].make_latest).toBe('false');
  expect(preview[0].body).toContain('@lingopulse/react@0.1.0');
  expect(preview[1].body).toContain('@lingopulse/cli@0.3.0');
  expect(preview.every(r => !('target_commitish' in r))).toBe(true);
  await sync({ run, publish: true });
  expect(await sync({ run, publish: true })).toEqual([]);
  expect(posts).toEqual(preview);
  expect(releases[0].body).toBe('Original notes');
});

it('checks the live tag before publishing notes on an existing tag', async () => {
  const { run, remoteTags, posts } = fixture(true);
  remoteTags.set('v0.1.0', head);
  await expect(sync({ run, publish: true })).rejects.toThrow('Remote tag v0.1.0 changed');
  expect(posts.map(r => r.tag_name)).toEqual(['v0.3.0']);
});

it('separates SDK and CLI versions and compares each with its own previous release', async () => {
  const { run, add } = fixture();
  add(sdk, 'sdk', '0.4.0');
  add(cli, 'cli', '0.4.0');
  const result = await sync({ run, publish: true });
  expect(result.map(r => r.tag_name)).toEqual(['sdk-v0.4.0', 'cli-v0.4.0']);
  expect(result.map(r => r.target_commitish)).toEqual([sdk, cli]);
  expect(result[0].body).toContain('/compare/v0.2.0...sdk-v0.4.0');
  expect(result[0].body).toContain('@lingopulse/react@0.4.0');
  expect(result[1].body).toContain('/compare/v0.3.0...cli-v0.4.0');
  expect(result[1].body).toContain('Improve cli (#10)');
  expect(result[1].body).toContain('npm install --save-exact --save-dev @lingopulse/cli@0.4.0');
  expect(await sync({ run, publish: true })).toEqual([]);
});

it('waits for all SDK packages and a published CLI, even after a version bump', async () => {
  const { run, add, registry, posts } = fixture();
  add(sdk, 'sdk', '0.4.0');
  delete registry.react.versions['0.4.0'];
  add(cli, 'cli', '0.4.0', false);
  await sync({ run, publish: true });
  expect(posts).toEqual([]);
});

it('picks up multiple versions between runs and keeps prereleases off Latest', async () => {
  const { run, add } = fixture();
  add(cli, 'cli', '0.4.0-rc.1');
  add(fix, 'cli', '0.4.0');
  const result = await sync({ run });
  expect(result[0]).toMatchObject({ prerelease: true, make_latest: 'false' });
  expect(result[1].body).toContain('/compare/v0.3.0...cli-v0.4.0');
});

it('uses the package fix before npm publication when gitHead is absent', async () => {
  const { run, add } = fixture();
  add(cli, 'cli', '0.3.1');
  add(fix, 'cli', '0.3.1');
  expect((await sync({ run, publish: true }))[0].target_commitish).toBe(fix);
  expect(await sync({ run })).toEqual([]);
});

it('rejects an unrelated npm gitHead', async () => {
  const { run, add, registry } = fixture();
  add(cli, 'cli', '0.3.1');
  registry.cli.versions['0.3.1'].gitHead = 'f'.repeat(40);
  await expect(sync({ run })).rejects.toThrow('Unexpected commit');
});

it.each([head, cli])('requires successful CI on main and the source commit (%s)', async commit => {
  const { run, add, red, posts } = fixture();
  add(cli, 'cli', '0.3.1');
  red.add(commit);
  await expect(sync({ run, publish: true })).rejects.toThrow('Successful main CI required');
  expect(posts).toEqual([]);
});

it('keeps a conflicting SDK tag untouched while allowing an independent CLI release', async () => {
  const { run, add, tags, posts } = fixture();
  add(sdk, 'sdk', '0.4.0');
  add(cli, 'cli', '0.4.0');
  tags.set('sdk-v0.4.0', head);
  await expect(sync({ run, publish: true })).rejects.toThrow('points to another commit');
  expect(posts.map(r => r.tag_name)).toEqual(['cli-v0.4.0']);
});

it('leaves draft releases for manual review', async () => {
  const { run, releases, posts } = fixture();
  releases[2].draft = true;
  await expect(sync({ run, publish: true })).rejects.toThrow('Review existing release');
  expect(posts).toEqual([]);
});
