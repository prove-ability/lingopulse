import type { Context, MiddlewareHandler } from 'hono';
import { and, eq, isNull } from 'drizzle-orm';
import { apiKeys, orgMembers, projects } from '@lingopulse/db';
import { sha256Hex } from './crypto.js';
import { createDb } from './db.js';
import { verifyUserSession, type UserSessionPayload } from './session.js';
import type { Env } from '../types.js';

export type OrgRole = 'owner' | 'admin' | 'editor' | 'viewer';

export interface AuthVariables {
  authUser?: UserSessionPayload;
  memberRole?: OrgRole;
  isBootstrapAdmin?: boolean;
}

export interface GeneratedApiKey {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
}

export function getSessionSecret(env: Env): string | undefined {
  return env.AUTH_SESSION_SECRET || env.EDIT_SESSION_SECRET;
}

function randomBase62(length: number): string {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return out;
}

export async function generateApiKey(
  type: 'publishable' | 'secret',
  envTag: 'live' | 'stg' | 'dev' = 'live'
): Promise<GeneratedApiKey> {
  const prefixBase = type === 'publishable' ? `pk_${envTag}_` : `sk_${envTag}_`;
  const rawKey = `${prefixBase}${randomBase62(32)}`;
  const keyPrefix = rawKey.slice(0, 14);
  const keyHash = await sha256Hex(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function extractToken(c: Context<{ Bindings: Env; Variables: AuthVariables }>): string | null {
  const auth = c.req.header('authorization');
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  const secretHeader = c.req.header('x-lp-secret');
  return secretHeader ? secretHeader.trim() : null;
}

export function isBootstrapAdmin(
  token: string | null,
  expected: string | undefined
): boolean {
  if (!token || !expected || expected.length < 8) return false;
  return constantTimeEqual(token, expected);
}

/**
 * Guards org/project listing & bootstrap routes.
 * Accepts either a signed dashboard user session (`lp_sess_*`) or `ADMIN_BOOTSTRAP_TOKEN`.
 */
export const requireAdminOrUser: MiddlewareHandler<{
  Bindings: Env;
  Variables: AuthVariables;
}> = async (c, next) => {
  const token = extractToken(c);
  if (!token) {
    return c.json({ ok: false, error: 'Authentication required' }, 401);
  }

  if (isBootstrapAdmin(token, c.env.ADMIN_BOOTSTRAP_TOKEN)) {
    c.set('isBootstrapAdmin', true);
    await next();
    return;
  }

  const secret = getSessionSecret(c.env);
  if (secret && token.startsWith('lp_sess_')) {
    const user = await verifyUserSession(token, secret);
    if (user) {
      c.set('authUser', user);
      await next();
      return;
    }
  }

  return c.json({ ok: false, error: 'Invalid or expired authentication token' }, 401);
};

/**
 * Guards project management routes with one of:
 * 1) Signed dashboard user session (`lp_sess_*`) whose user belongs to the project's org (`org_members`)
 * 2) Project-scoped Secret Key (`sk_*`) stored as SHA-256 hash in `api_keys`
 * 3) `ADMIN_BOOTSTRAP_TOKEN` (admin/bootstrap ops)
 */
export const requireProjectSecret: MiddlewareHandler<{
  Bindings: Env;
  Variables: AuthVariables;
}> = async (c, next) => {
  const token = extractToken(c);
  if (!token) {
    return c.json({ ok: false, error: 'Authorization token required' }, 401);
  }

  if (isBootstrapAdmin(token, c.env.ADMIN_BOOTSTRAP_TOKEN)) {
    c.set('isBootstrapAdmin', true);
    await next();
    return;
  }

  const projectId = c.req.param('projectId');
  if (!projectId) {
    return c.json({ ok: false, error: 'Project ID required' }, 400);
  }

  const db = createDb(c.env.DATABASE_URL);

  // 1) Multi-tenant dashboard user session check via org_members
  const secret = getSessionSecret(c.env);
  if (secret && token.startsWith('lp_sess_')) {
    const user = await verifyUserSession(token, secret);
    if (!user) {
      return c.json({ ok: false, error: 'Invalid or expired session' }, 401);
    }
    const [membership] = await db
      .select({ memberId: orgMembers.id, role: orgMembers.role })
      .from(projects)
      .innerJoin(orgMembers, eq(projects.orgId, orgMembers.orgId))
      .where(and(eq(projects.id, projectId), eq(orgMembers.userId, user.userId)))
      .limit(1);

    if (!membership) {
      return c.json({ ok: false, error: 'Forbidden: not a member of this project' }, 403);
    }

    c.set('authUser', user);
    c.set('memberRole', membership.role as OrgRole);
    await next();
    return;
  }

  // 2) Project-scoped Secret Key (`sk_*`)
  if (!token.startsWith('sk_')) {
    return c.json({ ok: false, error: 'Secret key (sk_*) or user session required' }, 401);
  }

  const keyHash = await sha256Hex(token);
  const [keyRow] = await db
    .select({ id: apiKeys.id, projectId: apiKeys.projectId })
    .from(apiKeys)
    .where(
      and(
        eq(apiKeys.keyHash, keyHash),
        eq(apiKeys.keyType, 'secret'),
        eq(apiKeys.projectId, projectId),
        isNull(apiKeys.revokedAt)
      )
    )
    .limit(1);

  if (!keyRow) {
    return c.json({ ok: false, error: 'Invalid or revoked secret key' }, 401);
  }

  c.executionCtx.waitUntil(
    db
      .update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, keyRow.id))
      .catch(() => {})
  );

  await next();
};

/**
 * Enforces organization RBAC role for user-session requests on project routes.
 * Bootstrap admin tokens and project-scoped `sk_*` secret keys bypass role checks
 * because they represent server-side automation with explicit full project scope.
 */
export function requireProjectRole(
  ...allowedRoles: OrgRole[]
): MiddlewareHandler<{ Bindings: Env; Variables: AuthVariables }> {
  const allowed = new Set<OrgRole>(allowedRoles);
  return async (c, next) => {
    if (c.get('isBootstrapAdmin') || !c.get('authUser')) {
      await next();
      return;
    }

    const role = c.get('memberRole');
    if (!role || !allowed.has(role)) {
      return c.json(
        {
          ok: false,
          error: `권한이 부족합니다 (${allowedRoles.join('/')} 권한 필요, 현재: ${role ?? 'none'})`,
        },
        403
      );
    }

    await next();
  };
}
