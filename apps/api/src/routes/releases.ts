import { Hono } from 'hono';
import { and, desc, eq } from 'drizzle-orm';
import {
  environments,
  projects,
  releaseAuditEvents,
  releases,
} from '@lingopulse/db';
import {
  missingPlaceholders,
  type BundlePayload,
  type EnvironmentName,
  type Manifest,
} from '@lingopulse/core';
import {
  requireProjectRole,
  requireProjectSecret,
  type AuthVariables,
} from '../lib/auth.js';
import { shortHash } from '../lib/crypto.js';
import { createDb, type Database } from '../lib/db.js';
import { validBundlePart, validBundleNamespace } from '../lib/delivery.js';
import { experimentQa } from '../lib/experimentQa.js';
import {
  commitRelease, readReleaseDiff, readReleasePair, type ReleaseComparison, type ReleasePair,
} from '../lib/releaseDiff.js';
import {
  commitRollback, failDelivery, finishAudit, readReleaseAudit, releaseActor, releaseNotes, type Activation, type ReleaseActor,
} from '../lib/releaseAudit.js';
import { readPendingRequest, rejectRequest, submitRequest } from '../lib/releaseRequests.js';
import { sendSlackNotification } from '../lib/slack.js';
import { sendSlackRelease } from '../lib/slackReleases.js';
import { getSlackConnection, type SlackReviewer } from '../lib/slackIdentity.js';
import type { Env } from '../types.js';

export const releaseRoutes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

releaseRoutes.use('/:projectId/*', requireProjectSecret);

interface PublishBody {
  env: EnvironmentName;
  notes?: string;
  reviewToken?: string;
  requestId?: string;
}

const reviewRequired = {
  ok: false,
  error: 'Review the latest release changes before continuing.',
  details: { code: 'REVIEW_REQUIRED' },
} as const;

function isEnvironment(env: unknown): env is EnvironmentName {
  return env === 'dev' || env === 'staging' || env === 'prod';
}

function resolveCdnBase(reqUrl: string, configuredBase?: string): string {
  const url = new URL(reqUrl);
  if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
    return `${url.origin}/cdn`;
  }
  if (configuredBase) {
    return configuredBase.replace(/\/$/, '');
  }
  return `${url.origin}/cdn`;
}

function deliveryPath(key: string, env: string) {
  return `v1/${key}/${env}`;
}

function bundlePath(path: string, version: number, locale: string, namespace: string, hash: string) {
  return `${path}/bundles/v${version}/${locale}.${namespace}.${hash}.json`;
}

function ownsManifest(
  value: unknown, cdn: string | null, key: string, env: string, version: number
) {
  const manifest = value as Manifest | null;
  if (manifest?.project !== key || manifest.env !== env || manifest.releaseVersion !== version ||
      !manifest.locales || typeof manifest.locales !== 'object' || Array.isArray(manifest.locales)) {
    return false;
  }
  const path = deliveryPath(key, env);
  return Object.entries(manifest.locales).every(([locale, bundles]) =>
    validBundlePart(locale) && bundles && typeof bundles === 'object' && !Array.isArray(bundles) &&
    Object.entries(bundles).every(([namespace, ref]) => {
      if (!validBundleNamespace(namespace) || typeof ref?.hash !== 'string' || !/^[a-f0-9]{8}$/.test(ref.hash) ||
          typeof ref.url !== 'string') return false;
      const suffix = `/${bundlePath(path, version, locale, namespace, ref.hash)}`;
      // Read-only comparisons can use snapshots published on a previous CDN
      // host. Rollback still requires an exact match to the configured URL.
      return cdn === null ? ref.url.endsWith(suffix) : ref.url === cdn + suffix;
    })
  );
}

// Read the R2 revision before activating a version. If two approved writes
// finish in reverse order, R2 must reject the delayed writer. A conditional
// retry only syncs an already committed DB pointer, never a new activation.
async function deliverManifest(
  db: Database, bucket: R2Bucket, key: string, previous: R2Object | null,
  environmentId: string, releaseId: string, manifest: Manifest
) {
  let expected = previous;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) {
      expected = await bucket.head(key);
      const [current] = await db.select({ active: environments.activeReleaseId })
        .from(environments).where(eq(environments.id, environmentId));
      if (current?.active !== releaseId) return false;
    }
    const written = await bucket.put(key, JSON.stringify(manifest), {
      onlyIf: expected ? { etagMatches: expected.etag } : new Headers({ 'If-None-Match': '*' }),
      httpMetadata: {
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'public, max-age=15, stale-while-revalidate=60',
      },
    });
    if (written !== null) return true;
  }
  throw new Error('Concurrent manifest updates');
}

// Store the outcome separately from the delivery attempt. If finalizing
// the audit fails after R2 accepted the manifest, never undo that activation.
async function deliverAndRecord(
  db: Database, bucket: R2Bucket, key: string, previous: R2Object | null,
  environmentId: string, releaseId: string, manifest: Manifest, activation: Activation
) {
  let delivered;
  try {
    delivered = await deliverManifest(db, bucket, key, previous, environmentId, releaseId, manifest);
  } catch {
    await failDelivery(db, environmentId, releaseId, activation);
    return 'failed';
  }
  const status = delivered ? 'succeeded' : 'superseded';
  await finishAudit(db, activation.eventId, status);
  return status;
}

const deliveryUnconfirmed = {
  ok: false,
  error: 'The active release and CDN manifest do not match. Check delivery status before continuing.',
  details: { code: 'DELIVERY_UNCONFIRMED' },
} as const;

const invalidNotes = { ok: false, error: 'Use a text note of up to 500 characters without NUL.' };

/**
 * Lists release history for a project (optionally filtered by environment name).
 */
releaseRoutes.get('/:projectId/releases', async (c) => {
  c.header('Cache-Control', 'no-store');
  const projectId = c.req.param('projectId');
  const envName = c.req.query('env');
  const db = createDb(c.env.DATABASE_URL);

  const rows = await db
    .select({
      id: releases.id,
      environmentId: releases.environmentId,
      environmentName: environments.name,
      activeReleaseId: environments.activeReleaseId,
      versionNumber: releases.versionNumber,
      notes: releases.notes,
      bundleHashes: releases.bundleHashes,
      publishedAt: releases.publishedAt,
      publisher: {
        type: releaseAuditEvents.actorType,
        id: releaseAuditEvents.actorId,
        name: releaseAuditEvents.actorName,
      },
      publishStatus: releaseAuditEvents.status,
    })
    .from(releases)
    .innerJoin(environments, eq(releases.environmentId, environments.id))
    .leftJoin(releaseAuditEvents, and(
      eq(releaseAuditEvents.environmentId, releases.environmentId),
      eq(releaseAuditEvents.toVersion, releases.versionNumber),
      eq(releaseAuditEvents.action, 'publish')
    ))
    .where(
      envName
        ? and(eq(environments.projectId, projectId), eq(environments.name, envName))
        : eq(environments.projectId, projectId)
    )
    .orderBy(
      ...(envName ? [desc(eq(releases.id, environments.activeReleaseId))] : []),
      desc(releases.versionNumber)
    )
    .limit(30);

  // Reserve a slot for a deep rollback, but keep the newest version first.
  if (envName) rows.sort((a, b) => b.versionNumber - a.versionNumber);
  return c.json({
    ok: true,
    releases: rows.map((r) => ({
      ...r,
      isActive: r.activeReleaseId === r.id,
    })),
  });
});

function completeSnapshot(
  manifest: Manifest, bundles: [string, string][], deliveryKey: string, env: EnvironmentName,
  version: number, cdn: string | null = null
) {
  return ownsManifest(manifest, cdn, deliveryKey, env, version) &&
    bundles.length === Object.values(manifest.locales).reduce((n, refs) => n + Object.keys(refs).length, 0) &&
    bundles.every(([locale, namespace]) => Object.hasOwn(manifest.locales[locale] ?? {}, namespace));
}

export function validSnapshot(diff: ReleaseComparison, env: EnvironmentName) {
  if (!diff.has_active) return true;
  const { version_number: version, manifest_json: manifest, snapshot_bundles: bundles } = diff;
  return version !== null && !!manifest && !diff.invalid_snapshot &&
    completeSnapshot(manifest, bundles, diff.delivery_key, env, version);
}

const releaseIdPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

releaseRoutes.get('/:projectId/releases/audit', async (c) => {
  c.header('Cache-Control', 'no-store');
  const names = c.req.queries('env');
  const env = names?.[0];
  const cursors = c.req.queries('cursor');
  const cursor = cursors?.[0];
  const requests = c.req.queries('requestId');
  const requestId = requests?.[0];
  if (requests && (requests.length !== 1 || !requestId || !releaseIdPattern.test(requestId))) {
    return c.json({ ok: false, error: 'Invalid request ID' }, 400);
  }
  if (names?.length !== 1 || !isEnvironment(env) ||
      (cursors && (cursors.length !== 1 || !cursor || !releaseIdPattern.test(cursor)))) {
    return c.json({ ok: false, error: 'Specify one environment and an optional event cursor' }, 400);
  }
  const page = await readReleaseAudit(createDb(c.env.DATABASE_URL), c.req.param('projectId'), env, cursor, requestId);
  if (!page) return c.json({ ok: false, error: 'Environment or cursor not found' }, 404);
  return c.json({ ok: true, env, requestId, ...page });
});

function validPair(pair: ReleasePair, targetCdn: string | null) {
  const { from_manifest: from, to_manifest: to, delivery_key: key, env_name: env } = pair;
  return !pair.invalid_snapshot &&
    [from, to].every(m => m?.schemaVersion === 1 && validBundlePart(m.defaultLocale) && Array.isArray(m.activeExperiments)) &&
    completeSnapshot(from, pair.from_bundles, key, env, pair.from_version) &&
    completeSnapshot(to, pair.to_bundles, key, env, pair.to_version, targetCdn);
}

function releaseInfo(id: string, versionNumber: number, manifest: Manifest) {
  return { id, versionNumber, defaultLocale: manifest.defaultLocale, experimentCount: manifest.activeExperiments.length };
}

releaseRoutes.get('/:projectId/releases/compare', async (c) => {
  c.header('Cache-Control', 'no-store');
  const single = (name: string) => {
    const values = c.req.queries(name);
    return values?.length === 1 ? values[0] : undefined;
  };
  const env = single('env');
  const from = single('from');
  const to = single('to');
  if (!isEnvironment(env) || !from || !to || (from !== 'active' && !releaseIdPattern.test(from)) ||
      !releaseIdPattern.test(to) || from.toLowerCase() === to.toLowerCase()) {
    return c.json({ ok: false, error: 'Specify one environment and two different releases' }, 400);
  }

  const pair = await readReleasePair(createDb(c.env.DATABASE_URL), c.req.param('projectId'), from, to, env);
  if (!pair) return c.json({ ok: false, error: 'Release not found' }, 404);
  if (pair.from_id === pair.to_id) {
    return c.json({ ok: false, error: 'Release is already active', details: { code: 'ALREADY_ACTIVE' } }, 409);
  }
  const cdn = from === 'active' ? resolveCdnBase(c.req.url, c.env.CDN_BASE_URL) : null;
  if (!validPair(pair, cdn)) return c.json({ ok: false, error: 'Release snapshot is unavailable' }, 409);
  return c.json({
    ok: true, env,
    from: releaseInfo(pair.from_id, pair.from_version, pair.from_manifest),
    to: releaseInfo(pair.to_id, pair.to_version, pair.to_manifest),
    experimentsChanged: pair.experiments_changed,
    changes: pair.changes,
    ...(from === 'active' ? { reviewToken: pair.review_token } : {}),
  });
});

releaseRoutes.get('/:projectId/releases/diff', async (c) => {
  c.header('Cache-Control', 'no-store');
  const names = c.req.queries('env');
  const env = names?.[0];
  if (names?.length !== 1 || !isEnvironment(env)) {
    return c.json({ ok: false, error: 'Specify one env (dev, staging or prod)' }, 400);
  }

  const diff = await readReleaseDiff(createDb(c.env.DATABASE_URL), c.req.param('projectId'), env);
  if (!diff) return c.json({ ok: false, error: 'Environment not found' }, 404);

  if (!validSnapshot(diff, env)) {
    return c.json({ ok: false, error: 'Active release snapshot is unavailable' }, 409);
  }
  return c.json({
    ok: true, env, activeVersion: diff.version_number, changes: diff.changes,
    reviewToken: diff.review_token, pendingRequest: diff.pending_request,
    defaultLocale: diff.default_locale, activeDefaultLocale: diff.manifest_json?.defaultLocale ?? null,
    experimentCount: diff.experiments.length, experimentsChanged: diff.experiments_changed,
    experiments: diff.experiments,
  });
});

const requestPending = {
  ok: false,
  error: 'Review or reject the pending release request first.',
  details: { code: 'REQUEST_PENDING' },
} as const;

const signedDecision = { ok: false, error: 'A different signed-in owner or admin must review this request.' };
const validToken = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

releaseRoutes.get('/:projectId/releases/requests', async (c) => {
  c.header('Cache-Control', 'no-store');
  const names = c.req.queries('env');
  const env = names?.[0];
  if (names?.length !== 1 || !isEnvironment(env)) {
    return c.json({ ok: false, error: 'Specify one environment' }, 400);
  }
  const result = await readPendingRequest(createDb(c.env.DATABASE_URL), c.req.param('projectId'), env);
  if (!result) return c.json({ ok: false, error: 'Environment not found' }, 404);
  return c.json({ ok: true, env, request: result.request });
});

releaseRoutes.post('/:projectId/releases/requests', requireProjectRole('editor'), async (c) => {
  if (!c.var.authUser) return c.json({ ok: false, error: 'A signed-in editor must request publication.' }, 403);
  const body = await c.req.json<PublishBody>().catch(() => null);
  if (!body || !isEnvironment(body.env)) return c.json({ ok: false, error: 'Specify one environment' }, 400);
  const notes = releaseNotes(body.notes);
  if (notes === undefined) return c.json(invalidNotes, 400);
  if (!validToken(body.reviewToken)) return c.json(reviewRequired, 409);
  const projectId = c.req.param('projectId');
  const db = createDb(c.env.DATABASE_URL);
  const diff = await readReleaseDiff(db, projectId, body.env, 'request');
  if (!diff) return c.json({ ok: false, error: 'Environment not found' }, 404);
  if (!validSnapshot(diff, body.env) || diff.review_token !== body.reviewToken) return c.json(reviewRequired, 409);
  if (diff.pending_request && !diff.pending_request.stale) return c.json(requestPending, 409);
  const checked = prepareBundles(diff);
  if ('error' in checked) return c.json(checked, 422);
  const actor = releaseActor(c.var);
  const saved = await submitRequest(db, projectId, body.env, diff, actor, notes);
  if (!saved) return c.json(reviewRequired, 409);
  const { request, webhook, projectName } = saved;
  if (webhook) {
    c.executionCtx.waitUntil((async () => {
      const connection = await getSlackConnection(db, projectId, c.env, webhook).catch(() => null);
      await sendSlackRelease(webhook, {
        projectId, projectName, env: body.env, requestId: request.id, dashboardUrl: c.env.DASHBOARD_URL, actor,
        action: 'request', connectionId: connection?.connectionId ?? null, changes: diff.changes,
        activeDefaultLocale: diff.manifest_json?.defaultLocale ?? null, defaultLocale: diff.default_locale,
        experimentCount: diff.experiments.length, experimentsChanged: diff.experiments_changed,
      });
    })().catch(() => {}));
  }
  return c.json({ ok: true, request }, 201);
});

releaseRoutes.post('/:projectId/releases/requests/:id/reject', requireProjectRole('owner', 'admin'), async (c) => {
  if (!c.var.authUser) return c.json(signedDecision, 403);
  const id = c.req.param('id');
  if (!releaseIdPattern.test(id)) return c.json({ ok: false, error: 'Invalid request ID' }, 400);
  const body = await c.req.json<{ notes?: string }>().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return c.json(invalidNotes, 400);
  const notes = releaseNotes(body.notes);
  if (notes === undefined) return c.json(invalidNotes, 400);
  const result = await rejectRelease(c.env, c.req.param('projectId'), id, releaseActor(c.var), notes,
    task => c.executionCtx.waitUntil(task));
  if (result?.self) return c.json(signedDecision, 403);
  if (!result?.rejected) return c.json(reviewRequired, 409);
  return c.json({ ok: true });
});

type Defer = (task: Promise<unknown>) => void;

// The Slack callback supplies a verified reviewer. Never take that identity
// (or the decision channel) from a dashboard request body.
export async function rejectRelease(
  env: Env, projectId: string, id: string, actor: ReleaseActor, notes: string | null, defer: Defer, slack?: SlackReviewer
) {
  const result = await rejectRequest(createDb(env.DATABASE_URL), projectId, id, actor, notes, slack);
  if (result?.rejected && result.webhook) {
    defer(sendSlackRelease(result.webhook, {
      projectId, projectName: result.projectName, env: result.env, requestId: id, dashboardUrl: env.DASHBOARD_URL,
      actor, action: 'reject',
    }).catch(() => {}));
  }
  return result;
}

function prepareBundles(review: ReleaseComparison) {
  const rows = review.rows;
  // Read source text from this same snapshot. Older metadata may omit i18next
  // tokens or store their names without the double braces.
  const sources = new Map<string, string>();
  for (const row of rows) {
    if (row.locale === review.default_locale) sources.set(row.keyId, row.value);
  }
  const placeholderErrors: Array<{ key: string; locale: string; missing: string[] }> = [];
  const grouped = new Map<string, Map<string, string>>();

  for (const row of rows) {
    if (!validBundlePart(row.locale) || !validBundleNamespace(row.namespace)) {
      return { ok: false, error: 'Invalid locale or namespace for CDN delivery' };
    }
    const expected = Array.isArray(row.placeholders) ? row.placeholders : [];
    const missing = missingPlaceholders(sources.get(row.keyId) ?? '', row.value, expected);
    if (missing.length > 0) {
      placeholderErrors.push({
        key: `${row.namespace}:${row.key}`,
        locale: row.locale,
        missing,
      });
    }

    const groupKey = `${row.locale}::${row.namespace}`;
    // Saved keys are literal strings, including names inherited from Object.
    const map = grouped.get(groupKey) ?? new Map<string, string>();
    map.set(row.key, row.value);
    grouped.set(groupKey, map);
  }

  if (placeholderErrors.length > 0) {
    return { ok: false, error: 'Placeholder validation failed', details: placeholderErrors };
  }
  // Review and publish both use these same revision-bound rows. Never read a
  // fresh source separately from the experiment configuration being shipped.
  if (review.experiments.length) {
    const originals = new Map(rows.filter(row => row.locale === review.default_locale)
      .map(row => [`${row.namespace}:${row.key}`, row]));
    for (const experiment of review.experiments) {
      const key = `${experiment.namespace}:${experiment.stringKey}`;
      const source = originals.get(key);
      const issue = experimentQa({
        key, experimentId: experiment.id, sourceText: source?.value, placeholders: source?.placeholders,
        supportedLocales: review.supported_locales,
        variants: experiment.variants.map(v => ({ variantKey: v.key, messages: v.messages })),
      });
      if (issue) return issue;
    }
  }
  return { grouped };
}

/**
 * Publishes immutable versioned bundles to R2 via native binding,
 * validates placeholders, then swaps the short-TTL manifest pointer.
 */
releaseRoutes.post(
  '/:projectId/releases',
  requireProjectRole('owner', 'admin'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const body = await c.req.json<PublishBody>().catch(() => null);
  if (!body || !isEnvironment(body.env)) {
    return c.json({ ok: false, error: 'Specify one env (dev, staging or prod)' }, 400);
  }
  if (body.requestId !== undefined) {
    if (!c.var.authUser) return c.json(signedDecision, 403);
    if (typeof body.requestId !== 'string' || !releaseIdPattern.test(body.requestId)) {
      return c.json({ ok: false, error: 'Invalid request ID' }, 400);
    }
    if (body.notes !== undefined) {
      return c.json({ ok: false, error: 'Approvals preserve the requested release note.' }, 400);
    }
  }
  return publishRelease(c.env, c.req.url, projectId, body, releaseActor(c.var), task => c.executionCtx.waitUntil(task));
});

export async function publishRelease(
  env: Env, url: string, projectId: string, body: PublishBody, actor: ReleaseActor, defer: Defer, slack?: SlackReviewer
) {
  const json = (data: unknown, status: number) => Response.json(data, { status });
  let notes = releaseNotes(body.notes);
  if (notes === undefined) return json(invalidNotes, 400);
  if ((body.env === 'prod' || body.requestId) && !validToken(body.reviewToken)) {
    return json(reviewRequired, 409);
  }

  const db = createDb(env.DATABASE_URL);
  const review = await readReleaseDiff(db, projectId, body.env, 'publish');
  if (!review) return json({ ok: false, error: 'Environment not found' }, 404);
  const pending = review.pending_request;
  if (body.requestId) {
    if (!pending || pending.id !== body.requestId) return json(reviewRequired, 409);
    if (pending.requestedBy.id === actor.id) return json(signedDecision, 403);
    if (pending.stale) return json(reviewRequired, 409);
    notes = pending.notes;
  } else if (pending) {
    return json(requestPending, 409);
  }
  if ((body.reviewToken !== undefined && body.reviewToken !== review.review_token) ||
      !validSnapshot(review, body.env)) return json(reviewRequired, 409);
  const checked = prepareBundles(review);
  if ('error' in checked) return json(checked, 422);
  const { grouped } = checked;

  const [project] = await db.select({
    name: projects.name, slug: projects.slug, deliveryKey: projects.deliveryKey,
    defaultLocale: projects.defaultLocale, slackWebhookUrl: projects.slackWebhookUrl,
  }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) return json({ ok: false, error: 'Project not found' }, 404);
  if (project.defaultLocale !== review.default_locale || project.deliveryKey !== review.delivery_key) {
    return json(reviewRequired, 409);
  }
  const [latestRelease] = await db
    .select({ versionNumber: releases.versionNumber })
    .from(releases)
    .where(eq(releases.environmentId, review.environment_id))
    .orderBy(desc(releases.versionNumber))
    .limit(1);
  const nextVersion = (latestRelease?.versionNumber ?? 0) + 1;

  const cdnBase = resolveCdnBase(url, env.CDN_BASE_URL);
  const path = deliveryPath(project.deliveryKey, body.env);
  const manifestLocales: Manifest['locales'] = {};
  const bundleHashes: Record<string, string> = {};
  const bundleUploadTasks: Array<{
    locale: string;
    namespaceName: string;
    objectKey: string;
    serialized: string;
    hash: string;
  }> = [];

  for (const [groupKey, entries] of grouped.entries()) {
    const [locale, namespaceName] = groupKey.split('::');
    if (!locale || !namespaceName) continue;

    const messages = Object.fromEntries(entries);
    const payload: BundlePayload = {
      locale,
      namespace: namespaceName,
      version: nextVersion,
      messages,
    };
    const serialized = JSON.stringify(payload);
    const hash = await shortHash(serialized);
    const objectKey = bundlePath(path, nextVersion, locale, namespaceName, hash);

    bundleUploadTasks.push({
      locale,
      namespaceName,
      objectKey,
      serialized,
      hash,
    });
  }

  // Upload immutable bundles to R2 in parallel chunks (concurrency 8)
  const UPLOAD_CONCURRENCY = 8;
  for (let i = 0; i < bundleUploadTasks.length; i += UPLOAD_CONCURRENCY) {
    const chunk = bundleUploadTasks.slice(i, i + UPLOAD_CONCURRENCY);
    await Promise.all(
      chunk.map((task) =>
        env.BUNDLES.put(task.objectKey, task.serialized, {
          httpMetadata: {
            contentType: 'application/json; charset=utf-8',
            cacheControl: 'public, max-age=31536000, immutable',
          },
        })
      )
    );
  }

  for (const task of bundleUploadTasks) {
    if (!manifestLocales[task.locale]) manifestLocales[task.locale] = {};
    manifestLocales[task.locale]![task.namespaceName] = {
      url: `${cdnBase}/${task.objectKey}`,
      hash: task.hash,
      bytes: task.serialized.length,
    };
    bundleHashes[`${task.locale}:${task.namespaceName}`] = task.hash;
  }

  const manifest: Manifest = {
    schemaVersion: 1,
    project: project.deliveryKey,
    env: body.env,
    releaseVersion: nextVersion,
    publishedAt: new Date().toISOString(),
    defaultLocale: project.defaultLocale,
    locales: manifestLocales,
    activeExperiments: review.experiments,
  };

  const manifestKey = `${path}/manifest.json`;
  const previous = await env.BUNDLES.get(manifestKey);
  const live = await previous?.json<Manifest>().catch(() => null);
  if (previous && (live?.project !== project.deliveryKey || live.env !== body.env ||
      !Number.isInteger(live.releaseVersion) || live.releaseVersion <= 0 || live.releaseVersion > 2147483647)) {
    return json(deliveryUnconfirmed, 409);
  }
  const committed = await commitRelease(
    db, projectId, manifest, bundleHashes, actor, notes,
    review.activation, live?.releaseVersion ?? null, review.review_token, body.requestId, slack
  );
  const superseded = { ok: false, error: 'A newer action changed the active release' };
  if (committed?.aligned === false) return json(deliveryUnconfirmed, 409);
  if (!committed?.id) return json(reviewRequired, 409);
  const { aligned, eventId, activation, previousId, ...createdRelease } = committed;
  let delivery: 'pending' | 'succeeded' | 'failed' | 'superseded' = 'pending';
  try {
    delivery = await deliverAndRecord(
      db, env.BUNDLES, manifestKey, previous, review.environment_id, committed.id, manifest,
      { eventId, activation, previousId }
    );
  } finally {
    // Approval is durable even when the separate CDN write fails.
    if (project.slackWebhookUrl && body.requestId) {
      defer(sendSlackRelease(project.slackWebhookUrl, {
        projectId, projectName: project.name, env: body.env, requestId: body.requestId, actor, delivery,
        action: 'approve', version: nextVersion, dashboardUrl: env.DASHBOARD_URL,
      }).catch(() => {}));
    }
  }
  if (delivery === 'failed') return json({ ok: false, error: 'Could not update release manifest' }, 503);
  if (delivery === 'superseded') return json(superseded, 409);

  if (project.slackWebhookUrl && !body.requestId) {
    defer(
      sendSlackNotification(project.slackWebhookUrl, {
        title: `🚀 [LingoPulse] ${project.name} (${body.env}) v${nextVersion} 배포 완료`,
        plainBody: !!notes,
        body: notes
          ? `배포 메모: ${notes}`
          : 'R2 Edge CDN 번들과 manifest 포인터가 즉시 갱신되었습니다.',
        fields: [
          { label: 'Project', value: `\`${project.slug}\`` },
          { label: 'Environment / Version', value: `\`${body.env}\` · *v${nextVersion}*` },
          { label: 'Bundles', value: `${bundleUploadTasks.length}개 번들` },
          { label: 'Active A/B', value: `${review.experiments.length}건` },
        ],
        dashboardUrl: env.DASHBOARD_URL,
      }).catch(() => {})
    );
  }

  return json({ ok: true, release: createdRelease, manifest }, 201);
}

/**
 * Manifest-pointer rollback: re-points active_release_id and manifest.json to an immutable prior release.
 */
releaseRoutes.post(
  '/:projectId/releases/:releaseId/rollback',
  requireProjectRole('owner', 'admin'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const releaseId = c.req.param('releaseId');
  if (!releaseIdPattern.test(releaseId)) return c.json({ ok: false, error: 'Invalid release ID' }, 400);
  const body = await c.req.json<{ reviewToken?: string; notes?: string }>().catch(() => null);
  const notes = releaseNotes(body?.notes);
  if (notes === undefined) return c.json(invalidNotes, 400);
  const stale = {
    ok: false, error: 'Review the latest rollback impact before confirming.',
    details: { code: 'REVIEW_REQUIRED' },
  };

  const db = createDb(c.env.DATABASE_URL);
  const pair = await readReleasePair(db, projectId, 'active', releaseId);
  if (!pair) return c.json({ ok: false, error: 'Release not found' }, 404);
  const cdnBase = resolveCdnBase(c.req.url, c.env.CDN_BASE_URL);
  if (pair.from_id === pair.to_id || !validPair(pair, cdnBase) ||
      typeof body?.reviewToken !== 'string' || pair.review_token !== body.reviewToken) {
    return c.json(stale, 409);
  }
  const [project] = await db
    .select({ name: projects.name, slug: projects.slug, slackWebhookUrl: projects.slackWebhookUrl })
    .from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) return c.json({ ok: false, error: 'Project not found' }, 404);

  const manifestKey = `${deliveryPath(pair.delivery_key, pair.env_name)}/manifest.json`;
  // Do not start a reversal while a prior write is still in flight. A rapid
  // A → B → A could otherwise leave the original ETag unchanged.
  const previous = await c.env.BUNDLES.get(manifestKey);
  const live = await previous?.json<Manifest>().catch(() => null);
  if (live?.project !== pair.delivery_key || live.env !== pair.env_name || live.releaseVersion !== pair.from_version) {
    return c.json(deliveryUnconfirmed, 409);
  }
  const moved = await commitRollback(db, projectId, pair, releaseActor(c.var), notes);
  if (!moved) return c.json(stale, 409);
  const delivery = await deliverAndRecord(
    db, c.env.BUNDLES, manifestKey, previous, pair.environment_id, pair.to_id, pair.to_manifest, moved
  );
  if (delivery === 'failed') return c.json({ ok: false, error: 'Could not update rollback manifest' }, 503);
  if (delivery === 'superseded') return c.json(stale, 409);

  if (project.slackWebhookUrl) {
    c.executionCtx.waitUntil(
      sendSlackNotification(project.slackWebhookUrl, {
        title: `⏪ [LingoPulse] ${project.name} (${pair.env_name}) v${pair.to_version} 롤백`,
        body: `Edge CDN manifest 포인터가 이전 Immutable 릴리스(*v${pair.to_version}*)로 복구되었습니다.`,
        fields: [
          { label: 'Project', value: `\`${project.slug}\`` },
          { label: 'Rolled Back To', value: `\`${pair.env_name}\` · *v${pair.to_version}*` },
        ],
        dashboardUrl: c.env.DASHBOARD_URL,
      }).catch(() => {})
    );
  }

  return c.json({ ok: true, rolledBackTo: pair.to_version });
});
