import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { users } from '@lingopulse/db';
import { getSessionSecret } from '../lib/auth.js';
import { createDb } from '../lib/db.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signUserSession, verifyUserSession } from '../lib/session.js';
import type { Env } from '../types.js';

export const authRoutes = new Hono<{ Bindings: Env }>();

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
