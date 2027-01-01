import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { orgMembers, users } from '@lingopulse/db';
import { getSessionSecret } from '../lib/auth.js';
import { createDb } from '../lib/db.js';
import {
  buildGoogleAuthUrl,
  exchangeGoogleCodeForProfile,
  resolveSafeReturnUrl,
  signOAuthState,
  verifyOAuthState,
} from '../lib/googleOAuth.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signUserSession, verifyUserSession } from '../lib/session.js';
import type { Env } from '../types.js';

export const authRoutes = new Hono<{ Bindings: Env }>();

/**
 * Lets the dashboard know which OAuth providers are currently configured on the server.
 */
authRoutes.get('/providers', (c) =>
  c.json({
    ok: true,
    email: true,
    google: Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET),
  })
);

/**
 * Starts the Google OAuth 2.0 flow with an HMAC-signed CSRF state parameter.
 */
authRoutes.get('/google', async (c) => {
  const clientId = c.env.GOOGLE_CLIENT_ID;
  const clientSecret = c.env.GOOGLE_CLIENT_SECRET;
  const secret = getSessionSecret(c.env);

  if (!clientId || !clientSecret || !secret) {
    return c.json(
      {
        ok: false,
        error:
          'Google 로그인이 아직 서버에 설정되지 않았습니다. GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET 시크릿을 등록해 주세요.',
      },
      501
    );
  }

  const returnUrl = resolveSafeReturnUrl(c.req.query('returnTo'), c.env.DASHBOARD_URL);
  const state = await signOAuthState(returnUrl, secret);
  const redirectUri = `${new URL(c.req.url).origin}/api/v1/auth/google/callback`;

  return c.redirect(buildGoogleAuthUrl({ clientId, redirectUri, state }), 302);
});

/**
 * Handles Google OAuth callback, upserts user by verified email, issues `lp_sess_*`,
 * and redirects back to the dashboard using a URL fragment (`#lp_token=...`).
 */
authRoutes.get('/google/callback', async (c) => {
  const clientId = c.env.GOOGLE_CLIENT_ID;
  const clientSecret = c.env.GOOGLE_CLIENT_SECRET;
  const secret = getSessionSecret(c.env);
  const code = c.req.query('code');
  const error = c.req.query('error');
  const state = c.req.query('state');

  c.header('Cache-Control', 'no-store');
  if (!clientId || !clientSecret || !secret || !state) {
    return c.json({ ok: false, error: 'Invalid Google OAuth callback parameters' }, 400);
  }

  const returnUrl = (await verifyOAuthState(state, secret))?.returnUrl;
  if (!returnUrl || resolveSafeReturnUrl(returnUrl, c.env.DASHBOARD_URL) !== returnUrl) {
    return c.json({ ok: false, error: 'Invalid or expired OAuth state' }, 400);
  }

  // Only fixed error codes may leave the callback. Google can include private details.
  const fail = (reason: 'cancelled' | 'failed') => c.redirect(`${returnUrl}#lp_auth_error=${reason}`, 302);
  if (error) return fail(error === 'access_denied' ? 'cancelled' : 'failed');
  if (!code) return c.json({ ok: false, error: 'Invalid Google OAuth callback parameters' }, 400);

  const redirectUri = `${new URL(c.req.url).origin}/api/v1/auth/google/callback`;
  const profile = await exchangeGoogleCodeForProfile({
    code,
    clientId,
    clientSecret,
    redirectUri,
  }).catch(() => null);
  if (!profile) return fail('failed');

  const db = createDb(c.env.DATABASE_URL);
  let [user] = await db
    .select({ id: users.id, email: users.email, name: users.name })
    .from(users)
    .where(eq(users.email, profile.email))
    .limit(1);

  if (!user) {
    [user] = await db
      .insert(users)
      .values({
        email: profile.email,
        name: profile.name,
        // Sentinel non-PBKDF2 string ensures password login is safely disabled for OAuth-only accounts
        passwordHash: 'oauth_google_only',
      })
      .returning({ id: users.id, email: users.email, name: users.name });
  }
  if (!user) {
    return c.json({ ok: false, error: 'Failed to provision Google user' }, 500);
  }

  // Reconcile any pre-invited pending memberships matching this verified email
  await db
    .update(orgMembers)
    .set({ userId: user.id })
    .where(eq(orgMembers.email, user.email));

  const { token } = await signUserSession(
    { userId: user.id, email: user.email, name: user.name },
    secret
  );

  // Pass token in URL fragment (#) so it is never sent in Referer headers or server logs
  return c.redirect(`${returnUrl}#lp_token=${encodeURIComponent(token)}`, 302);
});

interface SignupBody {
  email: string;
  password: string;
  name?: string;
}

interface LoginBody {
  email: string;
  password: string;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

authRoutes.post('/signup', async (c) => {
  const body = await c.req.json<SignupBody>().catch(() => null);
  if (!body?.email || !body.password) {
    return c.json({ ok: false, error: '이메일과 비밀번호를 입력해 주세요.' }, 400);
  }

  const email = normalizeEmail(body.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ ok: false, error: '올바른 이메일 형식이 아닙니다.' }, 400);
  }
  if (body.password.length < 8) {
    return c.json({ ok: false, error: '비밀번호는 최소 8자 이상이어야 합니다.' }, 400);
  }

  const secret = getSessionSecret(c.env);
  if (!secret) {
    return c.json({ ok: false, error: 'Session signing secret is not configured' }, 500);
  }

  const db = createDb(c.env.DATABASE_URL);
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing) {
    return c.json({ ok: false, error: '이미 가입된 이메일입니다.' }, 409);
  }

  const passwordHash = await hashPassword(body.password);
  const displayName = body.name?.trim() || email.split('@')[0] || 'User';

  const [created] = await db
    .insert(users)
    .values({
      email,
      name: displayName,
      passwordHash,
    })
    .returning({ id: users.id, email: users.email, name: users.name });

  if (!created) {
    return c.json({ ok: false, error: '회원가입 처리에 실패했습니다.' }, 500);
  }

  // Security note: Do NOT auto-link pending org_members invitations on unverified
  // email/password signup (prevents pre-hijacking invited emails). Pending invites
  // are safely reconciled only on cryptographically verified Google OAuth sign-ins.

  const { token, expiresAt } = await signUserSession(
    { userId: created.id, email: created.email, name: created.name },
    secret
  );

  return c.json({ ok: true, user: created, token, expiresAt }, 201);
});

authRoutes.post('/login', async (c) => {
  const body = await c.req.json<LoginBody>().catch(() => null);
  if (!body?.email || !body.password) {
    return c.json({ ok: false, error: '이메일과 비밀번호를 입력해 주세요.' }, 400);
  }

  const secret = getSessionSecret(c.env);
  if (!secret) {
    return c.json({ ok: false, error: 'Session signing secret is not configured' }, 500);
  }

  const email = normalizeEmail(body.email);
  const db = createDb(c.env.DATABASE_URL);
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
    return c.json({ ok: false, error: '이메일 또는 비밀번호가 올바르지 않습니다.' }, 401);
  }

  const { token, expiresAt } = await signUserSession(
    { userId: user.id, email: user.email, name: user.name },
    secret
  );

  return c.json({
    ok: true,
    user: { id: user.id, email: user.email, name: user.name },
    token,
    expiresAt,
  });
});

authRoutes.get('/me', async (c) => {
  const auth = c.req.header('authorization');
  const token = auth?.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  const secret = getSessionSecret(c.env);
  if (!token || !secret) {
    return c.json({ ok: false, error: 'Authentication required' }, 401);
  }

  const payload = await verifyUserSession(token, secret);
  if (!payload) {
    return c.json({ ok: false, error: 'Invalid or expired session' }, 401);
  }

  return c.json({
    ok: true,
    user: { id: payload.userId, email: payload.email, name: payload.name },
  });
});
