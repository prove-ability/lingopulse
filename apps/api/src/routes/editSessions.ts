import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import { namespaces, projects, stringKeys, translations } from '@lingopulse/db';
import { extractPlaceholders } from '@lingopulse/core';
import {
  requireProjectRole,
  requireProjectSecret,
  type AuthVariables,
} from '../lib/auth.js';
import { createDb } from '../lib/db.js';
import { validBundlePart, validBundleNamespace } from '../lib/delivery.js';
import {
  signEditSessionToken,
  verifyEditSessionToken,
} from '../lib/editSession.js';
import type { Env } from '../types.js';

export const projectEditSessionRoutes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
projectEditSessionRoutes.use('/:projectId/*', requireProjectSecret);

interface CreateSessionBody {
  allowedOrigin?: string;
  ttlSeconds?: number;
}

/**
 * Dashboard calls this to mint a short-lived (default 30m) in-context edit token.
 */
projectEditSessionRoutes.post(
  '/:projectId/edit-sessions',
  requireProjectRole('owner', 'admin', 'editor'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const secret = c.env.EDIT_SESSION_SECRET;
  if (!secret || secret.length < 16) {
    return c.json(
      { ok: false, error: 'EDIT_SESSION_SECRET is not configured on the API server' },
      500
    );
  }

  const body = await c.req.json<CreateSessionBody>().catch(() => ({} as CreateSessionBody));
  const ttl = Math.min(Math.max(body.ttlSeconds ?? 1800, 60), 3600);

  const { token, expiresAt } = await signEditSessionToken(
    {
      projectId,
      allowedOrigin: body.allowedOrigin?.trim() || undefined,
      ttlSeconds: ttl,
    },
    secret
  );

  return c.json({ ok: true, token, expiresAt }, 201);
});

export const publicEditSessionRoutes = new Hono<{ Bindings: Env }>();

interface InlineSaveBody {
  namespace?: string;
  key: string;
  locale: string;
  value: string;
}

/**
 * In-context overlay calls this with `x-lp-edit-token` to save a copy edit directly
 * from a live web page without ever exposing `sk_*` to the browser.
 */
publicEditSessionRoutes.put('/strings', async (c) => {
  const secret = c.env.EDIT_SESSION_SECRET;
  const token = c.req.header('x-lp-edit-token')?.trim();
  if (!secret || !token) {
    return c.json({ ok: false, error: 'Edit session token required' }, 401);
  }

  const payload = await verifyEditSessionToken(token, secret);
  if (!payload) {
    return c.json({ ok: false, error: 'Invalid or expired edit session token' }, 401);
  }

  const origin = c.req.header('origin');
  if (payload.allowedOrigin && origin && origin !== payload.allowedOrigin) {
    return c.json({ ok: false, error: 'Origin mismatch for edit session' }, 403);
  }

  const body = await c.req.json<InlineSaveBody>().catch(() => null);
  if (!body?.key || !body.locale || typeof body.value !== 'string') {
    return c.json({ ok: false, error: 'key, locale, and value are required' }, 400);
  }

  const db = createDb(c.env.DATABASE_URL);
  const [project] = await db
    .select({ defaultLocale: projects.defaultLocale, allowedOrigins: projects.allowedOrigins })
    .from(projects)
    .where(eq(projects.id, payload.projectId))
    .limit(1);
  if (!project) return c.json({ ok: false, error: 'Project not found' }, 404);

  if (
    origin &&
    project.allowedOrigins.length > 0 &&
    !project.allowedOrigins.includes(origin)
  ) {
    return c.json({ ok: false, error: 'Origin not in project allowlist' }, 403);
  }

  const nsName = body.namespace?.trim() || 'common';
  if (!validBundleNamespace(nsName) || !validBundlePart(body.locale)) {
    return c.json({ ok: false, error: 'Invalid locale or namespace for CDN delivery' }, 400);
  }
  let [ns] = await db
    .select()
    .from(namespaces)
    .where(and(eq(namespaces.projectId, payload.projectId), eq(namespaces.name, nsName)))
    .limit(1);
  if (!ns) {
    [ns] = await db
      .insert(namespaces)
      .values({ projectId: payload.projectId, name: nsName })
      .returning();
  }
  if (!ns) return c.json({ ok: false, error: 'Failed to resolve namespace' }, 500);

  let [keyRow] = await db
    .select()
    .from(stringKeys)
    .where(and(eq(stringKeys.namespaceId, ns.id), eq(stringKeys.key, body.key)))
    .limit(1);

  const isDefault = body.locale === project.defaultLocale;
  if (!keyRow) {
    [keyRow] = await db
      .insert(stringKeys)
      .values({
        projectId: payload.projectId,
        namespaceId: ns.id,
        key: body.key,
        placeholders: isDefault ? extractPlaceholders(body.value) : [],
      })
      .returning();
  } else if (isDefault) {
    await db
      .update(stringKeys)
      .set({ placeholders: extractPlaceholders(body.value), updatedAt: new Date() })
      .where(eq(stringKeys.id, keyRow.id));
  }
  if (!keyRow) return c.json({ ok: false, error: 'Failed to save key' }, 500);

  await db
    .insert(translations)
    .values({
      stringKeyId: keyRow.id,
      locale: body.locale,
      value: body.value,
      status: 'draft',
    })
    .onConflictDoUpdate({
      target: [translations.stringKeyId, translations.locale],
      set: { value: body.value, updatedAt: new Date() },
    });

  return c.json({
    ok: true,
    namespace: nsName,
    key: body.key,
    locale: body.locale,
    value: body.value,
  });
});
