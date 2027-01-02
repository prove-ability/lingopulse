import type { Context, MiddlewareHandler, Next } from 'hono';
import { and, eq, isNull } from 'drizzle-orm';
import { apiKeys, orgMembers, projects, type ApiKeyType } from '@lingopulse/db';
import { bearerToken, cookieUser, isDashboardOrigin, SESSION_HEADER } from './browserSession.js';
import { sha256Hex } from './crypto.js';
import { createDb } from './db.js';
import { verifyUserSession, type UserSessionPayload } from './session.js';
import type { Env } from '../types.js';

export type OrgRole = 'owner' | 'admin' | 'editor' | 'viewer';

export interface AuthVariables {
  authUser?: UserSessionPayload;
  memberRole?: OrgRole;
  isBootstrapAdmin?: boolean;
  projectKeyId?: string;
  projectKeyType?: Exclude<ApiKeyType, 'publishable'>;
}

type ProjectEnv = { Bindings: Env; Variables: AuthVariables };

export interface GeneratedApiKey {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
}

export function getSessionSecret(env?: Env): string | undefined {
  return env?.AUTH_SESSION_SECRET || env?.EDIT_SESSION_SECRET;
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
  type: ApiKeyType,
  envTag: 'live' | 'stg' | 'dev' = 'live'
): Promise<GeneratedApiKey> {
  const prefixBase = {
    publishable: `pk_${envTag}_`,
    secret: `sk_${envTag}_`,
    cli_read: 'sk_cli_read_',
    cli_write: 'sk_cli_write_',
  }[type];
  const rawKey = `${prefixBase}${randomBase62(32)}`;
  const keyPrefix = rawKey.slice(0, Math.max(14, prefixBase.length + 6));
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

export async function requestCredentials<E extends { Bindings: Env }>(
  c: Context<E>, allowSecretHeader: boolean
) {
  const secret = getSessionSecret(c.env);
  const expectedUser = c.req.header(SESSION_HEADER);
  if (expectedUser !== undefined) {
    c.header('Cache-Control', 'no-store');
    // Cookies are ambient. Never choose between multiple credentials, or let
    // a stale tab perform an action as a newly signed-in account.
    if (!expectedUser || !isDashboardOrigin(c.req.header('origin'), c.env?.DASHBOARD_URL) ||
        c.req.header('authorization') !== undefined || c.req.header('x-lp-secret') !== undefined) {
      return { token: null, user: null };
    }
    const user = await cookieUser(c, secret);
    return { token: null, user: user?.userId === expectedUser ? user : null };
  }

  const token = bearerToken(c) ?? (allowSecretHeader ? c.req.header('x-lp-secret')?.trim() : null);
  const user = token?.startsWith('lp_sess_') && secret ? await verifyUserSession(token, secret) : null;
  return { token: token ?? null, user };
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
  const { token, user } = await requestCredentials(c, true);
  if (!token && !user) {
    return c.json({ ok: false, error: 'Authentication required' }, 401);
  }

  if (isBootstrapAdmin(token, c.env.ADMIN_BOOTSTRAP_TOKEN)) {
    c.set('isBootstrapAdmin', true);
    await next();
    return;
  }

  if (user) {
    c.set('authUser', user);
    await next();
    return;
  }

  return c.json({ ok: false, error: 'Invalid or expired authentication token' }, 401);
};

/**
 * Guards project management routes with one of:
 * 1) Signed dashboard user session (`lp_sess_*`) whose user belongs to the project's org (`org_members`)
 * 2) A project key. Only explicitly registered sync routes accept CLI keys.
 * 3) `ADMIN_BOOTSTRAP_TOKEN` (admin/bootstrap ops)
 */
async function authenticateProject(
  c: Context<ProjectEnv>,
  next: Next,
  access: 'management' | 'sync-read' | 'sync-write'
) {
  const { token, user } = await requestCredentials(c, true);
  if (!token && !user) {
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

  if (!user && token?.startsWith('lp_sess_')) {
    return c.json({ ok: false, error: 'Invalid or expired session' }, 401);
  }

  const db = createDb(c.env.DATABASE_URL);

  // 1) Multi-tenant dashboard user session check via org_members
  if (user) {
    const [membership] = await db
      .select({ memberId: orgMembers.id, role: orgMembers.role })
      .from(projects)
      .innerJoin(orgMembers, eq(projects.orgId, orgMembers.orgId))
      .where(and(eq(projects.id, projectId), eq(orgMembers.userId, user.userId)))
      .limit(1);

    if (!membership) {
      return c.json({
        ok: false, error: 'Forbidden: not a member of this project',
        details: { code: 'PROJECT_MEMBERSHIP_REQUIRED', projectId },
      }, 403);
    }

    c.set('authUser', user);
    c.set('memberRole', membership.role as OrgRole);
    if (access === 'sync-write') return requireImportRole(c, next);
    await next();
    return;
  }

  // 2) Project-scoped Secret Key (`sk_*`)
  if (!token?.startsWith('sk_')) {
    return c.json({ ok: false, error: 'Secret key (sk_*) or user session required' }, 401);
  }

  const keyHash = await sha256Hex(token);
  const [keyRow] = await db
    .select({ id: apiKeys.id, keyType: apiKeys.keyType })
    .from(apiKeys)
    .where(
      and(
        eq(apiKeys.keyHash, keyHash),
        eq(apiKeys.projectId, projectId),
        isNull(apiKeys.revokedAt)
      )
    )
    .limit(1);

  if (!keyRow || (keyRow.keyType !== 'secret' && keyRow.keyType !== 'cli_read' && keyRow.keyType !== 'cli_write')) {
    return c.json({ ok: false, error: 'Invalid or revoked secret key' }, 401);
  }

  // Trust the stored grant, never a prefix, request body or path substring.
  if (keyRow.keyType !== 'secret') {
    const read = access === 'sync-read' && c.req.method === 'GET';
    const write = access === 'sync-write' && c.req.method === 'POST' && keyRow.keyType === 'cli_write';
    if (!read && !write) {
      return c.json({ ok: false, error: 'CLI key lacks permission for this operation' }, 403);
    }
    c.header('Cache-Control', 'no-store');
  }
  c.set('projectKeyType', keyRow.keyType);
  c.set('projectKeyId', keyRow.id);
  c.executionCtx.waitUntil(
    db
      .update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, keyRow.id))
      .catch(() => {})
  );

  await next();
}

export const requireProjectSecret: MiddlewareHandler<ProjectEnv> =
  (c, next) => authenticateProject(c, next, 'management');

export const requireSyncRead: MiddlewareHandler<ProjectEnv> =
  (c, next) => authenticateProject(c, next, 'sync-read');

const requireImportRole = requireProjectRole('owner', 'admin', 'editor');
export const requireCheckedWrite: MiddlewareHandler<ProjectEnv> =
  (c, next) => authenticateProject(c, next, 'sync-write');

/**
 * Enforces organization RBAC role for user-session requests on project routes.
 * Only authenticated bootstrap and full-project keys bypass membership checks.
 */
export function requireProjectRole(
  ...allowedRoles: OrgRole[]
): MiddlewareHandler<{ Bindings: Env; Variables: AuthVariables }> {
  const allowed = new Set<OrgRole>(allowedRoles);
  return async (c, next) => {
    if (c.get('isBootstrapAdmin') || c.get('projectKeyType') === 'secret') {
      await next();
      return;
    }

    const role = c.get('memberRole');
    if (!c.get('authUser') || !role || !allowed.has(role)) {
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
