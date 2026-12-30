import { Hono } from 'hono';
import { and, desc, eq } from 'drizzle-orm';
import { normalizeLocale } from '@lingopulse/core';
import {
  apiKeys,
  environments,
  namespaces,
  orgMembers,
  organizations,
  projects,
} from '@lingopulse/db';
import {
  generateApiKey,
  requireAdminOrUser,
  type AuthVariables,
} from '../lib/auth.js';
import { createDb } from '../lib/db.js';
import { validBundlePart } from '../lib/delivery.js';
import { maskSlackWebhookUrl } from '../lib/slack.js';
import type { Env } from '../types.js';

export const adminRoutes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

adminRoutes.use('/*', requireAdminOrUser);

interface BootstrapBody {
  orgName?: string;
  orgSlug: string;
  projectName?: string;
  projectSlug: string;
  defaultLocale?: string;
  supportedLocales?: string[];
  allowedOrigins?: string[];
}

/**
 * Bootstraps an Organization + Project + dev/staging/prod Environments + default namespace
 * + initial Publishable (`pk_live_*`) and Secret (`sk_live_*`) API keys.
 * When called by a logged-in dashboard user, registers the user as `owner` in `org_members`.
 */
adminRoutes.post('/bootstrap', async (c) => {
  const body = await c.req.json<BootstrapBody>().catch(() => null);
  if (!body?.orgSlug || !body?.projectSlug) {
    return c.json({ ok: false, error: 'orgSlug and projectSlug are required' }, 400);
  }

  const defaultLocale = normalizeLocale(body.defaultLocale ?? 'ko') || 'ko';
  const rawSupported =
    Array.isArray(body.supportedLocales) && body.supportedLocales.length > 0
      ? body.supportedLocales.map((l) => normalizeLocale(l)).filter(Boolean)
      : ['ko', 'en'];
  const supportedLocales = Array.from(new Set([defaultLocale, ...rawSupported]));
  if (!supportedLocales.every(validBundlePart)) {
    return c.json({ ok: false, error: 'Invalid locale for CDN delivery' }, 400);
  }

  const db = createDb(c.env.DATABASE_URL);
  const authUser = c.get('authUser');
  const isBootstrap = Boolean(c.get('isBootstrapAdmin'));

  let [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, body.orgSlug))
    .limit(1);

  if (org) {
    // Prevent tenant takeover: an authenticated user may only bootstrap into an
    // existing organization if they are already an owner or admin of that org.
    if (authUser && !isBootstrap) {
      const [existingMembership] = await db
        .select({ role: orgMembers.role })
        .from(orgMembers)
        .where(and(eq(orgMembers.orgId, org.id), eq(orgMembers.userId, authUser.userId)))
        .limit(1);

      if (
        !existingMembership ||
        (existingMembership.role !== 'owner' && existingMembership.role !== 'admin')
      ) {
        return c.json(
          {
            ok: false,
            error:
              '이미 사용 중인 조직 슬러그입니다. 다른 조직 슬러그를 입력하거나 해당 조직의 관리자 권한이 필요합니다.',
          },
          409
        );
      }
    }
  } else {
    [org] = await db
      .insert(organizations)
      .values({
        name: body.orgName ?? body.orgSlug,
        slug: body.orgSlug,
      })
      .returning();

    if (!org) return c.json({ ok: false, error: 'Failed to create organization' }, 500);

    if (authUser) {
      await db
        .insert(orgMembers)
        .values({
          orgId: org.id,
          userId: authUser.userId,
          email: authUser.email,
          role: 'owner',
        })
        .onConflictDoNothing();
    }
  }

  const allowedOrigins = body.allowedOrigins ?? [];

  const [project] = await db
    .insert(projects)
    .values({
      orgId: org.id,
      name: body.projectName ?? body.projectSlug,
      slug: body.projectSlug,
      // Never let an organization choose or reclaim a public CDN address.
      deliveryKey: `lp-${crypto.randomUUID()}`,
      defaultLocale,
      supportedLocales,
      allowedOrigins,
    })
    .onConflictDoNothing({ target: [projects.orgId, projects.slug] })
    .returning();

  if (!project) {
    return c.json(
      { ok: false, error: '해당 조직에 이미 동일한 프로젝트 슬러그가 존재합니다.' },
      409
    );
  }

  const envRows = await db
    .insert(environments)
    .values([
      { projectId: project.id, name: 'dev' },
      { projectId: project.id, name: 'staging' },
      { projectId: project.id, name: 'prod' },
    ])
    .returning();

  const prodEnv = envRows.find((e) => e.name === 'prod');

  const [defaultNs] = await db
    .insert(namespaces)
    .values({ projectId: project.id, name: 'common' })
    .returning();

  const pk = await generateApiKey('publishable', 'live');
  const sk = await generateApiKey('secret', 'live');

  await db.insert(apiKeys).values([
    {
      projectId: project.id,
      environmentId: prodEnv?.id ?? null,
      name: 'Default Publishable Key (prod)',
      keyType: 'publishable',
      keyPrefix: pk.keyPrefix,
      keyHash: pk.keyHash,
    },
    {
      projectId: project.id,
      environmentId: null,
      name: 'Default Secret Key',
      keyType: 'secret',
      keyPrefix: sk.keyPrefix,
      keyHash: sk.keyHash,
    },
  ]);

  return c.json(
    {
      ok: true,
      organization: org,
      project,
      environments: envRows,
      defaultNamespace: defaultNs,
      keys: {
        publishableKey: pk.rawKey,
        secretKey: sk.rawKey,
        warning: 'Store these keys securely now; raw values will not be shown again.',
      },
    },
    201
  );
});

/**
 * Lists projects scoped to the authenticated user's organizations
 * (or all projects when called with ADMIN_BOOTSTRAP_TOKEN).
 */
adminRoutes.get('/projects', async (c) => {
  const db = createDb(c.env.DATABASE_URL);
  const authUser = c.get('authUser');

  if (authUser) {
    const rows = await db
      .select({
        id: projects.id,
        orgId: projects.orgId,
        name: projects.name,
        slug: projects.slug,
        deliveryKey: projects.deliveryKey,
        defaultLocale: projects.defaultLocale,
        supportedLocales: projects.supportedLocales,
        slackWebhookUrl: projects.slackWebhookUrl,
        createdAt: projects.createdAt,
      })
      .from(projects)
      .innerJoin(orgMembers, eq(projects.orgId, orgMembers.orgId))
      .where(eq(orgMembers.userId, authUser.userId))
      .orderBy(desc(projects.createdAt));

    return c.json({
      ok: true,
      projects: rows.map(({ slackWebhookUrl, ...rest }) => ({
        ...rest,
        slackWebhookMasked: maskSlackWebhookUrl(slackWebhookUrl),
      })),
    });
  }

  const rows = await db
    .select({
      id: projects.id,
      orgId: projects.orgId,
      name: projects.name,
      slug: projects.slug,
      deliveryKey: projects.deliveryKey,
      defaultLocale: projects.defaultLocale,
      supportedLocales: projects.supportedLocales,
      slackWebhookUrl: projects.slackWebhookUrl,
      createdAt: projects.createdAt,
    })
    .from(projects)
    .orderBy(desc(projects.createdAt));

  return c.json({
    ok: true,
    projects: rows.map(({ slackWebhookUrl, ...rest }) => ({
      ...rest,
      slackWebhookMasked: maskSlackWebhookUrl(slackWebhookUrl),
    })),
  });
});
