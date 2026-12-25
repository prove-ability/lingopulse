import { Hono } from 'hono';
import { and, desc, eq } from 'drizzle-orm';
import { namespaces, qaIssues, stringKeys } from '@lingopulse/db';
import {
  requireProjectRole,
  requireProjectSecret,
  type AuthVariables,
} from '../lib/auth.js';
import { createDb } from '../lib/db.js';
import type { Env } from '../types.js';

export const qaRoutes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

qaRoutes.use('/:projectId/*', requireProjectSecret);

/**
 * Lists persisted QA issues (including `dom_overflow` reported by SDK telemetry).
 */
qaRoutes.get('/:projectId/qa/issues', async (c) => {
  const projectId = c.req.param('projectId');
  const statusFilter = c.req.query('status') ?? 'open';
  const db = createDb(c.env.DATABASE_URL);

  const rows = await db
    .select({
      id: qaIssues.id,
      stringKeyId: qaIssues.stringKeyId,
      namespace: namespaces.name,
      key: stringKeys.key,
      locale: qaIssues.locale,
      issueType: qaIssues.issueType,
      severity: qaIssues.severity,
      metadata: qaIssues.metadata,
      status: qaIssues.status,
      detectedAt: qaIssues.detectedAt,
      resolvedAt: qaIssues.resolvedAt,
    })
    .from(qaIssues)
    .innerJoin(stringKeys, eq(qaIssues.stringKeyId, stringKeys.id))
    .innerJoin(namespaces, eq(stringKeys.namespaceId, namespaces.id))
    .where(
      statusFilter === 'all'
        ? eq(qaIssues.projectId, projectId)
        : and(eq(qaIssues.projectId, projectId), eq(qaIssues.status, statusFilter))
    )
    .orderBy(desc(qaIssues.detectedAt))
    .limit(100);

  return c.json({ ok: true, issues: rows });
});

interface UpdateIssueBody {
  status: 'open' | 'resolved' | 'ignored';
}

qaRoutes.patch(
  '/:projectId/qa/issues/:issueId',
  requireProjectRole('owner', 'admin', 'editor'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const issueId = c.req.param('issueId');
  const body = await c.req.json<UpdateIssueBody>().catch(() => null);
  if (
    !body ||
    (body.status !== 'open' && body.status !== 'resolved' && body.status !== 'ignored')
  ) {
    return c.json({ ok: false, error: 'Valid status (open|resolved|ignored) required' }, 400);
  }

  const db = createDb(c.env.DATABASE_URL);
  const [updated] = await db
    .update(qaIssues)
    .set({
      status: body.status,
      resolvedAt: body.status === 'open' ? null : new Date(),
    })
    .where(and(eq(qaIssues.id, issueId), eq(qaIssues.projectId, projectId)))
    .returning({ id: qaIssues.id, status: qaIssues.status });

  if (!updated) return c.json({ ok: false, error: 'QA issue not found' }, 404);
  return c.json({ ok: true, issue: updated });
});
