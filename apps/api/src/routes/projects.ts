import { Hono } from 'hono';
import { and, asc, desc, eq, isNull, sql, WithSubquery } from 'drizzle-orm';
import {
  apiKeys,
  apiKeyTypes,
  slackApprovalConnections,
  type ApiKeyType,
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
  normalizeLocale,
  requiredPlaceholders,
  runTranslationQa,
  unflattenMessages,
  type QaFinding,
} from '@lingopulse/core';
import {
  generateApiKey,
  requireCheckedWrite,
  requireProjectRole,
  requireProjectSecret,
  requireSyncRead,
  type AuthVariables,
} from '../lib/auth.js';
import { checkedImport, validCheckedImport } from '../lib/checkedImport.js';
import { createDb } from '../lib/db.js';
import { validBundlePart, validBundleNamespace } from '../lib/delivery.js';
import {
  maskSlackWebhookUrl,
  sendSlackNotification,
  validateSlackWebhookUrl,
} from '../lib/slack.js';
import type { Env } from '../types.js';

export const projectRoutes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
export const syncRoutes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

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
syncRoutes.get('/:projectId/overview', requireSyncRead, async (c) => {
  const projectId = c.req.param('projectId');
  const db = createDb(c.env.DATABASE_URL);

  // The CLI only needs sync configuration. Keep org and release data private.
  if (c.get('projectKeyType')?.startsWith('cli_')) {
    const [project] = await db.select({
      id: projects.id, defaultLocale: projects.defaultLocale, supportedLocales: projects.supportedLocales,
    }).from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!project) return c.json({ ok: false, error: 'Project not found' }, 404);
    const names = await db.select({ name: namespaces.name }).from(namespaces)
      .where(eq(namespaces.projectId, projectId));
    return c.json({ ok: true, project, namespaces: names });
  }

  const [project] = await db
    .select({
      id: projects.id,
      orgId: projects.orgId,
      name: projects.name,
      slug: projects.slug,
      deliveryKey: projects.deliveryKey,
      defaultLocale: projects.defaultLocale,
      supportedLocales: projects.supportedLocales,
      allowedOrigins: projects.allowedOrigins,
      slackWebhookUrl: projects.slackWebhookUrl,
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
    project: {
      id: project.id,
      orgId: project.orgId,
      name: project.name,
      slug: project.slug,
      deliveryKey: project.deliveryKey,
      defaultLocale: project.defaultLocale,
      supportedLocales: project.supportedLocales,
      allowedOrigins: project.allowedOrigins,
      slackWebhookMasked: maskSlackWebhookUrl(project.slackWebhookUrl),
      createdAt: project.createdAt,
    },
    environments: envRows,
    namespaces: nsRows,
    releases: recentReleases,
  });
});

interface UpdateProjectBody {
  name?: string;
  defaultLocale?: string;
  supportedLocales?: string[];
  allowedOrigins?: string[];
  /** Official Slack Incoming Webhook URL (`https://hooks.slack.com/services/...`), or `null`/`""` to disconnect. */
  slackWebhookUrl?: string | null;
}

/**
 * Updates project metadata, regional `supportedLocales`, `defaultLocale`, `allowedOrigins`,
 * and SSRF-validated `slackWebhookUrl`. Restricted to organization `owner` / `admin`.
 */
projectRoutes.patch(
  '/:projectId',
  requireProjectRole('owner', 'admin'),
  async (c) => {
    const projectId = c.req.param('projectId');
    const body = await c.req.json<UpdateProjectBody>().catch(() => null);
    if (!body) {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }

    const db = createDb(c.env.DATABASE_URL);
    const [existing] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);
    if (!existing) return c.json({ ok: false, error: 'Project not found' }, 404);

    const nextDefaultLocale = body.defaultLocale
      ? normalizeLocale(body.defaultLocale)
      : existing.defaultLocale;
    if (!nextDefaultLocale) {
      return c.json({ ok: false, error: 'Valid defaultLocale is required' }, 400);
    }

    let nextSupported = Array.isArray(body.supportedLocales)
      ? Array.from(
          new Set(
            body.supportedLocales
              .map((loc) => normalizeLocale(String(loc)))
              .filter(Boolean)
          )
        )
      : existing.supportedLocales;

    if (!nextSupported.includes(nextDefaultLocale)) {
      nextSupported = [nextDefaultLocale, ...nextSupported];
    }
    if (!nextSupported.every(validBundlePart)) {
      return c.json({ ok: false, error: 'Invalid locale for CDN delivery' }, 400);
    }

    const nextOrigins = Array.isArray(body.allowedOrigins)
      ? Array.from(
          new Set(body.allowedOrigins.map((o) => String(o).trim()).filter(Boolean))
        )
      : existing.allowedOrigins;

    let nextSlackWebhookUrl = existing.slackWebhookUrl;
    if (body.slackWebhookUrl !== undefined) {
      if (body.slackWebhookUrl === null || body.slackWebhookUrl.trim() === '') {
        nextSlackWebhookUrl = null;
      } else {
        const validation = validateSlackWebhookUrl(body.slackWebhookUrl);
        if (!validation.valid || !validation.normalized) {
          return c.json({ ok: false, error: validation.error ?? 'Invalid Slack webhook URL' }, 400);
        }
        nextSlackWebhookUrl = validation.normalized;
      }
    }

    // A new webhook must never inherit consent or account links from a prior channel.
    const rotating = body.slackWebhookUrl !== undefined && existing.slackWebhookUrl !== nextSlackWebhookUrl;
    const revoke = new WithSubquery(
      sql`DELETE FROM ${slackApprovalConnections} WHERE project_id = ${projectId} RETURNING id`,
      {}, 'revoked', true,
    );
    const [updated] = await (rotating ? db.with(revoke) : db)
      .update(projects)
      .set({
        name: body.name?.trim() || existing.name,
        defaultLocale: nextDefaultLocale,
        supportedLocales: nextSupported,
        allowedOrigins: nextOrigins,
        slackWebhookUrl: rotating ? nextSlackWebhookUrl : undefined,
      })
      .where(eq(projects.id, projectId))
      .returning({
        id: projects.id,
        orgId: projects.orgId,
        name: projects.name,
        slug: projects.slug,
        deliveryKey: projects.deliveryKey,
        defaultLocale: projects.defaultLocale,
        supportedLocales: projects.supportedLocales,
        allowedOrigins: projects.allowedOrigins,
        slackWebhookUrl: projects.slackWebhookUrl,
        createdAt: projects.createdAt,
      });

    if (!updated) return c.json({ ok: false, error: 'Update failed' }, 500);

    return c.json({
      ok: true,
      project: {
        id: updated.id,
        orgId: updated.orgId,
        name: updated.name,
        slug: updated.slug,
        deliveryKey: updated.deliveryKey,
        defaultLocale: updated.defaultLocale,
        supportedLocales: updated.supportedLocales,
        allowedOrigins: updated.allowedOrigins,
        slackWebhookMasked: maskSlackWebhookUrl(updated.slackWebhookUrl),
        createdAt: updated.createdAt,
      },
    });
  }
);

/**
 * Sends a test Slack notification using the project's saved webhook URL.
 */
projectRoutes.post(
  '/:projectId/webhooks/slack/test',
  requireProjectRole('owner', 'admin'),
  async (c) => {
    const projectId = c.req.param('projectId');
    const db = createDb(c.env.DATABASE_URL);
    const [project] = await db
      .select({
        name: projects.name,
        slug: projects.slug,
        slackWebhookUrl: projects.slackWebhookUrl,
      })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);

    if (!project) return c.json({ ok: false, error: 'Project not found' }, 404);
    if (!project.slackWebhookUrl) {
      return c.json(
        { ok: false, error: '저장된 Slack 웹훅 URL이 없습니다. 먼저 URL을 저장해 주세요.' },
        400
      );
    }

    const res = await sendSlackNotification(project.slackWebhookUrl, {
      title: `✅ [LingoPulse] ${project.name} Slack 알림 연결 테스트`,
      body: 'Slack 웹훅이 정상 연결되었습니다! 앞으로 OTA 배포, 롤백, 신규 DOM 잘림 QA, A/B 승자 승격 알림이 이 채널로 자동 전송됩니다.',
      fields: [
        { label: 'Project', value: `\`${project.slug}\`` },
        { label: 'Events', value: 'Release · Rollback · DOM Overflow QA · A/B Winner' },
      ],
      dashboardUrl: c.env.DASHBOARD_URL,
    });

    if (!res.sent) {
      return c.json(
        { ok: false, error: `Slack 테스트 발송 실패: ${res.error ?? 'Unknown error'}` },
        502
      );
    }

    return c.json({ ok: true, sent: true });
  }
);

/**
 * Seeds 5 realistic multi-locale starter strings (including Korean josa & CLDR pluralization)
 * so new users reach Time-to-First-Value in 10 seconds instead of facing an empty table.
 */
projectRoutes.post(
  '/:projectId/seed-sample',
  requireProjectRole('owner', 'admin', 'editor'),
  async (c) => {
    const projectId = c.req.param('projectId');
    const db = createDb(c.env.DATABASE_URL);

    const [project] = await db
      .select({
        id: projects.id,
        defaultLocale: projects.defaultLocale,
        supportedLocales: projects.supportedLocales,
      })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);
    if (!project) return c.json({ ok: false, error: 'Project not found' }, 404);

    const ns = await ensureNamespace(db, projectId, 'common');
    const starterKeys: Array<{
      key: string;
      contextNote: string;
      maxLength: number | null;
      placeholders: string[];
      samples: Record<string, string>;
    }> = [
      {
        key: 'checkout.cta',
        contextNote: 'Primary checkout button (Korean josa auto-handled)',
        maxLength: 42,
        placeholders: ['planName'],
        samples: {
          ko: '{planName}{planName|으로/로} 지금 시작하기',
          en: 'Start with {planName} now',
          ja: '{planName}で今すぐ始める',
          'zh-Hans': '立即开始使用 {planName}',
          'zh-Hant': '立即開始使用 {planName}',
          es: 'Comenzar con {planName} ahora',
          fr: 'Commencer avec {planName}',
          de: 'Jetzt mit {planName} starten',
          'pt-BR': 'Começar com {planName} agora',
          ar: 'ابدأ مع {planName} الآن',
        },
      },
      {
        key: 'billing.seats',
        contextNote: 'Zero-dep CLDR pluralization demo via Intl.PluralRules',
        maxLength: 48,
        placeholders: ['count'],
        samples: {
          ko: '팀원 {count}명 참여 중 (추가 과금 $0)',
          en: '{count|=0:No teammates yet/one:1 teammate active/other:# teammates active}',
          ja: 'メンバー{count}名が参加中',
          'zh-Hans': '当前已有 {count} 名成员',
          'zh-Hant': '目前已加入 {count} 位成員',
          es: '{count|=0:Sin miembros/one:1 miembro activo/other:# miembros activos}',
          fr: '{count|=0:Aucun membre/one:1 membre actif/other:# membres actifs}',
          de: '{count|=0:Keine Mitglieder/one:1 aktives Mitglied/other:# aktive Mitglieder}',
          'pt-BR': '{count|=0:Nenhum membro/one:1 membro ativo/other:# membros ativos}',
          ar: '{count|zero:لا يوجد أعضاء/one:عضو واحد/two:عضوان/few:# أعضاء/other:# عضو}',
        },
      },
      {
        key: 'hero.headline',
        contextNote: 'Main landing hero title',
        maxLength: 64,
        placeholders: [],
        samples: {
          ko: '재배포 없이 문구를 바꾸세요',
          en: 'Ship copy updates without redeploying',
          ja: '再デプロイなしで文言を更新',
          'zh-Hans': '无需重新部署即可更新文案',
          'zh-Hant': '無需重新部署即可更新文案',
          es: 'Actualiza textos sin redesplegar',
          fr: 'Mettez à jour vos textes sans redéployer',
          de: 'Texte ohne Redeploy aktualisieren',
          'pt-BR': 'Atualize textos sem novo deploy',
          ar: 'حدّث النصوص دون إعادة النشر',
        },
      },
      {
        key: 'nav.pricing',
        contextNote: 'Top navigation bar link',
        maxLength: 20,
        placeholders: [],
        samples: {
          ko: '요금제',
          en: 'Pricing',
          ja: '料金プラン',
          'zh-Hans': '价格',
          'zh-Hant': '方案價格',
          es: 'Precios',
          fr: 'Tarifs',
          de: 'Preise',
          'pt-BR': 'Preços',
          ar: 'الأسعار',
        },
      },
      {
        key: 'toast.saved',
        contextNote: 'Confirmation banner after saving changes',
        maxLength: 40,
        placeholders: ['itemName'],
        samples: {
          ko: '{itemName}{itemName|이/가} 저장되었습니다.',
          en: '{itemName} has been saved.',
          ja: '{itemName}を保存しました。',
          'zh-Hans': '已保存 {itemName}。',
          'zh-Hant': '已儲存 {itemName}。',
          es: '{itemName} se ha guardado.',
          fr: '{itemName} a été enregistré.',
          de: '{itemName} wurde gespeichert.',
          'pt-BR': '{itemName} foi salvo.',
          ar: 'تم حفظ {itemName}.',
        },
      },
    ];

    let seededCount = 0;
    for (const item of starterKeys) {
      let [keyRow] = await db
        .select()
        .from(stringKeys)
        .where(and(eq(stringKeys.namespaceId, ns.id), eq(stringKeys.key, item.key)))
        .limit(1);

      if (!keyRow) {
        [keyRow] = await db
          .insert(stringKeys)
          .values({
            projectId,
            namespaceId: ns.id,
            key: item.key,
            contextNote: item.contextNote,
            maxLength: item.maxLength,
            placeholders: item.placeholders,
          })
          .returning();
      }
      if (!keyRow) continue;

      for (const locale of project.supportedLocales) {
        const base = locale.split('-')[0]?.toLowerCase() ?? locale;
        const val = item.samples[locale] ?? item.samples[base] ?? item.samples.en;
        if (!val) continue;
        await db
          .insert(translations)
          .values({
            stringKeyId: keyRow.id,
            locale,
            value: val,
            status: 'approved',
          })
          .onConflictDoNothing();
      }
      seededCount += 1;
    }

    return c.json({ ok: true, seededCount }, 201);
  }
);

/**
 * List all active string keys with their translations and live placeholder QA warnings.
 */
syncRoutes.get('/:projectId/strings', requireSyncRead, async (c) => {
  const projectId = c.req.param('projectId');
  const namespaceFilter = c.req.query('namespace');
  const db = createDb(c.env.DATABASE_URL);
  const keyType = c.get('projectKeyType');
  const cli = keyType?.startsWith('cli_');

  const [projectRow] = cli ? [] : await db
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
    cli ? [] : db.select().from(glossaryTerms).where(eq(glossaryTerms.projectId, projectId)),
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
    if (cli) {
      return {
        namespace: k.namespace,
        key: k.key,
        placeholders: expected,
        translations: Object.fromEntries(Object.entries(locMap).map(([locale, entry]) => [locale, { value: entry.value }])),
      };
    }
    const sourceText = locMap[defaultLocale]?.value ?? '';
    const missingPlaceholders: Record<string, string[]> = {};
    const findings: Record<string, QaFinding[]> = {};

    for (const [locale, entry] of Object.entries(locMap)) {
      const localeFindings = runTranslationQa({
        sourceText,
        targetText: entry.value,
        targetLocale: locale,
        expectedPlaceholders: expected,
        maxLength: k.maxLength,
        glossary,
      });
      if (localeFindings.length > 0) {
        findings[locale] = localeFindings;
        // Keep the editor's inline errors identical to the QA Center findings.
        const missing = localeFindings.find((f) => f.type === 'placeholder_mismatch')?.metadata?.missing;
        if (Array.isArray(missing)) missingPlaceholders[locale] = missing;
      }
    }

    return {
      ...k,
      // CLI 0.3.0 also accepts full Secret keys and expects the stored bare names.
      placeholders: keyType === 'secret' ? expected : requiredPlaceholders(sourceText, expected),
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
  if (!validBundleNamespace(body.namespace ?? 'common') || !Object.keys(body.translations).every(validBundlePart)) {
    return c.json({ ok: false, error: 'Invalid locale or namespace for CDN delivery' }, 400);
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

/** Conditional, file-atomic import for CLI users. Never falls back to the dashboard upsert. */
syncRoutes.post(
  '/:projectId/import/checked',
  requireCheckedWrite,
  async (c) => {
    const body = await c.req.json<unknown>().catch(() => null);
    if (!validCheckedImport(body)) {
      return c.json({ ok: false, error: 'Invalid locale, namespace or changes' }, 400);
    }
    try {
      const result = await checkedImport(
        createDb(c.env.DATABASE_URL), c.req.param('projectId'), body,
        c.get('authUser')?.userId ?? null
      );
      if (!result) return c.json({ ok: false, error: 'Project not found' }, 404);
      if (!result.supported) return c.json({ ok: false, error: 'Unsupported locale' }, 400);
      const { conflicts, invalid, created, updated } = result;
      if (conflicts.length) {
        return c.json({ ok: false, error: 'Archived or changed keys', conflicts }, 409);
      }
      if (invalid.length) {
        return c.json({ ok: false, error: 'Missing source or required placeholders', keys: invalid }, 422);
      }
      return c.json({ ok: true, created, updated });
    } catch (error) {
      // Never echo database diagnostics, which may include translation contents.
      const code = error instanceof Error && 'code' in error ? error.code : undefined;
      if (code === '23505' || code === '40001' || code === '40P01') {
        return c.json({ ok: false, error: 'Concurrent change, refresh and retry', conflicts: [] }, 409);
      }
      if (code === '54000') return c.json({ ok: false, error: 'Key too large' }, 400);
      return c.json({ ok: false, error: 'Failed to import translations' }, 500);
    }
  }
);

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
  if (!validBundleNamespace(body.namespace ?? 'common') || !validBundlePart(body.locale)) {
    return c.json({ ok: false, error: 'Invalid locale or namespace for CDN delivery' }, 400);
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
syncRoutes.get('/:projectId/export', requireSyncRead, async (c) => {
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
  keyType: ApiKeyType;
  envTag?: 'live' | 'stg' | 'dev';
  environmentId?: string;
}

projectRoutes.post(
  '/:projectId/keys',
  requireProjectRole('owner', 'admin'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const body = await c.req.json<CreateKeyBody>().catch(() => null);
  if (typeof body?.name !== 'string' || !body.name.trim() || !apiKeyTypes.includes(body.keyType)) {
    return c.json({ ok: false, error: 'name and valid keyType required' }, 400);
  }
  if (body.keyType.startsWith('cli_') && (body.environmentId !== undefined || body.envTag !== undefined)) {
    return c.json({ ok: false, error: 'CLI keys sync project drafts across environments' }, 400);
  }
  if (body.envTag !== undefined && !['live', 'stg', 'dev'].includes(body.envTag)) {
    return c.json({ ok: false, error: 'Invalid key environment tag' }, 400);
  }

  const generated = await generateApiKey(body.keyType, body.envTag ?? 'live');
  const db = createDb(c.env.DATABASE_URL);

  const [created] = await db
    .insert(apiKeys)
    .values({
      projectId,
      environmentId: body.environmentId ?? null,
      name: body.name.trim(),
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

  c.header('Cache-Control', 'no-store');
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
