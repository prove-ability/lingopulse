import { Hono } from 'hono';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import {
  apiKeys,
  environments,
  glossaryTerms,
  namespaces,
  projects,
  releases,
  stringKeys,
  translations,
} from '@lingopulse/db';
import {
  extractPlaceholders,
  flattenMessages,
  runTranslationQa,
  unflattenMessages,
  type QaFinding,
} from '@lingopulse/core';
import {
  generateApiKey,
  requireProjectRole,
  requireProjectSecret,
  type AuthVariables,
} from '../lib/auth.js';
import { createDb } from '../lib/db.js';
import type { Env } from '../types.js';

export const projectRoutes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

projectRoutes.use('/:projectId/*', requireProjectSecret);

async function ensureNamespace(
  db: ReturnType<typeof createDb>,
  projectId: string,
  name: string
) {
  const [existing] = await db
    .select()
    .from(namespaces)
    .where(and(eq(namespaces.projectId, projectId), eq(namespaces.name, name)))
    .limit(1);
  if (existing) return existing;

  const [created] = await db
    .insert(namespaces)
    .values({ projectId, name })
    .returning();
  return created!;
}

/**
 * Project overview: metadata, environments, namespaces, and recent releases.
 */
projectRoutes.get('/:projectId/overview', async (c) => {
  const projectId = c.req.param('projectId');
  const db = createDb(c.env.DATABASE_URL);

  const [project] = await db
    .select({
      id: projects.id,
      orgId: projects.orgId,
      name: projects.name,
      slug: projects.slug,
      defaultLocale: projects.defaultLocale,
      supportedLocales: projects.supportedLocales,
      allowedOrigins: projects.allowedOrigins,
      createdAt: projects.createdAt,
    })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  if (!project) return c.json({ ok: false, error: 'Project not found' }, 404);

  const [envRows, nsRows] = await Promise.all([
    db.select().from(environments).where(eq(environments.projectId, projectId)),
    db.select().from(namespaces).where(eq(namespaces.projectId, projectId)),
  ]);

  const recentReleases = await db
    .select({
      id: releases.id,
      environmentId: releases.environmentId,
      versionNumber: releases.versionNumber,
      notes: releases.notes,
      publishedAt: releases.publishedAt,
    })
    .from(releases)
    .innerJoin(environments, eq(releases.environmentId, environments.id))
    .where(eq(environments.projectId, projectId))
    .orderBy(desc(releases.publishedAt))
    .limit(20);

  return c.json({
    ok: true,
    project,
    environments: envRows,
    namespaces: nsRows,
    releases: recentReleases,
  });
});

/**
 * List all active string keys with their translations and live placeholder QA warnings.
 */
projectRoutes.get('/:projectId/strings', async (c) => {
  const projectId = c.req.param('projectId');
  const namespaceFilter = c.req.query('namespace');
  const db = createDb(c.env.DATABASE_URL);

  const [projectRow] = await db
    .select({ defaultLocale: projects.defaultLocale })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  const defaultLocale = projectRow?.defaultLocale ?? 'ko';

  const [keyRows, transRows, glossary] = await Promise.all([
    db
      .select({
        id: stringKeys.id,
        namespace: namespaces.name,
        key: stringKeys.key,
        contextNote: stringKeys.contextNote,
        maxLength: stringKeys.maxLength,
        placeholders: stringKeys.placeholders,
        lastSeenAt: stringKeys.lastSeenAt,
        updatedAt: stringKeys.updatedAt,
      })
      .from(stringKeys)
      .innerJoin(namespaces, eq(stringKeys.namespaceId, namespaces.id))
      .where(
        namespaceFilter
          ? and(
              eq(stringKeys.projectId, projectId),
              eq(stringKeys.isArchived, false),
              eq(namespaces.name, namespaceFilter)
            )
          : and(eq(stringKeys.projectId, projectId), eq(stringKeys.isArchived, false))
      )
      .orderBy(asc(namespaces.name), asc(stringKeys.key)),
    db
      .select({
        stringKeyId: translations.stringKeyId,
        locale: translations.locale,
        value: translations.value,
        status: translations.status,
        version: translations.version,
        updatedAt: translations.updatedAt,
      })
      .from(translations)
      .innerJoin(stringKeys, eq(translations.stringKeyId, stringKeys.id))
      .where(and(eq(stringKeys.projectId, projectId), eq(stringKeys.isArchived, false))),
    db.select().from(glossaryTerms).where(eq(glossaryTerms.projectId, projectId)),
  ]);

  const transByKey = new Map<string, Record<string, { value: string; status: string; version: number }>>();
  for (const row of transRows) {
    const map = transByKey.get(row.stringKeyId) ?? {};
    map[row.locale] = { value: row.value, status: row.status, version: row.version };
    transByKey.set(row.stringKeyId, map);
  }

  const items = keyRows.map((k) => {
    const expected = Array.isArray(k.placeholders) ? k.placeholders : [];
    const locMap = transByKey.get(k.id) ?? {};
    const sourceText = locMap[defaultLocale]?.value ?? '';
    const missingPlaceholders: Record<string, string[]> = {};
    const findings: Record<string, QaFinding[]> = {};

    for (const [locale, entry] of Object.entries(locMap)) {
      const actual = extractPlaceholders(entry.value);
      const missing = expected.filter((token) => !actual.includes(token));
      if (missing.length > 0) {
        missingPlaceholders[locale] = missing;
      }

      const localeFindings = runTranslationQa({
        sourceText: sourceText || entry.value,
        targetText: entry.value,
        targetLocale: locale,
        expectedPlaceholders: expected,
        maxLength: k.maxLength,
        glossary,
      });
      if (localeFindings.length > 0) {
        findings[locale] = localeFindings;
      }
    }

    return {
      ...k,
      translations: locMap,
      qa: {
        missingPlaceholders,
        findings,
      },
    };
  });

  return c.json({ ok: true, items });
});

interface UpsertStringBody {
  namespace?: string;
  key: string;
  contextNote?: string;
  maxLength?: number | null;
  placeholders?: string[];
  translations: Record<string, string>;
}

/**
 * Creates or updates a string key and its localized values.
 */
projectRoutes.put(
  '/:projectId/strings',
  requireProjectRole('owner', 'admin', 'editor'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const body = await c.req.json<UpsertStringBody>().catch(() => null);
  if (!body?.key || !body.translations || Object.keys(body.translations).length === 0) {
    return c.json({ ok: false, error: 'key and translations map are required' }, 400);
  }

  const db = createDb(c.env.DATABASE_URL);
  const [project] = await db
    .select({ defaultLocale: projects.defaultLocale })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) return c.json({ ok: false, error: 'Project not found' }, 404);

  const ns = await ensureNamespace(db, projectId, body.namespace ?? 'common');
  const defaultText = body.translations[project.defaultLocale];
  const derivedPlaceholders =
    body.placeholders ?? (defaultText !== undefined ? extractPlaceholders(defaultText) : undefined);

  const [existingKey] = await db
    .select()
    .from(stringKeys)
    .where(and(eq(stringKeys.namespaceId, ns.id), eq(stringKeys.key, body.key)))
    .limit(1);

  let keyRecord = existingKey;
  if (!keyRecord) {
    [keyRecord] = await db
      .insert(stringKeys)
      .values({
        projectId,
        namespaceId: ns.id,
        key: body.key,
        contextNote: body.contextNote ?? null,
        maxLength: body.maxLength ?? null,
        placeholders: derivedPlaceholders ?? [],
      })
      .returning();
  } else {
    [keyRecord] = await db
      .update(stringKeys)
      .set({
        isArchived: false,
        contextNote: body.contextNote !== undefined ? body.contextNote : keyRecord.contextNote,
        maxLength: body.maxLength !== undefined ? body.maxLength : keyRecord.maxLength,
        placeholders:
          derivedPlaceholders !== undefined ? derivedPlaceholders : keyRecord.placeholders,
        updatedAt: new Date(),
      })
      .where(eq(stringKeys.id, keyRecord.id))
      .returning();
  }

  if (!keyRecord) return c.json({ ok: false, error: 'Failed to save string key' }, 500);

  for (const [locale, value] of Object.entries(body.translations)) {
    const [existingTrans] = await db
      .select({ id: translations.id, version: translations.version })
      .from(translations)
      .where(and(eq(translations.stringKeyId, keyRecord.id), eq(translations.locale, locale)))
      .limit(1);

    if (!existingTrans) {
      await db.insert(translations).values({
        stringKeyId: keyRecord.id,
        locale,
        value,
        status: 'draft',
      });
    } else {
      await db
        .update(translations)
        .set({
          value,
          version: existingTrans.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(translations.id, existingTrans.id));
    }
  }

  return c.json({ ok: true, id: keyRecord.id, namespace: ns.name, key: keyRecord.key });
});

projectRoutes.delete(
  '/:projectId/strings/:keyId',
  requireProjectRole('owner', 'admin', 'editor'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const keyId = c.req.param('keyId');
  const db = createDb(c.env.DATABASE_URL);

  const [archived] = await db
    .update(stringKeys)
    .set({ isArchived: true, updatedAt: new Date() })
    .where(and(eq(stringKeys.id, keyId), eq(stringKeys.projectId, projectId)))
    .returning({ id: stringKeys.id });

  if (!archived) return c.json({ ok: false, error: 'String key not found' }, 404);
  return c.json({ ok: true, archivedId: archived.id });
});

interface ImportBody {
  locale: string;
  namespace?: string;
  messages: Record<string, unknown>;
}

/**
 * Bulk imports nested (i18next) or flat JSON messages for a (locale, namespace).
 */
projectRoutes.post(
  '/:projectId/import',
  requireProjectRole('owner', 'admin', 'editor'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const body = await c.req.json<ImportBody>().catch(() => null);
  if (!body?.locale || !body.messages || typeof body.messages !== 'object') {
    return c.json({ ok: false, error: 'locale and messages object are required' }, 400);
  }

  const db = createDb(c.env.DATABASE_URL);
  const [project] = await db
    .select({ defaultLocale: projects.defaultLocale })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) return c.json({ ok: false, error: 'Project not found' }, 404);

  const ns = await ensureNamespace(db, projectId, body.namespace ?? 'common');
  const flat = flattenMessages(body.messages);
  const isDefaultLocale = body.locale === project.defaultLocale;

  let imported = 0;
  for (const [key, value] of Object.entries(flat)) {
    const placeholders = extractPlaceholders(value);
    const [existingKey] = await db
      .select()
      .from(stringKeys)
      .where(and(eq(stringKeys.namespaceId, ns.id), eq(stringKeys.key, key)))
      .limit(1);

    let keyId = existingKey?.id;
    if (!existingKey) {
      const [inserted] = await db
        .insert(stringKeys)
        .values({
          projectId,
          namespaceId: ns.id,
          key,
          placeholders: isDefaultLocale ? placeholders : [],
        })
        .returning({ id: stringKeys.id });
      keyId = inserted?.id;
    } else if (isDefaultLocale) {
      await db
        .update(stringKeys)
        .set({ placeholders, isArchived: false, updatedAt: new Date() })
        .where(eq(stringKeys.id, existingKey.id));
    }

    if (!keyId) continue;

    await db
      .insert(translations)
      .values({
        stringKeyId: keyId,
        locale: body.locale,
        value,
        status: 'draft',
      })
      .onConflictDoUpdate({
        target: [translations.stringKeyId, translations.locale],
        set: { value, updatedAt: new Date() },
      });

    imported += 1;
  }

  return c.json({ ok: true, namespace: ns.name, locale: body.locale, imported });
});

/**
 * Exports messages for a (locale, namespace) in either flat or nested (i18next) format.
 */
projectRoutes.get('/:projectId/export', async (c) => {
  const projectId = c.req.param('projectId');
  const locale = c.req.query('locale') ?? 'ko';
  const namespace = c.req.query('namespace') ?? 'common';
  const format = c.req.query('format') ?? 'nested';

  const db = createDb(c.env.DATABASE_URL);
  const rows = await db
    .select({
      key: stringKeys.key,
      value: translations.value,
    })
    .from(translations)
    .innerJoin(stringKeys, eq(translations.stringKeyId, stringKeys.id))
    .innerJoin(namespaces, eq(stringKeys.namespaceId, namespaces.id))
    .where(
      and(
        eq(stringKeys.projectId, projectId),
        eq(stringKeys.isArchived, false),
        eq(namespaces.name, namespace),
        eq(translations.locale, locale)
      )
    );

  const flat: Record<string, string> = {};
  for (const row of rows) {
    flat[row.key] = row.value;
  }

  return c.json({
    ok: true,
    locale,
    namespace,
    format,
    messages: format === 'flat' ? flat : unflattenMessages(flat),
  });
});

/**
 * API Keys management (prefix + metadata only; hashes are never returned).
 */
projectRoutes.get('/:projectId/keys', async (c) => {
  const projectId = c.req.param('projectId');
  const db = createDb(c.env.DATABASE_URL);

  const rows = await db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      keyType: apiKeys.keyType,
      keyPrefix: apiKeys.keyPrefix,
      environmentId: apiKeys.environmentId,
      lastUsedAt: apiKeys.lastUsedAt,
      createdAt: apiKeys.createdAt,
    })
    .from(apiKeys)
    .where(and(eq(apiKeys.projectId, projectId), isNull(apiKeys.revokedAt)))
    .orderBy(desc(apiKeys.createdAt));

  return c.json({ ok: true, keys: rows });
});

interface CreateKeyBody {
  name: string;
  keyType: 'publishable' | 'secret';
  envTag?: 'live' | 'stg' | 'dev';
  environmentId?: string;
}

projectRoutes.post(
  '/:projectId/keys',
  requireProjectRole('owner', 'admin'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const body = await c.req.json<CreateKeyBody>().catch(() => null);
  if (!body?.name || (body.keyType !== 'publishable' && body.keyType !== 'secret')) {
    return c.json({ ok: false, error: 'name and valid keyType required' }, 400);
  }

  const generated = await generateApiKey(body.keyType, body.envTag ?? 'live');
  const db = createDb(c.env.DATABASE_URL);

  const [created] = await db
    .insert(apiKeys)
    .values({
      projectId,
      environmentId: body.environmentId ?? null,
      name: body.name,
      keyType: body.keyType,
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
    })
    .returning({
      id: apiKeys.id,
      name: apiKeys.name,
      keyType: apiKeys.keyType,
      keyPrefix: apiKeys.keyPrefix,
      createdAt: apiKeys.createdAt,
    });

  return c.json({ ok: true, key: created, rawKey: generated.rawKey }, 201);
});

projectRoutes.delete(
  '/:projectId/keys/:keyId',
  requireProjectRole('owner', 'admin'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const keyId = c.req.param('keyId');
  const db = createDb(c.env.DATABASE_URL);

  const [revoked] = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.projectId, projectId)))
    .returning({ id: apiKeys.id });

  if (!revoked) return c.json({ ok: false, error: 'API key not found' }, 404);
  return c.json({ ok: true, revokedId: revoked.id });
});
