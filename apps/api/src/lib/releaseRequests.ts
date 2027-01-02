import { sql } from 'drizzle-orm';
import type { EnvironmentName } from '@lingopulse/core';
import { slackCommitGuard, type SlackReviewer } from './slackIdentity.js';
import type { Database } from './db.js';
import type { ReleaseComparison } from './releaseDiff.js';
import type { ReleaseActor } from './releaseAudit.js';

// Both the revision and the manifest use this exact set of running variants.
// Include the latest activation to detect a release switched away and back.
export function releaseInputs(projectId: string, env: EnvironmentName, lock = false) {
  return sql`
    scope AS (
      SELECT e.project_id, e.id AS environment_id, e.name AS env_name,
             e.active_release_id, e.xmin::text AS activation, p.delivery_key, p.default_locale,
             to_jsonb(p.supported_locales) AS supported_locales
      FROM environments e
      JOIN projects p ON p.id = e.project_id
      WHERE e.project_id = ${projectId} AND e.name = ${env}
      ${lock ? sql`FOR UPDATE OF e` : sql``}
    ), draft AS (
      SELECT k.id AS "keyId", n.name AS namespace, k.key, k.placeholders, t.locale, t.value, t.version
      FROM scope
      JOIN string_keys k ON k.project_id = scope.project_id AND NOT k.is_archived
      JOIN namespaces n ON n.id = k.namespace_id AND n.project_id = scope.project_id
      JOIN translations t ON t.string_key_id = k.id
    ), ordered_draft AS (
      SELECT COALESCE(jsonb_agg(draft ORDER BY "keyId", locale COLLATE "C"), '[]') AS items
      FROM draft
    ), live_experiments AS (
      -- The SDK assigns buckets by array position. Keep the published order
      -- across copy edits and append only new experiments/variants by stable ID.
      SELECT item->>'id' AS id, ord,
             CASE WHEN jsonb_typeof(item->'variants') = 'array' THEN item->'variants' END AS variants
      FROM scope s JOIN releases r ON r.id = s.active_release_id AND r.environment_id = s.environment_id
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(r.manifest_json->'activeExperiments') = 'array'
          THEN r.manifest_json->'activeExperiments' END
      ) WITH ORDINALITY AS prev(item, ord)
    ), running AS (
      SELECT x.id, prev.ord, n.name AS namespace, k.key AS "stringKey", x.traffic_percent AS "trafficPercent",
        (SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'key', v.variant_key, 'weight', v.weight, 'messages', v.messages
        ) ORDER BY (
          SELECT min(pos) FROM jsonb_array_elements(prev.variants) WITH ORDINALITY AS prior(item, pos)
          WHERE item->>'key' = v.variant_key
        ), v.variant_key COLLATE "C"), '[]')
        FROM experiment_variants v WHERE v.experiment_id = x.id) AS variants
      FROM scope s JOIN experiments x ON x.environment_id = s.environment_id AND x.status = 'running'
      JOIN string_keys k ON k.id = x.string_key_id AND k.project_id = s.project_id
      JOIN namespaces n ON n.id = k.namespace_id AND n.project_id = s.project_id
      LEFT JOIN live_experiments prev ON prev.id = x.id::text
    ), config AS (
      SELECT COALESCE(jsonb_agg(to_jsonb(running) - 'ord' ORDER BY ord, id), '[]') AS experiments FROM running
    ), revision AS (
      -- Enabled languages are a QA input for active experiments. Preserve
      -- existing tokens for projects without any running experiments.
      SELECT s.*, encode(sha256(convert_to((jsonb_build_array(
        project_id, environment_id, env_name, active_release_id, delivery_key, default_locale,
        (SELECT items FROM ordered_draft), (SELECT experiments FROM config),
        (SELECT a.id FROM release_audit_events a WHERE a.environment_id = s.environment_id
          ORDER BY a.created_at DESC, a.id DESC LIMIT 1)
      ) || CASE WHEN (SELECT experiments FROM config) = '[]'::jsonb THEN '[]'::jsonb
                ELSE jsonb_build_array(supported_locales) END)::text, 'UTF8')), 'hex') AS token
      FROM scope s
    )
  `;
}

// Even when keys have access to management routes, a human decision must
// belong to a current member of this project. Recheck after any R2 uploads.
export function memberAtCommit(projectId: string, actor: ReleaseActor, role: 'editor' | 'reviewer') {
  return sql`EXISTS (
    SELECT 1 FROM org_members m JOIN projects p ON p.org_id = m.org_id
    WHERE p.id = ${projectId} AND m.user_id = ${actor.id}
      AND ${role === 'editor' ? sql`m.role = 'editor'` : sql`m.role IN ('owner', 'admin')`}
    FOR SHARE OF m
  )`;
}

// A removed member or a viewer can no longer sponsor a release. A promoted
// editor still needs a different reviewer. Check the exact membership again
// under a row lock before accepting a decision or replacing an obsolete request.
export function eligibleRequester(lock = false) {
  return sql`EXISTS (
    SELECT 1 FROM environments e JOIN projects p ON p.id = e.project_id
    JOIN org_members m ON m.org_id = p.org_id AND m.user_id = q.requested_by
    WHERE e.id = q.environment_id AND m.role IN ('editor', 'admin', 'owner')
    ${lock ? sql`FOR SHARE OF m` : sql``}
  )`;
}

export type PendingRequest = {
  id: string;
  requestedBy: { type: 'user'; id: string; name: string | null };
  notes: string | null;
  createdAt: string;
  stale: boolean;
};

const requestJson = sql`jsonb_build_object(
  'id', q.id, 'requestedBy', jsonb_build_object('type', 'user', 'id', q.requested_by, 'name', q.requester_name),
  'notes', q.notes, 'createdAt', q.requested_at, 'stale',
  q.review_token <> revision.token OR NOT ${eligibleRequester()}
)`;

// A scalar subquery keeps an environment with no pending request cheap to
// read. Never return the stored token as a shortcut to the diff review.
export const pendingRequest = sql`(
  SELECT ${requestJson} FROM release_requests q
  WHERE q.environment_id = revision.environment_id AND q.decision IS NULL
)`;

export async function readPendingRequest(db: Database, projectId: string, env: EnvironmentName) {
  const result = await db.execute<{ request: PendingRequest | null }>(sql`
    WITH ${releaseInputs(projectId, env)}
    SELECT ${pendingRequest} AS request FROM revision
  `);
  return result.rows[0];
}

export async function submitRequest(
  db: Database, projectId: string, env: EnvironmentName, review: ReleaseComparison,
  actor: ReleaseActor, notes: string | null
) {
  // Take the same lock as activation. Bump xmin without changing the active
  // release so a direct publish already in flight cannot bypass a new request.
  // Preserve the original xmin whenever a manifest write may need compensation.
  const result = await db.execute<{ request: PendingRequest; projectName: string; webhook: string | null }>(sql`
    WITH ${releaseInputs(projectId, env, true)}, accepted AS (
      UPDATE environments e SET active_release_id = e.active_release_id
      FROM revision r
      WHERE e.id = r.environment_id AND r.token = ${review.review_token}
        AND r.activation = ${review.activation} AND ${memberAtCommit(projectId, actor, 'editor')}
        AND (
          SELECT a.status FROM release_audit_events a WHERE a.environment_id = e.id
          ORDER BY a.created_at DESC, a.id DESC LIMIT 1
        ) IS DISTINCT FROM 'pending'
        AND NOT EXISTS (
          SELECT FROM release_requests q WHERE q.environment_id = e.id
            AND q.decision IS NULL AND q.review_token = r.token AND ${eligibleRequester(true)}
        )
      RETURNING e.id, r.token
    ), replaced AS (
      UPDATE release_requests q SET decision = 'superseded', decided_at = clock_timestamp()
      FROM accepted a WHERE a.id = q.environment_id AND q.decision IS NULL
      RETURNING q.id
    ), submitted AS (
      INSERT INTO release_requests
        (environment_id, review_token, from_version, requested_by, requester_name, notes)
      SELECT a.id, a.token, ${review.version_number}, ${actor.id}, ${actor.name}, ${notes}
      FROM accepted a LEFT JOIN replaced ON true
      ON CONFLICT (environment_id) WHERE decision IS NULL DO NOTHING
      RETURNING *
    )
    SELECT ${requestJson} AS request, p.name AS "projectName", p.slack_webhook_url AS webhook
    FROM submitted q CROSS JOIN revision JOIN projects p ON p.id = revision.project_id
  `);
  return result.rows[0];
}

export async function rejectRequest(
  db: Database, projectId: string, id: string, actor: ReleaseActor, notes: string | null, slack?: SlackReviewer
) {
  const result = await db.execute<{ self: boolean; rejected: boolean; env: EnvironmentName; projectName: string; webhook: string | null }>(sql`
    WITH target AS (
      SELECT q.id, q.requested_by, e.name AS env, p.name AS project_name, p.slack_webhook_url AS webhook
      FROM release_requests q
      JOIN environments e ON e.id = q.environment_id JOIN projects p ON p.id = e.project_id
      WHERE q.id = ${id} AND e.project_id = ${projectId} AND q.decision IS NULL
        AND ${memberAtCommit(projectId, actor, 'reviewer')}
        AND ${slack ? slackCommitGuard(projectId, actor.id, slack) : sql`TRUE`}
      FOR UPDATE OF q
    ), rejected AS (
      UPDATE release_requests q SET decision = 'reject', decision_id = gen_random_uuid(),
        decided_by = ${actor.id}, reviewer_name = ${actor.name}, decision_notes = ${notes},
        decision_slack_team_id = ${slack?.teamId ?? null}, decision_slack_user_id = ${slack?.slackUserId ?? null},
        decided_at = GREATEST(clock_timestamp(), q.requested_at + interval '1 microsecond')
      FROM target t WHERE t.id = q.id AND t.requested_by <> ${actor.id} AND q.decision IS NULL
      RETURNING q.id
    )
    SELECT requested_by = ${actor.id} AS self, EXISTS(SELECT FROM rejected) AS rejected,
      env, project_name AS "projectName", webhook FROM target
  `);
  return result.rows[0];
}
