import { and, eq, sql } from 'drizzle-orm';
import type { EnvironmentName } from '@lingopulse/core';
import { releaseAuditEvents as events } from '@lingopulse/db';
import type { AuthVariables } from './auth.js';
import type { Database } from './db.js';
import type { ReleasePair } from './releaseDiff.js';
import { memberAtCommit } from './releaseRequests.js';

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
      (environment_id, action, from_version, to_version, actor_type, actor_id, actor_name, notes, created_at)
    SELECT a.environment_id, ${action}, prior.version_number, a.to_version,
           ${actor.type}, ${actor.id}, ${actor.name}, ${notes},
           ${action === 'publish'
             ? sql`GREATEST(clock_timestamp(), approved.decided_at + interval '1 microsecond')`
             : sql`clock_timestamp()`}
    FROM activated a
      ${action === 'publish' ? sql`LEFT JOIN approved ON true` : sql``}
    LEFT JOIN releases prior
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
        AND ${actor.type === 'user' ? memberAtCommit(projectId, actor, 'reviewer') : sql`TRUE`}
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
  db: Database, projectId: string, env: EnvironmentName, cursor?: string, requestId?: string
) {
  const limit = 20;
  // Keep all timestamps at database precision. Request/decision identity is
  // immutable, independent of later delivery retries and membership changes.
  const result = await db.execute<{
    events: { id: string }[]; valid: boolean;
  }>(sql`
    WITH scope AS (
      SELECT id FROM environments WHERE project_id = ${projectId} AND name = ${env}
    ), timeline AS NOT MATERIALIZED (
      SELECT a.id, a.action, a.from_version, a.to_version, a.actor_type, a.actor_id, a.actor_name,
             a.notes, a.created_at, a.status, q.id AS request_id, NULL::jsonb AS slack
      FROM release_audit_events a JOIN scope s ON s.id = a.environment_id
      LEFT JOIN release_requests q ON a.action = 'publish'
        AND q.environment_id = a.environment_id AND q.approved_version = a.to_version
      UNION ALL
      SELECT q.id, 'request', q.from_version, NULL, 'user', q.requested_by, q.requester_name,
             q.notes, q.requested_at,
             CASE WHEN q.decision = 'superseded' THEN 'superseded' ELSE 'succeeded' END, q.id, NULL::jsonb
      FROM release_requests q JOIN scope s ON s.id = q.environment_id
      UNION ALL
      SELECT q.decision_id, q.decision, q.from_version, q.approved_version, 'user', q.decided_by, q.reviewer_name,
             q.decision_notes, q.decided_at, 'succeeded', q.id,
             CASE WHEN q.decision_slack_user_id IS NOT NULL THEN jsonb_build_object(
               'teamId', q.decision_slack_team_id, 'userId', q.decision_slack_user_id
             ) END
      FROM release_requests q JOIN scope s ON s.id = q.environment_id WHERE q.decision_id IS NOT NULL
    ), filtered AS NOT MATERIALIZED (
      SELECT * FROM timeline ${requestId ? sql`WHERE request_id = ${requestId}` : sql``}
    ), anchor AS (
      SELECT created_at, id FROM filtered WHERE id = ${cursor ?? null}
    ), page AS (
      SELECT * FROM filtered
      ${cursor ? sql`WHERE (created_at, id) < (SELECT created_at, id FROM anchor)` : sql``}
      ORDER BY created_at DESC, id DESC LIMIT ${limit + 1}
    )
    SELECT EXISTS(SELECT FROM scope) AND ${cursor ? sql`EXISTS(SELECT FROM anchor)` : sql`TRUE`} AS valid,
      COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'action', action, 'fromVersion', from_version, 'toVersion', to_version,
        'actor', jsonb_build_object('type', actor_type, 'id', actor_id, 'name', actor_name),
        'notes', notes, 'createdAt', created_at, 'status', status, 'requestId', request_id, 'slack', slack
      ) ORDER BY created_at DESC, id DESC), '[]') AS events
    FROM page
  `);
  const page = result.rows[0];
  if (!page?.valid) return null;
  return {
    events: page.events.slice(0, limit),
    nextCursor: page.events.length > limit ? page.events[limit - 1]!.id : null,
  };
}
