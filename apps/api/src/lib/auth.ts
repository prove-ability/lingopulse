import type { Context, MiddlewareHandler } from 'hono';
import { and, eq, isNull } from 'drizzle-orm';
import { apiKeys } from '@lingopulse/db';
import { sha256Hex } from './crypto.js';
import { createDb } from './db.js';
import type { Env } from '../types.js';

export interface GeneratedApiKey {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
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

function extractToken(c: Context<{ Bindings: Env }>): string | null {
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
 * Guards org/project bootstrap routes with ADMIN_BOOTSTRAP_TOKEN.
 */
export const requireAdminBootstrap: MiddlewareHandler<{ Bindings: Env }> = async (
  c,
  next
) => {
  const token = extractToken(c);
  if (!isBootstrapAdmin(token, c.env.ADMIN_BOOTSTRAP_TOKEN)) {
    return c.json({ ok: false, error: 'Admin bootstrap token required' }, 401);
  }
  await next();
};

/**
 * Guards project management routes with either:
 * 1) Project-scoped Secret Key (`sk_*`) stored as SHA-256 hash in `api_keys`
 * 2) `ADMIN_BOOTSTRAP_TOKEN` (for solo-dev dashboard/bootstrap before OAuth login)
 */
export const requireProjectSecret: MiddlewareHandler<{ Bindings: Env }> = async (
  c,
  next
) => {
  const token = extractToken(c);
  if (!token) {
    return c.json({ ok: false, error: 'Authorization token required' }, 401);
  }

  if (isBootstrapAdmin(token, c.env.ADMIN_BOOTSTRAP_TOKEN)) {
    await next();
    return;
  }

  if (!token.startsWith('sk_')) {
    return c.json({ ok: false, error: 'Secret key (sk_*) required' }, 401);
  }

  const projectId = c.req.param('projectId');
  if (!projectId) {
    return c.json({ ok: false, error: 'Project ID required' }, 400);
  }

  const db = createDb(c.env.DATABASE_URL);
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
