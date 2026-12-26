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
import { sendSlackNotification } from '../lib/slack.js';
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
      projectName: projects.name,
      projectSlug: projects.slug,
      allowedOrigins: projects.allowedOrigins,
      slackWebhookUrl: projects.slackWebhookUrl,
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
  c.executionCtx.waitUntil(
    processEvents(
      db,
      keyRow.projectId,
      keyRow.keyId,
      body.events,
      {
        projectName: keyRow.projectName,
        projectSlug: keyRow.projectSlug,
        slackWebhookUrl: keyRow.slackWebhookUrl,
        dashboardUrl: c.env.DASHBOARD_URL,
      }
    )
  );

  return c.json({ ok: true, accepted: body.events.length }, 202);
});

async function processEvents(
  db: ReturnType<typeof createDb>,
  projectId: string,
  keyId: string,
  events: TelemetryEvent[],
  notifyCtx?: {
    projectName: string;
    projectSlug: string;
    slackWebhookUrl: string | null;
    dashboardUrl?: string;
  }
): Promise<void> {
  try {
    const today = new Date().toISOString().slice(0, 10);

    await db
      .update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, keyId));

    // 1) Aggregate experiment counters in memory so duplicate events become 1 UPSERT
    const expBuckets = new Map<
      string,
      {
        experimentId: string;
        variantKey: string;
        locale: string;
        exposures: number;
        conversions: number;
      }
    >();
    const seenMap = new Map<string, { namespace: string; key: string; ts: number }>();
    const overflowMap = new Map<
      string,
      {
        namespace: string;
        key: string;
        locale: string;
        scrollWidth: number;
        clientWidth: number;
        path: string | null;
        count: number;
      }
    >();

    for (const event of events) {
      if (event.type === 'experiment_exposure' || event.type === 'experiment_conversion') {
        const bucketKey = `${event.experimentId}::${event.variantKey}::${event.locale}`;
        const existing = expBuckets.get(bucketKey) ?? {
          experimentId: event.experimentId,
          variantKey: event.variantKey,
          locale: event.locale,
          exposures: 0,
          conversions: 0,
        };
        if (event.type === 'experiment_exposure') {
          existing.exposures += 1;
        } else {
          existing.conversions += 1;
        }
        expBuckets.set(bucketKey, existing);
        continue;
      }

      if (event.type === 'key_seen') {
        const k = `${event.namespace}::${event.key}`;
        const prev = seenMap.get(k);
        if (!prev || event.ts > prev.ts) {
          seenMap.set(k, { namespace: event.namespace, key: event.key, ts: event.ts });
        }
        continue;
      }

      if (event.type === 'overflow') {
        const k = `${event.namespace}::${event.key}::${event.locale}`;
        const prev = overflowMap.get(k);
        if (prev) {
          prev.count += 1;
          prev.scrollWidth = Math.max(prev.scrollWidth, event.scrollWidth);
          prev.clientWidth = event.clientWidth;
          if (event.path) prev.path = event.path;
        } else {
          overflowMap.set(k, {
            namespace: event.namespace,
            key: event.key,
            locale: event.locale,
            scrollWidth: event.scrollWidth,
            clientWidth: event.clientWidth,
            path: event.path ?? null,
            count: 1,
          });
        }
      }
    }

    for (const bucket of expBuckets.values()) {
      await db
        .insert(experimentDailyStats)
        .values({
          experimentId: bucket.experimentId,
          variantKey: bucket.variantKey,
          locale: bucket.locale,
          statDate: today,
          exposures: bucket.exposures,
          conversions: bucket.conversions,
        })
        .onConflictDoUpdate({
          target: [
            experimentDailyStats.experimentId,
            experimentDailyStats.variantKey,
            experimentDailyStats.locale,
            experimentDailyStats.statDate,
          ],
          set: {
            exposures: sql`${experimentDailyStats.exposures} + ${bucket.exposures}`,
            conversions: sql`${experimentDailyStats.conversions} + ${bucket.conversions}`,
          },
        });
    }

    // Cache namespace & string key lookups within this batch to avoid N+1 queries
    const nsIdCache = new Map<string, string | null>();
    const keyIdCache = new Map<string, string | null>();

    async function resolveStringKeyId(nsName: string, keyName: string): Promise<string | null> {
      const cacheKey = `${nsName}::${keyName}`;
      if (keyIdCache.has(cacheKey)) return keyIdCache.get(cacheKey) ?? null;

      let nsId = nsIdCache.get(nsName);
      if (nsId === undefined) {
        const [nsRow] = await db
          .select({ id: namespaces.id })
          .from(namespaces)
          .where(and(eq(namespaces.projectId, projectId), eq(namespaces.name, nsName)))
          .limit(1);
        nsId = nsRow?.id ?? null;
        nsIdCache.set(nsName, nsId);
      }
      if (!nsId) {
        keyIdCache.set(cacheKey, null);
        return null;
      }

      const [keyRecord] = await db
        .select({ id: stringKeys.id })
        .from(stringKeys)
        .where(and(eq(stringKeys.namespaceId, nsId), eq(stringKeys.key, keyName)))
        .limit(1);
      const id = keyRecord?.id ?? null;
      keyIdCache.set(cacheKey, id);
      return id;
    }

    for (const item of seenMap.values()) {
      const stringKeyId = await resolveStringKeyId(item.namespace, item.key);
      if (!stringKeyId) continue;
      await db
        .update(stringKeys)
        .set({ lastSeenAt: new Date(item.ts) })
        .where(eq(stringKeys.id, stringKeyId));
    }

    // 2) Deduplicate open `dom_overflow` QA issues so high-traffic pages never flood `qa_issues`
    for (const ov of overflowMap.values()) {
      const stringKeyId = await resolveStringKeyId(ov.namespace, ov.key);
      if (!stringKeyId) continue;

      const [existingIssue] = await db
        .select({ id: qaIssues.id, metadata: qaIssues.metadata })
        .from(qaIssues)
        .where(
          and(
            eq(qaIssues.projectId, projectId),
            eq(qaIssues.stringKeyId, stringKeyId),
            eq(qaIssues.locale, ov.locale),
            eq(qaIssues.issueType, 'dom_overflow'),
            eq(qaIssues.status, 'open')
          )
        )
        .limit(1);

      const nowIso = new Date().toISOString();
      if (existingIssue) {
        const prevMeta = (existingIssue.metadata ?? {}) as Record<string, unknown>;
        const prevCount = typeof prevMeta.occurrences === 'number' ? prevMeta.occurrences : 1;
        await db
          .update(qaIssues)
          .set({
            detectedAt: new Date(),
            metadata: {
              ...prevMeta,
              scrollWidth: ov.scrollWidth,
              clientWidth: ov.clientWidth,
              path: ov.path ?? prevMeta.path ?? null,
              occurrences: prevCount + ov.count,
              lastOccurredAt: nowIso,
            },
          })
          .where(eq(qaIssues.id, existingIssue.id));
      } else {
        await db.insert(qaIssues).values({
          projectId,
          stringKeyId,
          locale: ov.locale,
          issueType: 'dom_overflow',
          severity: 'warning',
          metadata: {
            scrollWidth: ov.scrollWidth,
            clientWidth: ov.clientWidth,
            path: ov.path,
            occurrences: ov.count,
            lastOccurredAt: nowIso,
          },
        });

        // Notify Slack only when a brand-new open DOM overflow issue is first detected (no spam)
        if (notifyCtx?.slackWebhookUrl) {
          await sendSlackNotification(notifyCtx.slackWebhookUrl, {
            title: `⚠️ [LingoPulse QA] 새 화면 잘림(DOM Overflow) 감지`,
            body: `*${notifyCtx.projectName}* 프로덕션 화면에서 텍스트가 컨테이너를 넘쳤습니다.`,
            fields: [
              { label: 'Key / Locale', value: `\`${ov.namespace}:${ov.key}\` (\`${ov.locale}\`)` },
              { label: 'Overflow', value: `${ov.scrollWidth}px > ${ov.clientWidth}px` },
              ...(ov.path ? [{ label: 'Path', value: `\`${ov.path}\`` }] : []),
            ],
            dashboardUrl: notifyCtx.dashboardUrl,
          }).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.error('Failed to process telemetry batch:', err);
  }
}
