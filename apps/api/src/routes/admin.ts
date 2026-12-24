import { Hono } from 'hono';
import { desc, eq } from 'drizzle-orm';
import {
  apiKeys,
  environments,
  namespaces,
  organizations,
  projects,
} from '@lingopulse/db';
import { generateApiKey, requireAdminBootstrap } from '../lib/auth.js';
import { createDb } from '../lib/db.js';
import type { Env } from '../types.js';

export const adminRoutes = new Hono<{ Bindings: Env }>();

adminRoutes.use('/*', requireAdminBootstrap);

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
 * Raw keys are returned ONCE in the response and stored only as SHA-256 hashes.
 */
adminRoutes.post('/bootstrap', async (c) => {
  const body = await c.req.json<BootstrapBody>().catch(() => null);
  if (!body?.orgSlug || !body?.projectSlug) {
    return c.json({ ok: false, error: 'orgSlug and projectSlug are required' }, 400);
  }

  const db = createDb(c.env.DATABASE_URL);

  let [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, body.orgSlug))
    .limit(1);

  if (!org) {
    [org] = await db
      .insert(organizations)
      .values({
        name: body.orgName ?? body.orgSlug,
        slug: body.orgSlug,
      })
      .returning();
  }
  if (!org) return c.json({ ok: false, error: 'Failed to create organization' }, 500);

  const defaultLocale = body.defaultLocale ?? 'ko';
  const supportedLocales = body.supportedLocales ?? ['ko', 'en'];
  const allowedOrigins = body.allowedOrigins ?? [];

  const [project] = await db
    .insert(projects)
    .values({
      orgId: org.id,
      name: body.projectName ?? body.projectSlug,
      slug: body.projectSlug,
      defaultLocale,
      supportedLocales,
      allowedOrigins,
    })
    .returning();

  if (!project) return c.json({ ok: false, error: 'Failed to create project' }, 500);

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

adminRoutes.get('/projects', async (c) => {
  const db = createDb(c.env.DATABASE_URL);
  const rows = await db
    .select({
      id: projects.id,
      orgId: projects.orgId,
      name: projects.name,
      slug: projects.slug,
      defaultLocale: projects.defaultLocale,
      supportedLocales: projects.supportedLocales,
      createdAt: projects.createdAt,
    })
    .from(projects)
    .orderBy(desc(projects.createdAt));

  return c.json({ ok: true, projects: rows });
});
