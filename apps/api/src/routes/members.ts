import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import { orgMembers, projects, users } from '@lingopulse/db';
import {
  requireProjectRole,
  requireProjectSecret,
  type AuthVariables,
} from '../lib/auth.js';
import { createDb } from '../lib/db.js';
import type { Env } from '../types.js';

export const memberRoutes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

memberRoutes.use('/:projectId/*', requireProjectSecret);

const INVITABLE_ROLES = new Set<string>(['admin', 'editor', 'viewer']);

/**
 * Lists all members of the organization owning `:projectId`.
 */
memberRoutes.get('/:projectId/members', async (c) => {
  const projectId = c.req.param('projectId');
  const db = createDb(c.env.DATABASE_URL);

  const [project] = await db
    .select({ orgId: projects.orgId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) return c.json({ ok: false, error: 'Project not found' }, 404);

  const members = await db
    .select({
      id: orgMembers.id,
      userId: orgMembers.userId,
      email: orgMembers.email,
      role: orgMembers.role,
      createdAt: orgMembers.createdAt,
    })
    .from(orgMembers)
    .where(eq(orgMembers.orgId, project.orgId))
    .orderBy(asc(orgMembers.createdAt));

  return c.json({ ok: true, members });
});

interface InviteMemberBody {
  email: string;
  role?: 'admin' | 'editor' | 'viewer';
}

/**
 * Invites a teammate by email.
 * - If the email already exists in `users`, links their real `userId` immediately.
 * - If not signed up yet, creates a pending membership with a placeholder UUID that
 *   `auth.ts` automatically reconciles to their real `userId` upon first signup/Google login.
 */
memberRoutes.post(
  '/:projectId/members',
  requireProjectRole('owner', 'admin'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const body = await c.req.json<InviteMemberBody>().catch(() => null);
  const email = body?.email?.trim().toLowerCase();
  const role = body?.role ?? 'editor';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ ok: false, error: '올바른 이메일 주소를 입력해 주세요.' }, 400);
  }
  if (!INVITABLE_ROLES.has(role)) {
    return c.json({ ok: false, error: '초대 권한은 admin, editor, viewer 중 선택하세요.' }, 400);
  }

  const db = createDb(c.env.DATABASE_URL);
  const [project] = await db
    .select({ orgId: projects.orgId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) return c.json({ ok: false, error: 'Project not found' }, 404);

  const [alreadyMember] = await db
    .select({ id: orgMembers.id })
    .from(orgMembers)
    .where(and(eq(orgMembers.orgId, project.orgId), eq(orgMembers.email, email)))
    .limit(1);
  if (alreadyMember) {
    return c.json({ ok: false, error: '이미 조직에 등록된 이메일입니다.' }, 409);
  }

  const [existingUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  const [created] = await db
    .insert(orgMembers)
    .values({
      orgId: project.orgId,
      userId: existingUser?.id ?? crypto.randomUUID(),
      email,
      role,
    })
    .returning({
      id: orgMembers.id,
      userId: orgMembers.userId,
      email: orgMembers.email,
      role: orgMembers.role,
      createdAt: orgMembers.createdAt,
    });

  return c.json(
    {
      ok: true,
      member: created,
      pendingSignup: !existingUser,
    },
    201
  );
});

interface UpdateRoleBody {
  role: 'admin' | 'editor' | 'viewer';
}

memberRoutes.patch(
  '/:projectId/members/:memberId',
  requireProjectRole('owner', 'admin'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const memberId = c.req.param('memberId');
  const body = await c.req.json<UpdateRoleBody>().catch(() => null);
  if (!body?.role || !INVITABLE_ROLES.has(body.role)) {
    return c.json({ ok: false, error: 'Valid role (admin|editor|viewer) required' }, 400);
  }

  const db = createDb(c.env.DATABASE_URL);
  const [project] = await db
    .select({ orgId: projects.orgId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) return c.json({ ok: false, error: 'Project not found' }, 404);

  const [target] = await db
    .select()
    .from(orgMembers)
    .where(and(eq(orgMembers.id, memberId), eq(orgMembers.orgId, project.orgId)))
    .limit(1);
  if (!target) return c.json({ ok: false, error: 'Member not found' }, 404);
  if (target.role === 'owner') {
    return c.json({ ok: false, error: 'Owner 권한은 변경할 수 없습니다.' }, 400);
  }

  const [updated] = await db
    .update(orgMembers)
    .set({ role: body.role })
    .where(eq(orgMembers.id, memberId))
    .returning({ id: orgMembers.id, email: orgMembers.email, role: orgMembers.role });

  return c.json({ ok: true, member: updated });
});

memberRoutes.delete(
  '/:projectId/members/:memberId',
  requireProjectRole('owner', 'admin'),
  async (c) => {
  const projectId = c.req.param('projectId');
  const memberId = c.req.param('memberId');
  const db = createDb(c.env.DATABASE_URL);

  const [project] = await db
    .select({ orgId: projects.orgId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) return c.json({ ok: false, error: 'Project not found' }, 404);

  const [target] = await db
    .select()
    .from(orgMembers)
    .where(and(eq(orgMembers.id, memberId), eq(orgMembers.orgId, project.orgId)))
    .limit(1);
  if (!target) return c.json({ ok: false, error: 'Member not found' }, 404);
  if (target.role === 'owner') {
    return c.json({ ok: false, error: 'Owner는 삭제할 수 없습니다.' }, 400);
  }

  await db.delete(orgMembers).where(eq(orgMembers.id, memberId));
  return c.json({ ok: true, removedId: memberId });
});
