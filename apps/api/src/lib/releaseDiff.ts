import type { ActiveExperiment, EnvironmentName, Manifest } from '@lingopulse/core';
import { sql } from 'drizzle-orm';
import { slackCommitGuard, type SlackReviewer } from './slackIdentity.js';
import type { Database } from './db.js';
import { insertAudit, type Activation, type ReleaseActor } from './releaseAudit.js';
import { eligibleRequester, memberAtCommit, pendingRequest, releaseInputs, type PendingRequest } from './releaseRequests.js';

interface TranslationChange {
  namespace: string;
  key: string;
  locale: string;
  kind: 'added' | 'changed' | 'removed';
  before: string | null;
  after: string | null;
}

interface DraftRow {
  keyId: string;
  namespace: string;
  key: string;
  placeholders: string[];
  locale: string;
  value: string;
}

export type ReleaseComparison = {
  delivery_key: string;
  default_locale: string;
  supported_locales: string[];
  environment_id: string;
  activation: string;
  review_token: string;
  pending_request: PendingRequest | null;
  experiments: ActiveExperiment[];
  experiments_changed: boolean;
  rows: DraftRow[];
  has_active: boolean;
  version_number: number | null;
  manifest_json: Manifest | null;
  snapshot_bundles: [string, string][];
  invalid_snapshot: boolean;
  changes: TranslationChange[];
};

// Both comparisons join on the full identity. SQL NULL means a missing
// translation, while an empty JSON string is still a real translation.
const changes = sql`
  changes AS (
    SELECT namespace, key, locale,
           CASE WHEN live.value IS NULL THEN 'added'
                WHEN incoming.value IS NULL THEN 'removed' ELSE 'changed' END AS kind,
           live.value AS "before", incoming.value AS "after"
    FROM live FULL JOIN incoming USING (namespace, key, locale)
    WHERE live.value IS DISTINCT FROM incoming.value
  )
`;
const orderedChanges = sql`
  COALESCE((SELECT jsonb_agg(changes ORDER BY namespace COLLATE "C", key COLLATE "C", locale COLLATE "C")
            FROM changes), '[]')
`;

/**
 * Read the active pointer, immutable snapshots and saved translations in one
 * PostgreSQL statement so concurrent saves or rollbacks cannot mix revisions.
 * A comparison only returns differences. For publishing, use the
 * rows from this exact snapshot to validate QA and construct the bundles.
 */
export async function readReleaseDiff(
  db: Database, projectId: string, env: EnvironmentName, mode: 'compare' | 'publish' | 'request' = 'compare'
) {
  const result = await db.execute<ReleaseComparison>(sql`
    WITH ${releaseInputs(projectId, env)}, active AS (
      SELECT revision.*, ${pendingRequest} AS pending_request, r.id AS release_id, r.version_number, r.manifest_json
      FROM revision LEFT JOIN releases r ON r.id = active_release_id AND r.environment_id = revision.environment_id
    ), snapshots AS (
      SELECT s.locale, s.namespace_name AS namespace,
             CASE WHEN jsonb_typeof(s.messages) = 'object' THEN s.messages END AS messages
      FROM active JOIN release_snapshots s ON s.release_id = active.release_id
    ), live AS (
      SELECT namespace, locale, m.key, m.value
      FROM snapshots CROSS JOIN LATERAL jsonb_each(messages) m
    ), incoming AS (
      SELECT namespace, key, locale, to_jsonb(value) AS value FROM draft
    ), ${changes}
    SELECT delivery_key, default_locale, supported_locales, environment_id, active_release_id IS NOT NULL AS has_active,
           version_number, manifest_json,
           activation, token AS review_token, pending_request, (SELECT experiments FROM config) AS experiments,
           COALESCE(manifest_json->'activeExperiments', '[]') IS DISTINCT FROM (SELECT experiments FROM config) AS experiments_changed,
           ${mode !== 'compare' ? sql`(SELECT items FROM ordered_draft)` : sql`'[]'::jsonb`} AS rows,
           COALESCE((SELECT jsonb_agg(jsonb_build_array(locale, namespace)) FROM snapshots), '[]') AS snapshot_bundles,
           EXISTS (SELECT FROM snapshots WHERE messages IS NULL OR messages = '{}')
             OR EXISTS (SELECT FROM live WHERE jsonb_typeof(value) <> 'string') AS invalid_snapshot,
           ${mode !== 'publish' ? orderedChanges : sql`'[]'::jsonb`} AS changes
    FROM active
  `);
  return result.rows[0];
}

export type ReleasePair = {
  activation: string;
  environment_id: string;
  env_name: EnvironmentName;
  delivery_key: string;
  from_id: string;
  from_version: number;
  from_manifest: Manifest;
  from_bundles: [string, string][];
  to_id: string;
  to_version: number;
  to_manifest: Manifest;
  to_bundles: [string, string][];
  invalid_snapshot: boolean;
  experiments_changed: boolean;
  changes: TranslationChange[];
  review_token: string | null;
};

/**
 * Read two immutable releases in the same project and environment, independent
 * of current drafts. Only an explicit active → target review gets a revision
 * identifier. Include both manifests and snapshots so any change invalidates
 * the review. At commit the target ID determines the environment.
 */
export async function readReleasePair(
  db: Database, projectId: string, from: string, to: string, env?: EnvironmentName
) {
  const sourceId = from === 'active' ? sql`e.active_release_id` : from;
  const token = sql`
    encode(sha256(convert_to(jsonb_build_array(
      'rollback', pair,
      (SELECT jsonb_agg(snapshots ORDER BY release_id, namespace COLLATE "C", locale COLLATE "C") FROM snapshots)
    )::text, 'UTF8')), 'hex')
  `;
  const result = await db.execute<ReleasePair>(sql`
    WITH pair AS (
      SELECT e.project_id, e.id AS environment_id, e.xmin::text AS activation, e.name AS env_name, p.delivery_key,
             a.id AS from_id, a.version_number AS from_version, a.manifest_json AS from_manifest,
             b.id AS to_id, b.version_number AS to_version, b.manifest_json AS to_manifest
      FROM environments e
      JOIN projects p ON p.id = e.project_id
      JOIN releases a ON a.environment_id = e.id AND a.id = ${sourceId}
      JOIN releases b ON b.environment_id = e.id AND b.id = ${to}
      WHERE e.project_id = ${projectId} ${env ? sql`AND e.name = ${env}` : sql``}
    ), snapshots AS (
      SELECT release_id, namespace_name AS namespace, locale,
             CASE WHEN jsonb_typeof(messages) = 'object' THEN messages END AS messages
      FROM pair JOIN release_snapshots ON release_id IN (from_id, to_id)
    ), entries AS (
      SELECT release_id, namespace, locale, m.key, m.value
      FROM snapshots CROSS JOIN LATERAL jsonb_each(messages) m
    ), live AS (
      SELECT namespace, key, locale, value FROM entries JOIN pair ON release_id = from_id
    ), incoming AS (
      SELECT namespace, key, locale, value FROM entries JOIN pair ON release_id = to_id
    ), ${changes}
    SELECT pair.*,
           COALESCE((SELECT jsonb_agg(jsonb_build_array(locale, namespace)) FROM snapshots WHERE release_id = from_id), '[]') AS from_bundles,
           COALESCE((SELECT jsonb_agg(jsonb_build_array(locale, namespace)) FROM snapshots WHERE release_id = to_id), '[]') AS to_bundles,
           EXISTS (SELECT FROM snapshots WHERE messages IS NULL OR messages = '{}')
             OR EXISTS (SELECT FROM entries WHERE jsonb_typeof(value) <> 'string') AS invalid_snapshot,
           from_manifest->'activeExperiments' IS DISTINCT FROM to_manifest->'activeExperiments' AS experiments_changed,
           ${env ? orderedChanges : sql`'[]'::jsonb`} AS changes,
           ${from === 'active' ? token : sql`NULL`} AS review_token
    FROM pair
  `);
  return result.rows[0];
}

// A request is consumed only by a successful activation. Lock the exact
// pending row, so a competing rejection or approval cannot also win.
export async function commitRelease(
  db: Database, projectId: string, manifest: Manifest, bundleHashes: Record<string, string>,
  actor: ReleaseActor, notes: string | null, sourceActivation: string, deliveredVersion: number | null,
  expected: string, requestId?: string, slack?: SlackReviewer
) {
  const authorized = actor.type === 'user' ? memberAtCommit(projectId, actor, 'reviewer') : sql`TRUE`;
  const allowed = requestId ? sql`
    EXISTS (
      SELECT FROM release_requests q
      WHERE q.environment_id = source.environment_id AND q.id = ${requestId} AND q.decision IS NULL
        AND q.requested_by <> ${actor.id} AND q.review_token = source.token
        AND q.notes IS NOT DISTINCT FROM ${notes} AND ${eligibleRequester(true)}
        AND ${slack ? slackCommitGuard(projectId, actor.id, slack) : sql`TRUE`}
      FOR UPDATE OF q
    )
  ` : sql`
    NOT EXISTS (SELECT FROM release_requests q
      WHERE q.environment_id = source.environment_id AND q.decision IS NULL)
  `;
  // Match the strongly consistent R2 source under the environment lock. If
  // an earlier writer is still delivering, compensation must never point to
  // its undelivered release. Allow an empty first publish or a legacy active
  // release with no audit entry and a missing manifest to recover. Check
  // xmin too, since A → B → A could otherwise make a stale R2 read match.
  const aligned = deliveredVersion !== null ? sql`
    EXISTS (SELECT FROM releases r WHERE r.id = s.active_release_id
      AND r.environment_id = s.environment_id AND r.version_number = ${deliveredVersion})
  ` : sql`
    s.active_release_id IS NULL OR EXISTS (
      SELECT FROM releases r
      WHERE r.id = s.active_release_id AND r.environment_id = s.environment_id
        AND NOT EXISTS (
          SELECT FROM release_audit_events a WHERE a.environment_id = s.environment_id
            AND (a.status = 'pending' OR a.to_version = r.version_number)
        )
    )
  `;
  const result = await db.execute<Activation & { id: string | null; aligned: boolean }>(sql`
    WITH ${releaseInputs(projectId, manifest.env, true)}, source AS (
      SELECT s.*, (${aligned}) AS aligned FROM revision s
    ), created AS (
      INSERT INTO releases (environment_id, version_number, manifest_json, bundle_hashes, notes, published_by)
      SELECT environment_id, ${manifest.releaseVersion}, ${JSON.stringify(manifest)}::jsonb,
             ${JSON.stringify(bundleHashes)}::jsonb, ${notes}, ${actor.type === 'user' ? actor.id : null}
      FROM source WHERE aligned AND activation = ${sourceActivation} AND token = ${expected}
        AND ${authorized} AND ${allowed}
      ON CONFLICT (environment_id, version_number) DO NOTHING
      RETURNING *
    ), saved AS (
      INSERT INTO release_snapshots (release_id, namespace_name, locale, messages)
      SELECT c.id, d.namespace, d.locale, jsonb_object_agg(d.key, d.value)
      FROM created c CROSS JOIN draft d GROUP BY c.id, d.namespace, d.locale
    ), activated AS (
      UPDATE environments e SET active_release_id = c.id
      FROM created c JOIN scope s ON c.environment_id = s.environment_id
      WHERE e.id = c.environment_id
      RETURNING e.id AS environment_id, e.xmin::text AS activation,
                s.active_release_id AS previous_id, c.version_number AS to_version
    ), approved AS (
      UPDATE release_requests q SET decision = 'approve', decision_id = gen_random_uuid(),
        decided_by = ${actor.id}, reviewer_name = ${actor.name}, approved_version = a.to_version,
        decision_slack_team_id = ${slack?.teamId ?? null}, decision_slack_user_id = ${slack?.slackUserId ?? null},
        decided_at = GREATEST(clock_timestamp(), q.requested_at + interval '1 microsecond')
      FROM activated a WHERE q.id = ${requestId ?? null} AND q.environment_id = a.environment_id AND q.decision IS NULL
      RETURNING q.decided_at
    ), logged AS (${insertAudit('publish', actor, notes)})
    SELECT source.aligned, c.id, c.environment_id AS "environmentId", c.version_number AS "versionNumber",
           c.manifest_json AS "manifestJson", c.bundle_hashes AS "bundleHashes", c.notes,
           c.published_by AS "publishedBy", c.published_at AS "publishedAt",
           logged.id AS "eventId", a.activation, a.previous_id AS "previousId"
    FROM source LEFT JOIN (created c CROSS JOIN logged CROSS JOIN activated a) ON true
  `);
  return result.rows[0];
}
