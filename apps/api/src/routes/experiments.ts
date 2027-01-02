import { Hono } from 'hono';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  environments,
  experimentDailyStats,
  experimentVariants,
  experiments,
  namespaces,
  projects,
  stringKeys,
  translations,
} from '@lingopulse/db';
import {
  evaluateExperimentStats,
  type EnvironmentName,
} from '@lingopulse/core';
import {
  requireProjectRole,
  requireProjectSecret,
  type AuthVariables,
} from '../lib/auth.js';
import { createDb, type Database } from '../lib/db.js';
import { experimentQa } from '../lib/experimentQa.js';
import { sendSlackNotification } from '../lib/slack.js';
import type { Env } from '../types.js';

export const experimentRoutes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

experimentRoutes.use('/:projectId/*', requireProjectSecret);

async function sourceFor(db: Database, projectId: string, keyId: string) {
  const [source] = await db.select({
    key: sql<string>`${namespaces.name} || ':' || ${stringKeys.key}`,
    placeholders: stringKeys.placeholders,
    supportedLocales: projects.supportedLocales,
    sourceText: translations.value,
  }).from(stringKeys)
    .innerJoin(projects, eq(projects.id, stringKeys.projectId))
    .innerJoin(namespaces, and(eq(namespaces.id, stringKeys.namespaceId), eq(namespaces.projectId, projectId)))
    .leftJoin(translations, and(eq(translations.stringKeyId, stringKeys.id), eq(translations.locale, projects.defaultLocale)))
    .where(and(eq(stringKeys.id, keyId), eq(stringKeys.projectId, projectId), eq(stringKeys.isArchived, false)));
  return source;
}

function variantsFor(db: Database, id: string) {
  return db.select({ variantKey: experimentVariants.variantKey, messages: experimentVariants.messages })
    .from(experimentVariants).where(eq(experimentVariants.experimentId, id));
}

/**
 * Lists A/B experiments with variants, aggregated daily stats, and Z-test evaluation.
 */
experimentRoutes.get('/:projectId/experiments', async (c) => {
  const projectId = c.req.param('projectId');
  const envName = c.req.query('env') as EnvironmentName | undefined;
  const db = createDb(c.env.DATABASE_URL);

  const expRows = await db
    .select({
      id: experiments.id,
      environmentId: experiments.environmentId,
      environmentName: environments.name,
      stringKeyId: experiments.stringKeyId,
      namespace: namespaces.name,
      stringKey: stringKeys.key,
      name: experiments.name,
      status: experiments.status,
      trafficPercent: experiments.trafficPercent,
      minSamplePerVariant: experiments.minSamplePerVariant,
      winningVariantKey: experiments.winningVariantKey,
      startedAt: experiments.startedAt,
      endedAt: experiments.endedAt,
      createdAt: experiments.createdAt,
    })
    .from(experiments)
    .innerJoin(environments, eq(experiments.environmentId, environments.id))
    .innerJoin(stringKeys, and(eq(experiments.stringKeyId, stringKeys.id), eq(stringKeys.projectId, projectId)))
    .innerJoin(namespaces, and(eq(stringKeys.namespaceId, namespaces.id), eq(namespaces.projectId, projectId)))
    .where(
      envName
        ? and(eq(environments.projectId, projectId), eq(environments.name, envName))
        : eq(environments.projectId, projectId)
    )
    .orderBy(desc(experiments.createdAt));

  const results = await Promise.all(
    expRows.map(async (exp) => {
      const [variants, statTotals] = await Promise.all([
        db
          .select()
          .from(experimentVariants)
          .where(eq(experimentVariants.experimentId, exp.id)),
        db
          .select({
            variantKey: experimentDailyStats.variantKey,
            exposures: sql<number>`coalesce(sum(${experimentDailyStats.exposures}), 0)::int`,
            conversions: sql<number>`coalesce(sum(${experimentDailyStats.conversions}), 0)::int`,
          })
          .from(experimentDailyStats)
          .where(eq(experimentDailyStats.experimentId, exp.id))
          .groupBy(experimentDailyStats.variantKey),
      ]);

      const totalsMap = new Map(statTotals.map((s) => [s.variantKey, s]));
      const evaluation = evaluateExperimentStats(
        variants.map((v) => ({
          variantKey: v.variantKey,
          isControl: v.isControl,
          exposures: totalsMap.get(v.variantKey)?.exposures ?? 0,
          conversions: totalsMap.get(v.variantKey)?.conversions ?? 0,
        })),
        exp.minSamplePerVariant
      );

      return {
        ...exp,
        variants: variants.map((v) => ({
          ...v,
          stats: evaluation.variants.find((e) => e.variantKey === v.variantKey) ?? null,
        })),
        evaluation: {
          minSamplePerVariant: evaluation.minSamplePerVariant,
          isSampleSufficient: evaluation.isSampleSufficient,
          recommendedWinnerKey: evaluation.recommendedWinnerKey,
        },
      };
    })
  );

  return c.json({ ok: true, experiments: results });
});

interface CreateExperimentBody {
  env: EnvironmentName;
  stringKeyId: string;
  name: string;
  trafficPercent?: number;
  minSamplePerVariant?: number;
  variants: Array<{
    variantKey: string;
    weight: number;
    messages: Record<string, string>;
    isControl: boolean;
  }>;
}

experimentRoutes.post(
  '/:projectId/experiments',
  requireProjectRole('owner', 'admin', 'editor'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const body = await c.req.json<CreateExperimentBody>().catch(() => null);
  if (
    !body || !['dev', 'staging', 'prod'].includes(body.env) ||
    typeof body.stringKeyId !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(body.stringKeyId) ||
    typeof body.name !== 'string' || !body.name.trim() ||
    !Number.isInteger(body.trafficPercent ?? 100) || !Number.isInteger(body.minSamplePerVariant ?? 500) ||
    !Array.isArray(body.variants) ||
    body.variants.length < 2 ||
    body.variants.some(v => typeof v?.variantKey !== 'string' || !Number.isInteger(v.weight))
  ) {
    return c.json(
      { ok: false, error: 'env, stringKeyId, name, and at least 2 variants are required' },
      400
    );
  }

  const db = createDb(c.env.DATABASE_URL);
  const [envRow] = await db
    .select()
    .from(environments)
    .where(and(eq(environments.projectId, projectId), eq(environments.name, body.env)))
    .limit(1);
  if (!envRow) return c.json({ ok: false, error: 'Environment not found' }, 404);

  const source = await sourceFor(db, projectId, body.stringKeyId);
  if (!source) return c.json({ ok: false, error: 'String not found' }, 404);
  const issue = experimentQa({ ...source, variants: body.variants });
  if (issue) return c.json(issue, 422);

  const [created] = await db
    .insert(experiments)
    .values({
      environmentId: envRow.id,
      stringKeyId: body.stringKeyId,
      name: body.name.trim(),
      status: 'draft',
      trafficPercent: Math.min(100, Math.max(1, body.trafficPercent ?? 100)),
      minSamplePerVariant: Math.max(10, body.minSamplePerVariant ?? 500),
    })
    .returning();
  if (!created) return c.json({ ok: false, error: 'Failed to create experiment' }, 500);

  await db.insert(experimentVariants).values(
    body.variants.map((v) => ({
      experimentId: created.id,
      variantKey: v.variantKey.trim(),
      weight: Math.max(1, v.weight),
      messages: v.messages,
      isControl: Boolean(v.isControl),
    }))
  );

  return c.json({ ok: true, experiment: created }, 201);
});

interface UpdateStatusBody {
  status: 'draft' | 'running' | 'paused' | 'completed';
}

experimentRoutes.patch(
  '/:projectId/experiments/:expId/status',
  requireProjectRole('owner', 'admin', 'editor'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const expId = c.req.param('expId');
  const body = await c.req.json<UpdateStatusBody>().catch(() => null);
  if (
    !body ||
    !['draft', 'running', 'paused', 'completed'].includes(body.status)
  ) {
    return c.json({ ok: false, error: 'Valid status required' }, 400);
  }

  const db = createDb(c.env.DATABASE_URL);
  // Scope verification: ensure experiment belongs to this project (prevents cross-project IDOR)
  const [owned] = await db
    .select({ id: experiments.id, stringKeyId: experiments.stringKeyId })
    .from(experiments)
    .innerJoin(environments, eq(experiments.environmentId, environments.id))
    .where(and(eq(experiments.id, expId), eq(environments.projectId, projectId)))
    .limit(1);
  if (!owned) return c.json({ ok: false, error: 'Experiment not found' }, 404);

  // Keep stop and pause available for legacy experiments that no longer pass QA.
  if (body.status === 'running') {
    const [source, variants] = await Promise.all([
      sourceFor(db, projectId, owned.stringKeyId), variantsFor(db, expId),
    ]);
    if (!source) return c.json({ ok: false, error: 'String not found' }, 404);
    const issue = experimentQa({ ...source, variants, experimentId: expId });
    if (issue) return c.json(issue, 422);
  }

  const patch: Record<string, unknown> = { status: body.status };
  if (body.status === 'running') patch.startedAt = new Date();
  if (body.status === 'completed') patch.endedAt = new Date();

  const [updated] = await db
    .update(experiments)
    .set(patch)
    .where(eq(experiments.id, expId))
    .returning();

  if (!updated) return c.json({ ok: false, error: 'Experiment not found' }, 404);
  return c.json({ ok: true, experiment: updated });
});

interface PromoteBody {
  variantKey: string;
}

/**
 * Promotes a chosen winning variant into `translations` as draft copy and marks
 * the experiment completed. Publish a release afterward to ship the winner via CDN.
 */
experimentRoutes.post(
  '/:projectId/experiments/:expId/promote',
  requireProjectRole('owner', 'admin', 'editor'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const expId = c.req.param('expId');
  const body = await c.req.json<PromoteBody>().catch(() => null);
  if (!body?.variantKey) {
    return c.json({ ok: false, error: 'variantKey is required' }, 400);
  }

  const db = createDb(c.env.DATABASE_URL);
  // Scope verification: ensure experiment belongs to this project (prevents cross-project IDOR)
  const [exp] = await db
    .select({
      id: experiments.id,
      name: experiments.name,
      stringKeyId: experiments.stringKeyId,
      projectName: projects.name,
      projectSlug: projects.slug,
      slackWebhookUrl: projects.slackWebhookUrl,
    })
    .from(experiments)
    .innerJoin(environments, eq(experiments.environmentId, environments.id))
    .innerJoin(projects, eq(environments.projectId, projects.id))
    .where(and(eq(experiments.id, expId), eq(environments.projectId, projectId)))
    .limit(1);
  if (!exp) return c.json({ ok: false, error: 'Experiment not found' }, 404);

  const [source, variants] = await Promise.all([
    sourceFor(db, projectId, exp.stringKeyId), variantsFor(db, exp.id),
  ]);
  if (!source) return c.json({ ok: false, error: 'String not found' }, 404);
  const variant = variants.find(v => v.variantKey === body.variantKey);
  if (!variant) return c.json({ ok: false, error: 'Variant not found' }, 404);
  const issue = experimentQa({ ...source, variants, experimentId: exp.id });
  if (issue) return c.json(issue, 422);

  // Promote all tested languages in a single write, leaving other locales alone.
  await db.insert(translations)
    .values(Object.entries(variant.messages).map(([locale, value]) => ({
      stringKeyId: exp.stringKeyId, locale, value, status: 'approved' as const,
    })))
    .onConflictDoUpdate({
      target: [translations.stringKeyId, translations.locale],
      set: {
        value: sql`excluded.value`, status: 'approved',
        version: sql`${translations.version} + 1`, updatedAt: new Date(),
      },
    });

  await db
    .update(experiments)
    .set({
      status: 'completed',
      winningVariantKey: variant.variantKey,
      endedAt: new Date(),
    })
    .where(eq(experiments.id, exp.id));

  if (exp.slackWebhookUrl) {
    c.executionCtx.waitUntil(
      sendSlackNotification(exp.slackWebhookUrl, {
        title: `🏆 [LingoPulse A/B] '${exp.name}' 승자 문구 승격 완료`,
        body: `승자 변형(*${variant.variantKey}*)이 기본 번역에 반영되었습니다. 대시보드에서 배포를 누르면 전 세계 엣지에 적용됩니다.`,
        fields: [
          { label: 'Project', value: `\`${exp.projectSlug}\`` },
          { label: 'Winning Variant', value: `\`${variant.variantKey}\`` },
        ],
        dashboardUrl: c.env.DASHBOARD_URL,
      }).catch(() => {})
    );
  }

  return c.json({ ok: true, promotedVariant: variant.variantKey });
});
