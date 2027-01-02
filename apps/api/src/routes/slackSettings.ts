import { Hono } from 'hono';
import { requireProjectSecret, type AuthVariables } from '../lib/auth.js';
import { createDb } from '../lib/db.js';
import {
  linkSlackAccount, setSlackEnabled, slackStatus, unlinkSlackAccount,
} from '../lib/slackIdentity.js';
import type { Env } from '../types.js';

export const slackSettingsRoutes = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

const path = '/:projectId/slack/approvals';
const link = '/:projectId/slack/approvals/link';
const forbidden = { ok: false, error: 'Sign in as an owner or admin to manage Slack approvals.' };

slackSettingsRoutes.use('/:projectId/slack/*', requireProjectSecret, async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (!c.var.authUser || (c.var.memberRole !== 'owner' && c.var.memberRole !== 'admin')) {
    return c.json(forbidden, 403);
  }
  return next();
});

slackSettingsRoutes.get(path, async c => {
  const status = await slackStatus(createDb(c.env.DATABASE_URL), c.req.param('projectId'), c.var.authUser!.userId, c.env);
  return status ? c.json({ ok: true, ...status }) : c.json(forbidden, 403);
});

slackSettingsRoutes.put(path, async c => {
  if (c.var.memberRole !== 'owner') return c.json({ ok: false, error: 'Only an owner can change this setting.' }, 403);
  const body = await c.req.json<{ enabled?: boolean }>().catch(() => null);
  if (typeof body?.enabled !== 'boolean') return c.json({ ok: false, error: 'Specify enabled.' }, 400);
  const db = createDb(c.env.DATABASE_URL);
  const id = c.req.param('projectId');
  const userId = c.var.authUser!.userId;
  const saved = await setSlackEnabled(db, id, userId, c.env, body.enabled);
  const status = saved && await slackStatus(db, id, userId, c.env);
  if (!status || status.enabled !== body.enabled) {
    return c.json({ ok: false, error: 'Check your Slack app, webhook and permissions.' }, 409);
  }
  return c.json({ ok: true, ...status });
});

slackSettingsRoutes.post(link, async c => {
  const body = await c.req.json<{ code?: string }>().catch(() => null);
  if (typeof body?.code !== 'string') return c.json({ ok: false, error: 'Supply your private Slack code.' }, 400);
  const db = createDb(c.env.DATABASE_URL);
  const id = c.req.param('projectId');
  const userId = c.var.authUser!.userId;
  const linked = await linkSlackAccount(db, id, userId, c.env, body.code.trim());
  const status = linked && await slackStatus(db, id, userId, c.env);
  if (!status || !status.slackUserId) {
    return c.json({ ok: false, error: 'Get a new Slack code and check for existing links.' }, 409);
  }
  return c.json({ ok: true, ...status });
});

slackSettingsRoutes.delete(link, async c => {
  const db = createDb(c.env.DATABASE_URL);
  const id = c.req.param('projectId');
  const userId = c.var.authUser!.userId;
  await unlinkSlackAccount(db, id, userId);
  const status = await slackStatus(db, id, userId, c.env);
  return status ? c.json({ ok: true, ...status }) : c.json(forbidden, 403);
});
