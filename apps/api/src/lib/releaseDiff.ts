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

/**
 * Read the active pointer, immutable snapshots and saved translations in one
 * PostgreSQL statement so concurrent saves or rollbacks cannot mix revisions.
 * An unpublished environment has an empty baseline. Only send differences
 * from Postgres to the Worker, even for projects with many unchanged strings.
 */
export async function readReleaseDiff(db: Database, projectId: string, env: EnvironmentName) {
  const result = await db.execute<{
    delivery_key: string;
    has_active: boolean;
    version_number: number | null;
    manifest_json: Manifest | null;
    snapshot_bundles: [string, string][];
    invalid_snapshot: boolean;
    changes: TranslationChange[];
  }>(sql`
    WITH scope AS (
      SELECT e.project_id, p.delivery_key, e.active_release_id IS NOT NULL AS has_active,
             r.id AS release_id, r.version_number, r.manifest_json
      FROM environments e
      JOIN projects p ON p.id = e.project_id
      LEFT JOIN releases r ON r.id = e.active_release_id AND r.environment_id = e.id
      WHERE e.project_id = ${projectId} AND e.name = ${env}
    ), snapshots AS (
      SELECT s.locale, s.namespace_name AS namespace,
             CASE WHEN jsonb_typeof(s.messages) = 'object' THEN s.messages END AS messages
      FROM scope JOIN release_snapshots s ON s.release_id = scope.release_id
    ), live AS (
      SELECT namespace, locale, m.key, m.value
      FROM snapshots CROSS JOIN LATERAL jsonb_each(messages) m
    ), draft AS (
      SELECT n.name AS namespace, k.key, t.locale, t.value
      FROM scope
      JOIN string_keys k ON k.project_id = scope.project_id AND NOT k.is_archived
      JOIN namespaces n ON n.id = k.namespace_id AND n.project_id = scope.project_id
      JOIN translations t ON t.string_key_id = k.id
    ), changes AS (
      SELECT namespace, key, locale,
             CASE WHEN live.value IS NULL THEN 'added'
                  WHEN draft.value IS NULL THEN 'removed' ELSE 'changed' END AS kind,
             live.value AS "before", draft.value AS "after"
      FROM live FULL JOIN draft USING (namespace, key, locale)
      WHERE live.value IS DISTINCT FROM to_jsonb(draft.value)
    )
    SELECT delivery_key, has_active, version_number, manifest_json,
           COALESCE((SELECT jsonb_agg(jsonb_build_array(locale, namespace)) FROM snapshots), '[]') AS snapshot_bundles,
           EXISTS (SELECT FROM snapshots WHERE messages IS NULL OR messages = '{}')
             OR EXISTS (SELECT FROM live WHERE jsonb_typeof(value) <> 'string') AS invalid_snapshot,
           COALESCE((SELECT jsonb_agg(changes ORDER BY namespace COLLATE "C", key COLLATE "C", locale COLLATE "C")
                     FROM changes), '[]') AS changes
    FROM scope
  `);
  return result.rows[0];
}
