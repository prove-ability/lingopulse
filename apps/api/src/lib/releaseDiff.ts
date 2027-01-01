import type { EnvironmentName, Manifest } from '@lingopulse/core';
import { sql } from 'drizzle-orm';
import type { Database } from './db.js';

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
  environment_id: string;
  review_token: string | null;
  rows: DraftRow[] | null;
  has_active: boolean;
  version_number: number | null;
  manifest_json: Manifest | null;
  snapshot_bundles: [string, string][];
  invalid_snapshot: boolean;
  changes: TranslationChange[];
};

// Reuse exactly the same project scope and draft selection for preview, QA
// and commit. Lock the environment only during the short final DB statement.
function releaseInputs(projectId: string, env: EnvironmentName, lock = false) {
  return sql`
    scope AS (
      SELECT e.project_id, e.id AS environment_id, e.name AS env_name,
             e.active_release_id, p.delivery_key, p.default_locale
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
    )
  `;
}

// A revision identifier, never an authorization grant. Use the full digest of
// ordered, structured rows so equal counts, empty strings and locale moves
// cannot disguise a change. PostgreSQL provides sha256 without an extension.
const reviewToken = sql`
  encode(sha256(convert_to(jsonb_build_array(
    project_id, environment_id, env_name, active_release_id, delivery_key, default_locale,
    (SELECT items FROM ordered_draft)
  )::text, 'UTF8')), 'hex')
`;

/**
 * Read the active pointer, immutable snapshots and saved translations in one
 * PostgreSQL statement so concurrent saves or rollbacks cannot mix revisions.
 * A comparison only returns differences. For production publishing, use the
 * rows from this exact snapshot to validate QA and construct the bundles.
 */
export async function readReleaseDiff(
  db: Database, projectId: string, env: EnvironmentName, mode: 'compare' | 'publish' = 'compare'
) {
  const changes = sql`
    COALESCE((SELECT jsonb_agg(changes ORDER BY namespace COLLATE "C", key COLLATE "C", locale COLLATE "C")
              FROM changes), '[]')
  `;
  const result = await db.execute<ReleaseComparison>(sql`
    WITH ${releaseInputs(projectId, env)}, active AS (
      SELECT scope.*, r.id AS release_id, r.version_number, r.manifest_json
      FROM scope LEFT JOIN releases r ON r.id = active_release_id AND r.environment_id = scope.environment_id
    ), snapshots AS (
      SELECT s.locale, s.namespace_name AS namespace,
             CASE WHEN jsonb_typeof(s.messages) = 'object' THEN s.messages END AS messages
      FROM active JOIN release_snapshots s ON s.release_id = active.release_id
    ), live AS (
      SELECT namespace, locale, m.key, m.value
      FROM snapshots CROSS JOIN LATERAL jsonb_each(messages) m
    ), changes AS (
      SELECT namespace, key, locale,
             CASE WHEN live.value IS NULL THEN 'added'
                  WHEN draft.value IS NULL THEN 'removed' ELSE 'changed' END AS kind,
             live.value AS "before", draft.value AS "after"
      FROM live FULL JOIN draft USING (namespace, key, locale)
      WHERE live.value IS DISTINCT FROM to_jsonb(draft.value)
    )
    SELECT delivery_key, default_locale, environment_id, active_release_id IS NOT NULL AS has_active,
           version_number, manifest_json,
           ${env === 'prod' ? reviewToken : sql`NULL`} AS review_token,
           ${mode === 'publish' ? sql`(SELECT items FROM ordered_draft)` : sql`NULL`} AS rows,
           COALESCE((SELECT jsonb_agg(jsonb_build_array(locale, namespace)) FROM snapshots), '[]') AS snapshot_bundles,
           EXISTS (SELECT FROM snapshots WHERE messages IS NULL OR messages = '{}')
             OR EXISTS (SELECT FROM live WHERE jsonb_typeof(value) <> 'string') AS invalid_snapshot,
           ${mode === 'compare' ? changes : sql`'[]'::jsonb`} AS changes
    FROM active
  `);
  return result.rows[0];
}

/**
 * Bundle upload can overlap another save, publish or rollback. Revalidate at
 * commit and change history, snapshots and the active pointer together. On
 * conflict the uploaded content-addressed objects remain unreferenced.
 */
export async function commitProductionRelease(
  db: Database, projectId: string, expected: string, manifest: Manifest,
  bundleHashes: Record<string, string>, notes?: string
) {
  const result = await db.execute(sql`
    WITH ${releaseInputs(projectId, 'prod', true)}, created AS (
      INSERT INTO releases (environment_id, version_number, manifest_json, bundle_hashes, notes)
      SELECT environment_id, ${manifest.releaseVersion}, ${JSON.stringify(manifest)}::jsonb,
             ${JSON.stringify(bundleHashes)}::jsonb, ${notes ?? null}
      FROM scope WHERE ${reviewToken} = ${expected}
      ON CONFLICT (environment_id, version_number) DO NOTHING
      RETURNING *
    ), saved AS (
      INSERT INTO release_snapshots (release_id, namespace_name, locale, messages)
      SELECT c.id, d.namespace, d.locale, jsonb_object_agg(d.key, d.value)
      FROM created c CROSS JOIN draft d GROUP BY c.id, d.namespace, d.locale
    ), activated AS (
      UPDATE environments e SET active_release_id = c.id
      FROM created c WHERE e.id = c.environment_id
    )
    SELECT id, environment_id AS "environmentId", version_number AS "versionNumber",
           manifest_json AS "manifestJson", bundle_hashes AS "bundleHashes", notes,
           published_by AS "publishedBy", published_at AS "publishedAt"
    FROM created
  `);
  return result.rows[0];
}
