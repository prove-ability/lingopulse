import { extractPlaceholders } from '@lingopulse/core';
import { sql } from 'drizzle-orm';
import type { Database } from './db.js';

interface Change {
  key: string;
  expected: string | null;
  value: string;
}

interface CheckedImport {
  locale: string;
  namespace: string;
  changes: Change[];
}

const unsafe = new Set(['__proto__', 'constructor', 'prototype']);
const deviceName = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

// PostgreSQL text and jsonb cannot store NUL or unpaired UTF-16 surrogates.
function isText(value: unknown): value is string {
  return typeof value === 'string' && !/[\u0000\ud800-\udfff]/u.test(value);
}

function isKey(value: unknown): value is string {
  return isText(value) && value.split('.').every((part) => part && !unsafe.has(part));
}

function isFilePart(value: unknown): value is string {
  return isKey(value) && /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(value) && !deviceName.test(value);
}

export function validCheckedImport(input: unknown): input is CheckedImport {
  if (!input || typeof input !== 'object') return false;
  const { locale, namespace, changes } = input as Partial<CheckedImport>;
  if (
    !isFilePart(locale) || !isFilePart(namespace) ||
    !Array.isArray(changes) || !changes.length
  ) return false;

  const seen = new Set<string>();
  for (const change of changes) {
    if (
      !change || !isKey(change.key) || seen.has(change.key) ||
      !(change.expected === null || isText(change.expected)) || !isText(change.value)
    ) return false;
    seen.add(change.key);
  }
  return true;
}

interface ImportResult {
  supported: boolean;
  conflicts: string[];
  invalid: string[];
  created: number;
  updated: number;
}

/**
 * Neon HTTP cannot pause a transaction for application-side checks. One statement
 * locks existing rows in a stable order and gates every write on the whole file.
 * Inserts deliberately have no ON CONFLICT clause. If a missing row appears
 * concurrently, the unique constraint rolls back the entire statement.
 */
export async function checkedImport(
  db: Database,
  projectId: string,
  { locale, namespace, changes }: CheckedImport,
  userId: string | null
) {
  const rows = changes.map(({ key, expected, value }) => ({
    key, expected, value, tokens: extractPlaceholders(value),
  }));
  const result = await db.execute(sql`
    WITH scope AS (
      SELECT p.id, p.default_locale, ${locale} = p.default_locale AS source,
             ${locale} = ANY(p.supported_locales) AS supported, n.id AS namespace_id
      FROM projects p
      LEFT JOIN namespaces n ON n.project_id = p.id AND n.name = ${namespace}
      WHERE p.id = ${projectId}
      FOR SHARE OF p
    ), incoming AS (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
        AS r(key text, expected text, value text, tokens jsonb)
    ), locked_keys AS (
      SELECT k.id, k.key, k.is_archived, k.placeholders
      FROM scope s
      JOIN string_keys k ON k.project_id = s.id AND k.namespace_id = s.namespace_id
      JOIN incoming i ON i.key = k.key
      ORDER BY k.id FOR UPDATE OF k
    ), locked_values AS (
      SELECT t.id, t.string_key_id, t.locale, t.value
      FROM locked_keys k
      JOIN translations t ON t.string_key_id = k.id
      CROSS JOIN scope s
      WHERE t.locale IN (${locale}, s.default_locale)
      ORDER BY t.id FOR UPDATE OF t
    ), checked AS (
      SELECT i.*, k.id AS key_id, t.id AS translation_id,
             k.is_archived IS TRUE OR t.value IS DISTINCT FROM i.expected AS conflict,
             NOT s.source AND (original.id IS NULL OR NOT (k.placeholders <@ i.tokens)) AS invalid
      FROM incoming i CROSS JOIN scope s
      LEFT JOIN locked_keys k ON k.key = i.key
      LEFT JOIN locked_values t ON t.string_key_id = k.id AND t.locale = ${locale}
      LEFT JOIN locked_values original ON original.string_key_id = k.id AND original.locale = s.default_locale
      WHERE s.supported
    ), planned AS (
      SELECT * FROM checked
      WHERE value IS DISTINCT FROM expected
        AND NOT EXISTS (SELECT FROM checked WHERE conflict OR invalid)
    ), new_namespace AS (
      INSERT INTO namespaces (project_id, name)
      SELECT id, ${namespace} FROM scope
      WHERE namespace_id IS NULL AND EXISTS (SELECT FROM planned)
      RETURNING id
    ), new_keys AS (
      INSERT INTO string_keys (project_id, namespace_id, key, placeholders)
      SELECT s.id, coalesce(s.namespace_id, (SELECT id FROM new_namespace)), p.key, p.tokens
      FROM planned p CROSS JOIN scope s WHERE p.key_id IS NULL
      ORDER BY p.key
      RETURNING id, key
    ), updated_keys AS (
      UPDATE string_keys k SET placeholders = p.tokens, updated_at = now()
      FROM planned p CROSS JOIN scope s
      WHERE k.id = p.key_id AND s.source
    ), created AS (
      INSERT INTO translations (string_key_id, locale, value, status, updated_by)
      SELECT coalesce(p.key_id, k.id), ${locale}, p.value, 'draft', ${userId}::uuid
      FROM planned p LEFT JOIN new_keys k ON k.key = p.key
      WHERE p.translation_id IS NULL
      ORDER BY p.key
      RETURNING id
    ), updated AS (
      UPDATE translations t
      SET value = p.value, status = 'draft', version = t.version + 1,
          updated_at = now(), updated_by = ${userId}::uuid
      FROM planned p WHERE t.id = p.translation_id
      RETURNING id
    )
    SELECT supported,
           ARRAY(SELECT key FROM checked WHERE conflict ORDER BY key) AS conflicts,
           ARRAY(SELECT key FROM checked WHERE invalid ORDER BY key) AS invalid,
           (SELECT count(*)::int FROM created) AS created,
           (SELECT count(*)::int FROM updated) AS updated
    FROM scope
  `);
  return result.rows[0] as ImportResult | undefined;
}
