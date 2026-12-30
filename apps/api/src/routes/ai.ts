import { Hono } from 'hono';
import { and, eq, sql } from 'drizzle-orm';
import {
  glossaryTerms,
  namespaces,
  organizations,
  projects,
  stringKeys,
  translations,
} from '@lingopulse/db';
import { runTranslationQa } from '@lingopulse/core';
import { translateBatchWithAi, type AiProviderName } from '../lib/ai.js';
import {
  requireProjectRole,
  requireProjectSecret,
  type AuthVariables,
} from '../lib/auth.js';
import { createDb } from '../lib/db.js';
import { validBundlePart } from '../lib/delivery.js';
import type { Env } from '../types.js';

export const aiRoutes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

aiRoutes.use('/:projectId/*', requireProjectSecret);

interface AiTranslateBody {
  targetLocale: string;
  provider?: AiProviderName;
  model?: string;
  toneRule?: string;
  /** Optional explicit string_key IDs; when omitted, translates all untranslated keys. */
  keyIds?: string[];
  /** When true, returns generated drafts without writing to Neon DB. */
  dryRun?: boolean;
}

/**
 * Batch context-aware AI translation with glossary/tone injection, BYOK support (`x-lp-ai-key`),
 * and organization monthly credit limit protection.
 */
aiRoutes.post(
  '/:projectId/ai/translate',
  requireProjectRole('owner', 'admin', 'editor'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const body = await c.req.json<AiTranslateBody>().catch(() => null);
  if (!validBundlePart(body?.targetLocale)) {
    return c.json({ ok: false, error: 'Valid targetLocale is required' }, 400);
  }

  const provider: AiProviderName = body.provider ?? 'gemini';
  const byokKey = c.req.header('x-lp-ai-key')?.trim();
  const platformKey =
    provider === 'gemini' ? c.env.GEMINI_API_KEY : c.env.OPENAI_API_KEY;
  const apiKey = byokKey || platformKey;

  if (!apiKey) {
    return c.json(
      {
        ok: false,
        error: `AI API 키가 없습니다. 요청 헤더(x-lp-ai-key)로 BYOK 키를 전달하거나 서버에 ${provider === 'gemini' ? 'GEMINI_API_KEY' : 'OPENAI_API_KEY'}를 설정하세요.`,
      },
      400
    );
  }

  const db = createDb(c.env.DATABASE_URL);
  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) return c.json({ ok: false, error: 'Project not found' }, 404);

  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, project.orgId))
    .limit(1);
  if (!org) return c.json({ ok: false, error: 'Organization not found' }, 404);

  const [keyRows, transRows, glossary] = await Promise.all([
    db
      .select({
        id: stringKeys.id,
        namespace: namespaces.name,
        key: stringKeys.key,
        contextNote: stringKeys.contextNote,
        maxLength: stringKeys.maxLength,
        placeholders: stringKeys.placeholders,
      })
      .from(stringKeys)
      .innerJoin(namespaces, eq(stringKeys.namespaceId, namespaces.id))
      .where(and(eq(stringKeys.projectId, projectId), eq(stringKeys.isArchived, false))),
    db
      .select({
        stringKeyId: translations.stringKeyId,
        locale: translations.locale,
        value: translations.value,
      })
      .from(translations)
      .innerJoin(stringKeys, eq(translations.stringKeyId, stringKeys.id))
      .where(and(eq(stringKeys.projectId, projectId), eq(stringKeys.isArchived, false))),
    db.select().from(glossaryTerms).where(eq(glossaryTerms.projectId, projectId)),
  ]);

  const transByKey = new Map<string, Record<string, string>>();
  for (const row of transRows) {
    const map = transByKey.get(row.stringKeyId) ?? {};
    map[row.locale] = row.value;
    transByKey.set(row.stringKeyId, map);
  }

  const requestedSet = body.keyIds ? new Set(body.keyIds) : null;
  const candidates = keyRows.filter((k) => {
    const map = transByKey.get(k.id) ?? {};
    const hasSource = Boolean(map[project.defaultLocale]);
    if (!hasSource) return false;
    if (requestedSet) return requestedSet.has(k.id);
    // Default mode: only translate keys missing the targetLocale
    return !map[body.targetLocale];
  });

  if (candidates.length === 0) {
    return c.json({
      ok: true,
      translatedCount: 0,
      results: [],
      message: '번역할 미번역 키가 없습니다.',
    });
  }

  // Cap single batch to 50 keys so Worker stays well within execution limits
  const batch = candidates.slice(0, 50);

  // Enforce monthly credit limit when using platform key (BYOK is unlimited)
  if (!byokKey && org.aiCreditsUsed + batch.length > org.aiCreditsLimit) {
    return c.json(
      {
        ok: false,
        error: `월 AI 번역 크레딧 한도 초과 (${org.aiCreditsUsed}/${org.aiCreditsLimit}). BYOK 키를 입력하거나 플랜을 업그레이드하세요.`,
      },
      402
    );
  }

  const aiItems = batch.map((k) => ({
    key: `${k.namespace}:${k.key}`,
    sourceText: transByKey.get(k.id)?.[project.defaultLocale] ?? '',
    contextNote: k.contextNote,
    maxLength: k.maxLength,
    placeholders: Array.isArray(k.placeholders) ? k.placeholders : [],
  }));

  const aiResult = await translateBatchWithAi({
    provider,
    apiKey,
    model: body.model,
    sourceLocale: project.defaultLocale,
    targetLocale: body.targetLocale,
    items: aiItems,
    glossary,
    toneRule: body.toneRule,
  });

  const results: Array<{
    keyId: string;
    key: string;
    translated: string;
    qaFindings: ReturnType<typeof runTranslationQa>;
  }> = [];

  for (const k of batch) {
    const compositeKey = `${k.namespace}:${k.key}`;
    const translated = aiResult.translations[compositeKey];
    if (!translated) continue;

    const sourceText = transByKey.get(k.id)?.[project.defaultLocale] ?? '';
    const qaFindings = runTranslationQa({
      sourceText,
      targetText: translated,
      targetLocale: body.targetLocale,
      expectedPlaceholders: Array.isArray(k.placeholders) ? k.placeholders : [],
      maxLength: k.maxLength,
      glossary,
    });

    if (!body.dryRun) {
      await db
        .insert(translations)
        .values({
          stringKeyId: k.id,
          locale: body.targetLocale,
          value: translated,
          status: 'draft',
        })
        .onConflictDoUpdate({
          target: [translations.stringKeyId, translations.locale],
          set: { value: translated, status: 'draft', updatedAt: new Date() },
        });
    }

    results.push({ keyId: k.id, key: compositeKey, translated, qaFindings });
  }

  if (!byokKey && !body.dryRun && results.length > 0) {
    await db
      .update(organizations)
      .set({ aiCreditsUsed: sql`${organizations.aiCreditsUsed} + ${results.length}` })
      .where(eq(organizations.id, org.id));
  }

  return c.json({
    ok: true,
    provider: aiResult.provider,
    model: aiResult.model,
    usedByok: Boolean(byokKey),
    dryRun: Boolean(body.dryRun),
    translatedCount: results.length,
    results,
  });
});
