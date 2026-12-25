import { Hono } from 'hono';
import { and, desc, eq } from 'drizzle-orm';
import { glossaryTerms } from '@lingopulse/db';
import {
  requireProjectRole,
  requireProjectSecret,
  type AuthVariables,
} from '../lib/auth.js';
import { createDb } from '../lib/db.js';
import type { Env } from '../types.js';

export const glossaryRoutes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

glossaryRoutes.use('/:projectId/*', requireProjectSecret);

glossaryRoutes.get('/:projectId/glossary', async (c) => {
  const projectId = c.req.param('projectId');
  const db = createDb(c.env.DATABASE_URL);

  const terms = await db
    .select()
    .from(glossaryTerms)
    .where(eq(glossaryTerms.projectId, projectId))
    .orderBy(desc(glossaryTerms.createdAt));

  return c.json({ ok: true, terms });
});

interface CreateGlossaryBody {
  sourceTerm: string;
  targetLocale?: string | null;
  targetTerm?: string | null;
  doNotTranslate?: boolean;
  toneRule?: string | null;
}

glossaryRoutes.post(
  '/:projectId/glossary',
  requireProjectRole('owner', 'admin', 'editor'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const body = await c.req.json<CreateGlossaryBody>().catch(() => null);
  if (!body?.sourceTerm?.trim()) {
    return c.json({ ok: false, error: 'sourceTerm is required' }, 400);
  }

  const db = createDb(c.env.DATABASE_URL);
  const [created] = await db
    .insert(glossaryTerms)
    .values({
      projectId,
      sourceTerm: body.sourceTerm.trim(),
      targetLocale: body.targetLocale?.trim() || null,
      targetTerm: body.targetTerm?.trim() || null,
      doNotTranslate: Boolean(body.doNotTranslate),
      toneRule: body.toneRule?.trim() || null,
    })
    .returning();

  return c.json({ ok: true, term: created }, 201);
});

glossaryRoutes.delete(
  '/:projectId/glossary/:termId',
  requireProjectRole('owner', 'admin', 'editor'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const termId = c.req.param('termId');
  const db = createDb(c.env.DATABASE_URL);

  const [deleted] = await db
    .delete(glossaryTerms)
    .where(and(eq(glossaryTerms.id, termId), eq(glossaryTerms.projectId, projectId)))
    .returning({ id: glossaryTerms.id });

  if (!deleted) return c.json({ ok: false, error: 'Glossary term not found' }, 404);
  return c.json({ ok: true, deletedId: deleted.id });
});
