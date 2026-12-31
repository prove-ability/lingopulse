import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const repo = 'prove-ability/lingopulse';
const web = `https://github.com/${repo}`;
const baseline = 'e3d8b3e3bb5c7a4548f2661d08221d3a3e2435e1';
const packages = { sdk: ['core', 'react', 'i18next-adapter'], cli: ['cli'] };
const initial = [
  { track: 'sdk', version: '0.1.0', tag: 'v0.1.0', sha: 'ae1a1cd432da5d63acee3420670d151d9ed92c29',
    title: 'v0.1.0 — First LingoPulse SDKs for JavaScript, React and i18next' },
  { track: 'sdk', version: '0.2.0', tag: 'v0.2.0', sha: 'd98e6e97a8ae149fffaadc992921e5f5fe1293ff' },
  { track: 'cli', version: '0.3.0', tag: 'v0.3.0', sha: '730764361b95a03cd84e0b77a50aff193cb85b9b',
    title: 'v0.3.0 — LingoPulse CLI for local JSON sync and CI checks' },
];

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

// Walk version changes, not just HEAD. Multiple npm publishes can land between two runs.
export function candidates(run = git) {
  const result = [...initial];
  const seen = new Set(initial.map(r => `${r.track}-v${r.version}`));
  for (const [track, names] of Object.entries(packages)) {
    const paths = names.map(name => `packages/${name}/package.json`);
    const changes = run('log', '--first-parent', '--reverse', '--format=%H', `${baseline}..HEAD`, '--', ...paths);
    for (const sha of changes.split('\n').filter(Boolean)) {
      const versions = paths.map(path => JSON.parse(run('show', `${sha}:${path}`)).version);
      if (new Set(versions).size !== 1) continue; // SDKs ship together.
      const version = versions[0];
      if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/.test(version)) {
        throw new Error(`Invalid ${track} version at ${sha}`);
      }
      const tag = `${track}-v${version}`;
      if (seen.has(tag)) continue;
      seen.add(tag);
      result.push({ track, version, tag, sha });
    }
  }
  return result;
}

export function notesFor(release, previous, run = git) {
  const { track, version, sha, title, tag } = release;
  if (title) {
    return readFileSync(new URL(`../docs/releases/${tag}.md`, import.meta.url), 'utf8').trim();
  }
  const names = packages[track];
  const links = names.map(name => `[\`@lingopulse/${name}@${version}\`](https://www.npmjs.com/package/@lingopulse/${name}/v/${version})`);
  const log = run('log', '--first-parent', '--format=%H %s', '-n', '50',
    `${previous.sha}..${sha}`, '--', ...names.map(name => `packages/${name}`));
  const commits = log.split('\n').filter(Boolean).map(line => {
    const hash = line.slice(0, 40);
    const subject = line.slice(41, 281).replace(/[\\*`_\[\]<>]/g, '\\$&').replaceAll('@', '@\u200b');
    return `- ${subject} ([${hash.slice(0, 7)}](${web}/commit/${hash}))`;
  });
  const install = track === 'cli' ? '--save-dev @lingopulse/cli' : '@lingopulse/core';
  return [
    links.join(' · '),
    `## ${track.toUpperCase()} changes since ${previous.tag}`,
    commits.join('\n'),
    `[Full repository comparison](${web}/compare/${previous.tag}...${tag})`,
    '## Install',
    `\`\`\`sh\nnpm install --save-exact ${install}@${version}\n\`\`\``,
  ].join('\n\n');
}

async function github(path, payload) {
  const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      ...(process.env.GH_TOKEN && { Authorization: `Bearer ${process.env.GH_TOKEN}` }),
      ...(payload && { 'Content-Type': 'application/json' }),
    },
    method: payload ? 'POST' : 'GET',
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    const { message } = await response.json().catch(() => ({}));
    throw new Error(`GitHub ${path} ${payload?.tag_name ?? ''} returned ${response.status} ${message ?? ''}`);
  }
  return response.json();
}

// Some pnpm publications omit gitHead. In that case use the last package
// change on main before publication, including fixes made after the bump.
async function publishedSource({ track, version, sha, title }, run) {
  const sources = new Set();
  for (const name of packages[track]) {
    const response = await fetch(`https://registry.npmjs.org/@lingopulse%2F${name}`,
      { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`npm lookup failed for ${name}@${version} (${response.status})`);
    const registry = await response.json();
    const data = registry.versions[version];
    if (!data) return null;
    if (data.name !== `@lingopulse/${name}` || data.version !== version ||
        !data.dist?.integrity || (data.gitHead && !/^[0-9a-f]{40}$/.test(data.gitHead))) {
      throw new Error(`Unexpected npm metadata for ${name}@${version}`);
    }
    const time = new Date(registry.time[version]).toISOString();
    sources.add(data.gitHead || run('log', '--first-parent', '-1', '--format=%H',
      `--before=${time}`, 'HEAD', '--', ...packages[track].map(dir => `packages/${dir}`)));
  }
  const [source] = sources;
  if (!source || sources.size !== 1 || (title && source !== sha)) {
    throw new Error(`Verify the npm release commit for ${track} ${version}`);
  }
  return source;
}

function verifyTarget({ track, version, sha, tag }, target, run) {
  if (target === sha) return;
  // Historical tags are fixed. A later fix for a future release must still
  // be on main, after the version bump, with all package versions matching.
  if (tag.startsWith('v') ||
      !run('rev-list', '--first-parent', `${sha}..HEAD`).split('\n').includes(target) ||
      packages[track].some(name => JSON.parse(run('show', `${target}:packages/${name}/package.json`)).version !== version)) {
    throw new Error(`Unexpected commit for ${tag}`);
  }
}

async function green(sha) {
  const runs = await github(`actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=${sha}&per_page=1`);
  const latest = runs.workflow_runs[0];
  return latest?.head_sha === sha && latest.conclusion === 'success';
}

export async function sync({ publish = false, run = git } = {}) {
  const existing = new Map();
  for (let page = 1; ; page++) {
    const batch = await github(`releases?per_page=100&page=${page}`);
    for (const item of batch) existing.set(item.tag_name, item);
    if (batch.length < 100) break;
  }
  const tags = new Set(run('tag', '--list').split('\n'));
  const head = run('rev-parse', 'HEAD');
  const ready = new Set();
  const planned = [];
  const previous = {};
  const failures = new Map();
  for (const release of candidates(run)) {
    if (failures.has(release.track)) continue;
    try {
      await processRelease(release);
    } catch (error) {
      failures.set(release.track, error.message);
    }
  }
  if (failures.size) throw new Error([...failures.values()].join('\n'));
  return planned;

  async function processRelease(release) {
    const { track, tag, version, title } = release;
    const found = existing.get(tag);
    const target = tags.has(tag) && run('rev-parse', `refs/tags/${tag}^{commit}`);
    if (found) {
      if (!target || found.draft || !found.body?.trim()) {
        throw new Error(`Review existing release ${tag} and its tag before continuing`);
      }
      verifyTarget(release, target, run);
      if (!found.prerelease) previous[track] = { ...release, sha: target };
      return;
    }
    if (tag === 'v0.2.0') throw new Error('Original release v0.2.0 is missing');
    const sha = await publishedSource(release, run);
    if (!sha) {
      console.log(`Waiting for npm publication of ${tag}`);
      return;
    }
    verifyTarget(release, sha, run);
    if (target && target !== sha) throw new Error(`Tag ${tag} points to another commit`);
    if (publish) {
      // Historical npm versions predate the gate. Always check the automation itself.
      for (const commit of title ? [head] : [head, sha]) {
        if (ready.has(commit)) continue;
        if (!await green(commit)) throw new Error(`Successful main CI required at ${commit}`);
        ready.add(commit);
      }
    }
    const prerelease = version.includes('-');
    const payload = {
      tag_name: tag, name: title ?? `LingoPulse ${track.toUpperCase()} v${version}`,
      // Only ask GitHub to create a tag if it doesn't already exist.
      ...(!target && { target_commitish: sha }),
      body: notesFor({ ...release, sha }, previous[track], run), prerelease,
      make_latest: prerelease || tag === 'v0.1.0' ? 'false' : 'legacy',
    };
    if (publish) {
      if (target && (await github(`commits/refs/tags/${tag}`)).sha !== sha) {
        throw new Error(`Remote tag ${tag} changed after checkout`);
      }
      const created = await github('releases', payload);
      console.log(`Published ${created.html_url}`);
    }
    planned.push(payload);
    if (!prerelease) previous[track] = { ...release, sha };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const publish = process.argv.includes('--publish');
  if (publish && (process.env.GITHUB_REPOSITORY !== repo || process.env.GITHUB_REF !== 'refs/heads/main' ||
      !process.env.GH_TOKEN || process.env.GITHUB_SHA !== git('rev-parse', 'HEAD'))) {
    throw new Error('Publishing requires the main workflow checkout and GitHub token');
  }
  const planned = await sync({ publish });
  if (!publish) console.log(JSON.stringify(planned, null, 2));
  if (!planned.length) console.log('No new GitHub releases to publish.');
}
