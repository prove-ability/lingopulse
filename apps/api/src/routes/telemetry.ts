import { Hono } from 'hono';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  apiKeys,
  experimentDailyStats,
  namespaces,
  projects,
  qaIssues,
  stringKeys,
} from '@lingopulse/db';
import type { EnvironmentName, TelemetryEvent } from '@lingopulse/core';
import { sha256Hex } from '../lib/crypto.js';
import { createDb } from '../lib/db.js';
import type { Env } from '../types.js';

interface TelemetryBatchBody {
  project: string;
  env: EnvironmentName;
  publishableKey?: string;
  events: TelemetryEvent[];
}

export const telemetryRoutes = new Hono<{ Bindings: Env }>();

function isOriginAllowed(origin: string | undefined, allowed: string[]): boolean {
  if (!origin || allowed.length === 0) return true;
  return allowed.includes(origin);
}

telemetryRoutes.post('/telemetry', async (c) => {
  const body = await c.req.json<TelemetryBatchBody>().catch(() => null);
  if (!body || !Array.isArray(body.events) || body.events.length === 0) {
    return c.json({ ok: false, error: 'Invalid telemetry payload' }, 400);
  }

  // Cap batch size to protect Worker CPU and Neon write budget
  if (body.events.length > 200) {
    return c.json({ ok: false, error: 'Batch size limit exceeded (max 200)' }, 413);
  }

  const rawKey = c.req.header('x-lp-key') ?? body.publishableKey;
  if (!rawKey || !rawKey.startsWith('pk_')) {
    return c.json({ ok: false, error: 'Publishable key required' }, 401);
  }

  const db = createDb(c.env.DATABASE_URL);
  const keyHash = await sha256Hex(rawKey);

  const [keyRow] = await db
    .select({
      keyId: apiKeys.id,
      projectId: apiKeys.projectId,
      allowedOrigins: projects.allowedOrigins,
    })
    .from(apiKeys)
    .innerJoin(projects, eq(apiKeys.projectId, projects.id))
    .where(
      and(
        eq(apiKeys.keyHash, keyHash),
        eq(apiKeys.keyType, 'publishable'),
        isNull(apiKeys.revokedAt)
      )
    )
    .limit(1);

  if (!keyRow) {
    return c.json({ ok: false, error: 'Invalid or revoked key' }, 401);
  }

  const origin = c.req.header('origin');
  if (!isOriginAllowed(origin, keyRow.allowedOrigins)) {
    return c.json({ ok: false, error: 'Origin not allowed' }, 403);
  }

  // Process telemetry asynchronously so the host app never waits on Neon writes
  c.executionCtx.waitUntil(processEvents(db, keyRow.projectId, keyRow.keyId, body.events));

  return c.json({ ok: true, accepted: body.events.length }, 202);
});

async function processEvents(
  db: ReturnType<typeof createDb>,
  projectId: string,
  keyId: string,
  events: TelemetryEvent[]
): Promise<void> {
  try {
    const today = new Date().toISOString().slice(0, 10);

    await db
      .update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, keyId));

    for (const event of events) {
      if (event.type === 'experiment_exposure' || event.type === 'experiment_conversion') {
        const isExposure = event.type === 'experiment_exposure';
        await db
          .insert(experimentDailyStats)
          .values({
            experimentId: event.experimentId,
            variantKey: event.variantKey,
            locale: event.locale,
            statDate: today,
            exposures: isExposure ? 1 : 0,
            conversions: isExposure ? 0 : 1,
          })
          .onConflictDoUpdate({
            target: [
              experimentDailyStats.experimentId,
              experimentDailyStats.variantKey,
              experimentDailyStats.locale,
              experimentDailyStats.statDate,
            ],
            set: isExposure
              ? { exposures: sql`${experimentDailyStats.exposures} + 1` }
              : { conversions: sql`${experimentDailyStats.conversions} + 1` },
          });
        continue;
      }

      if (event.type === 'key_seen' || event.type === 'overflow') {
        const [nsRow] = await db
          .select({ id: namespaces.id })
          .from(namespaces)
          .where(and(eq(namespaces.projectId, projectId), eq(namespaces.name, event.namespace)))
          .limit(1);
        if (!nsRow) continue;

        const [keyRecord] = await db
          .select({ id: stringKeys.id })
          .from(stringKeys)
          .where(and(eq(stringKeys.namespaceId, nsRow.id), eq(stringKeys.key, event.key)))
          .limit(1);
        if (!keyRecord) continue;

        if (event.type === 'key_seen') {
          await db
            .update(stringKeys)
            .set({ lastSeenAt: new Date(event.ts) })
            .where(eq(stringKeys.id, keyRecord.id));
        } else {
          await db.insert(qaIssues).values({
            projectId,
            stringKeyId: keyRecord.id,
            locale: event.locale,
            issueType: 'dom_overflow',
            severity: 'warning',
            metadata: {
              scrollWidth: event.scrollWidth,
              clientWidth: event.clientWidth,
              path: event.path ?? null,
            },
          });
        }
      }
    }
  } catch (err) {
    console.error('Failed to process telemetry batch:', err);
  }
}
