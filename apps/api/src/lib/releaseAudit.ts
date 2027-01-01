import { and, desc, eq, sql } from 'drizzle-orm';
import type { EnvironmentName } from '@lingopulse/core';
import { environments, releaseAuditEvents as events } from '@lingopulse/db';
import type { AuthVariables } from './auth.js';
import type { Database } from './db.js';
import type { ReleasePair } from './releaseDiff.js';

type AuditRow = typeof events.$inferSelect;
export type ReleaseActor = {
  type: AuditRow['actorType'];
  id: string | null;
  name: string | null;
};

// Identity is an immutable snapshot of verified session claims or the
// authenticated credential's database ID. Never persist credential material.
export function releaseActor(auth: AuthVariables): ReleaseActor {
  if (auth.authUser) {
    const { userId, name } = auth.authUser;
    const display = name?.trim();
    return {
      type: 'user', id: userId,
      name: display && !/@|lp_sess_|sk_(?:live|dev|stg|cli)_/i.test(display) ? display : null,
    };
  }
  if (auth.projectKeyType === 'secret' && auth.projectKeyId) {
    return { type: 'secret', id: auth.projectKeyId, name: null };
  }
  if (auth.isBootstrapAdmin) return { type: 'admin', id: null, name: null };
  throw new Error('Missing release actor');
}

// undefined signals a malformed request. Whitespace-only notes are absent.
export function releaseNotes(input: unknown): string | null | undefined {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'string' || input.length > 500 || input.includes('\0')) return undefined;
  return input.trim() || null;
}

// "activated" returns a row only when the guarded pointer update succeeded.
// An audit insertion failure therefore rolls back the activation too.
export function insertAudit(action: AuditRow['action'], actor: ReleaseActor, notes: string | null) {
  return sql`
    INSERT INTO release_audit_events
      (environment_id, action, from_version, to_version, actor_type, actor_id, actor_name, notes)
    SELECT a.environment_id, ${action}, prior.version_number, a.to_version,
           ${actor.type}, ${actor.id}, ${actor.name}, ${notes}
    FROM activated a LEFT JOIN releases prior
      ON prior.environment_id = a.environment_id AND prior.id = a.previous_id
    RETURNING id
  `;
}

export type Activation = { eventId: string; activation: string; previousId: string | null };

export async function commitRollback(
  db: Database, projectId: string, pair: ReleasePair, actor: ReleaseActor, notes: string | null
) {
  const result = await db.execute<Activation>(sql`
    WITH activated AS (
      UPDATE environments SET active_release_id = ${pair.to_id}
      WHERE id = ${pair.environment_id} AND project_id = ${projectId}
        AND active_release_id = ${pair.from_id} AND xmin::text = ${pair.activation}
      RETURNING id AS environment_id, xmin::text AS activation,
                ${pair.from_id}::uuid AS previous_id, ${pair.to_version}::int AS to_version
    ), logged AS (${insertAudit('rollback', actor, notes)})
    SELECT logged.id AS "eventId", activation, previous_id AS "previousId" FROM logged CROSS JOIN activated
  `);
  return result.rows[0];
}

// Delivery runs outside PostgreSQL. Only a successful manifest write can
// finish the event as succeeded. An interrupted request stays visibly pending.
export async function finishAudit(db: Database, eventId: string, status: 'succeeded' | 'superseded') {
  await db.update(events).set({ status }).where(and(eq(events.id, eventId), eq(events.status, 'pending')));
}

// Compensate only the exact activation that failed, even if someone switched
// away and back to the same version. Keep the failed attempt in the audit log.
export async function failDelivery(
  db: Database, environmentId: string, releaseId: string, activation: Activation
) {
  await db.execute(sql`
    WITH restored AS (
      UPDATE environments SET active_release_id = ${activation.previousId}
      WHERE id = ${environmentId} AND active_release_id = ${releaseId}
        AND xmin::text = ${activation.activation}
    )
    UPDATE release_audit_events SET status = 'failed'
    WHERE id = ${activation.eventId} AND environment_id = ${environmentId} AND status = 'pending'
  `);
}

export async function readReleaseAudit(
  db: Database, projectId: string, env: EnvironmentName, cursor?: string
) {
  const [scope] = await db.select({ id: environments.id })
    .from(environments).where(and(eq(environments.projectId, projectId), eq(environments.name, env)));
  if (!scope) return null;
  const scoped = eq(events.environmentId, scope.id);
  let before;
  if (cursor) {
    // Preserve PostgreSQL timestamp precision. JS Dates round sub-millisecond
    // events, which can otherwise skip rows at page boundaries.
    const [anchor] = await db.select({ at: sql<string>`${events.createdAt}::text` })
      .from(events).where(and(scoped, eq(events.id, cursor)));
    if (!anchor) return null;
    before = sql`(${events.createdAt}, ${events.id}) < (${anchor.at}::timestamptz, ${cursor}::uuid)`;
  }
  const limit = 20;
  const rows = await db.select({
    id: events.id, action: events.action, fromVersion: events.fromVersion, toVersion: events.toVersion,
    actor: { type: events.actorType, id: events.actorId, name: events.actorName },
    notes: events.notes, createdAt: events.createdAt, status: events.status,
  }).from(events).where(and(scoped, before))
    .orderBy(desc(events.createdAt), desc(events.id)).limit(limit + 1);
  return { events: rows.slice(0, limit), nextCursor: rows.length > limit ? rows[limit - 1]!.id : null };
}
