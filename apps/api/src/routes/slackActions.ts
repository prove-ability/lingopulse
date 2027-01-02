import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { sql } from 'drizzle-orm';
import type { EnvironmentName } from '@lingopulse/core';
import { createDb } from '../lib/db.js';
import { readReleaseDiff } from '../lib/releaseDiff.js';
import { findSlackReviewer, issueSlackCode, type SlackIdentity } from '../lib/slackIdentity.js';
import {
  buildSlackPreview, canApproveInSlack, isSlackResponseUrl, sendSlackEphemeral,
} from '../lib/slackReleases.js';
import type { Env } from '../types.js';
import { publishRelease, rejectRelease, validSnapshot } from './releases.js';

export const slackActions = new Hono<{ Bindings: Env }>();
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
const encode = (s: string) => new TextEncoder().encode(s);

// Verify the raw form bytes before URL decoding. Reject expired callbacks,
// including future timestamps outside the small clock skew allowance.
async function verify(raw: ArrayBuffer, timestamp: string, signature: string, secret: string) {
  const age = Date.now() / 1000 - Number(timestamp);
  if (!/^\d{10}$/.test(timestamp) || age > 300 || age < -30 || !/^v0=[a-f0-9]{64}$/.test(signature)) return false;
  const prefix = encode('v0:' + timestamp + ':');
  const signed = new Uint8Array(prefix.length + raw.byteLength);
  signed.set(prefix);
  signed.set(new Uint8Array(raw), prefix.length);
  const key = await crypto.subtle.importKey('raw', encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const mac = Uint8Array.from(signature.slice(3).match(/../g)!, h => parseInt(h, 16));
  return crypto.subtle.verify('HMAC', key, mac, signed);
}

type Action = SlackIdentity & {
  kind: 'lp_link' | 'lp_approve' | 'lp_reject' | 'lp_confirm';
  requestId: string;
  linkId?: string;
  responseUrl: string;
  signedAt: number;
};

function parseAction(raw: ArrayBuffer, appId: string, signedAt: number): Action | null {
  const form = new URLSearchParams(new TextDecoder().decode(raw));
  const payloads = form.getAll('payload');
  if (payloads.length !== 1) return null;
  let data;
  try { data = JSON.parse(payloads[0]!); } catch { return null; }
  const teamId = data?.team?.id;
  const slackUserId = data?.user?.id;
  const responseUrl = data?.response_url;
  if (data?.type !== 'block_actions' || data.api_app_id !== appId ||
      typeof teamId !== 'string' || !/^T[A-Z0-9]{1,31}$/.test(teamId) ||
      typeof slackUserId !== 'string' || !/^[UW][A-Z0-9]{1,31}$/.test(slackUserId) ||
      (data.user.team_id && data.user.team_id !== teamId) ||
      typeof responseUrl !== 'string' || !isSlackResponseUrl(responseUrl, teamId) ||
      !Array.isArray(data.actions) || data.actions.length !== 1) return null;
  const action = data.actions[0];
  const kind = action?.action_id;
  if (kind === 'lp_confirm' && data.container?.is_ephemeral === false) return null;
  if (action?.type !== 'button' || typeof action.value !== 'string' ||
      !['lp_link', 'lp_approve', 'lp_reject', 'lp_confirm'].includes(kind)) return null;
  const parts = (action.value as string).split(':');
  if (parts.length !== (kind === 'lp_confirm' ? 3 : 2) || !parts.every(id => uuid.test(id))) return null;
  return {
    appId, teamId, slackUserId, responseUrl, kind, signedAt,
    requestId: parts[0]!, connectionId: parts[1]!, linkId: parts[2],
  };
}

const unavailable = 'This request is no longer available. Check the current request in LingoPulse.';
const unknown = 'Unable to confirm the result. Check the LingoPulse audit log before taking another action.';

async function processAction(action: Action, env: Env, url: string, defer: (task: Promise<unknown>) => void) {
  const db = createDb(env.DATABASE_URL);
  const { requestId, signedAt, kind } = action;
  const reply = (text: string) => sendSlackEphemeral(action.responseUrl, action.teamId, { text });
  // Treat the payload as an identifier only. Resolve the project, environment,
  // request and role on the server, including for a previously valid button.
  const target = (await db.execute<{
    projectId: string; projectName: string; environment: EnvironmentName; requester: string;
  }>(sql`
    SELECT p.id AS "projectId", p.name AS "projectName", e.name AS environment, q.requested_by AS requester
    FROM release_requests q JOIN environments e ON e.id = q.environment_id
    JOIN projects p ON p.id = e.project_id
    WHERE q.id = ${requestId} AND q.decision IS NULL
  `)).rows[0];
  if (!target) return reply(unavailable);
  const { projectId, projectName, environment } = target;
  const reviewer = await findSlackReviewer(db, projectId, action, signedAt);
  if (kind === 'lp_link') {
    if (reviewer) return reply('Your Slack account is already linked. Return to the request to review it.');
    const code = await issueSlackCode(db, projectId, action, signedAt);
    if (!code) return reply('Unable to issue a code. Check the Slack connection in project settings.');
    return sendSlackEphemeral(action.responseUrl, action.teamId, {
      text: 'A private LingoPulse connection code is available for five minutes.',
      blocks: [{ type: 'section', text: { type: 'plain_text', emoji: false,
        text: 'Enter this code in the Slack settings of your LingoPulse project within 5 minutes. Never share it.\n' + code } }],
    });
  }
  if (!reviewer) return reply('Only linked owners or admins can decide. Use Connect account on this request first.');
  if (reviewer.userId === target.requester) return reply('A different owner or admin must review your request.');
  const actor = { type: 'user' as const, id: reviewer.userId, name: reviewer.name };
  if (kind === 'lp_reject') {
    const decision = await rejectRelease(env, projectId, requestId, actor, null, defer, reviewer);
    return reply(decision?.rejected ? 'Request rejected. No release was published.' : unavailable);
  }
  if (kind === 'lp_confirm' && reviewer.linkId !== action.linkId) return reply(unavailable);
  const diff = await readReleaseDiff(db, projectId, environment);
  if (!diff || diff.pending_request?.id !== requestId || diff.pending_request.stale ||
      !validSnapshot(diff, environment)) return reply(unavailable);
  const preview = {
    projectId, projectName, env: environment, requestId, dashboardUrl: env.DASHBOARD_URL,
    changes: diff.changes, connectionId: action.connectionId, linkId: reviewer.linkId,
    defaultLocale: diff.default_locale, activeDefaultLocale: diff.manifest_json?.defaultLocale ?? null,
    experimentCount: diff.experiments.length, experimentsChanged: diff.experiments_changed,
  };
  if (kind === 'lp_approve') {
    return sendSlackEphemeral(action.responseUrl, action.teamId, buildSlackPreview(preview));
  }
  if (!canApproveInSlack(preview)) return reply('Review the complete change in LingoPulse before publishing.');
  // The original request, the preview and commit must all match this revision.
  const result = await publishRelease(env, url, projectId, {
    env: environment, requestId, reviewToken: diff.review_token,
  }, actor, defer, reviewer);
  if (result.status === 201) return reply('Approved and published. The result is in the release audit log.');
  return reply(result.status === 409 ? unavailable : unknown);
}

slackActions.post('/interactions', bodyLimit({ maxSize: 256 * 1024 }), async c => {
  const { SLACK_SIGNING_SECRET: secret, SLACK_APP_ID: appId } = c.env;
  if (!secret || secret.length < 16 || !appId || !/^A[A-Z0-9]{1,31}$/.test(appId)) return c.body(null, 503);
  if (c.req.header('content-type')?.split(';')[0]?.trim() !== 'application/x-www-form-urlencoded') return c.body(null, 415);
  const raw = await c.req.arrayBuffer();
  const timestamp = c.req.header('x-slack-request-timestamp') ?? '';
  if (!await verify(raw, timestamp, c.req.header('x-slack-signature') ?? '', secret)) return c.body(null, 401);
  const action = parseAction(raw, appId, Number(timestamp));
  if (!action) return c.body(null, 400);
  // Slack needs an immediate acknowledgement. Keep DB work, R2 delivery
  // and private replies in the Worker lifetime, without logging raw payloads.
  const defer = (task: Promise<unknown>) => c.executionCtx.waitUntil(task);
  defer(processAction(action, c.env, c.req.url, defer).catch(() =>
    sendSlackEphemeral(action.responseUrl, action.teamId, { text: unknown })
  ));
  return c.body(null, 200);
});
