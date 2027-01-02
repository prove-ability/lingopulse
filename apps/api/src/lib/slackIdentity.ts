import { sql } from 'drizzle-orm';
import type { Env } from '../types.js';
import { sha256Hex } from './crypto.js';
import type { Database } from './db.js';

type SlackEnv = Pick<Env, 'SLACK_APP_ID' | 'SLACK_SIGNING_SECRET'>;
type SlackConnection = { connectionId: string; teamId: string; appId: string };
export type SlackIdentity = SlackConnection & { slackUserId: string };
export type SlackReviewer = SlackIdentity & { userId: string; name: string | null; linkId: string };

function configuredApp(env: SlackEnv) {
  const id = env.SLACK_APP_ID;
  return id && /^A[A-Z0-9]{1,31}$/.test(id) && (env.SLACK_SIGNING_SECRET?.trim().length ?? 0) >= 16 ? id : null;
}

// The webhook never leaves PostgreSQL in any settings or identity query.
// Only canonical Slack URLs can opt in. Custom/legacy URLs stay notification-only.
const team = sql`substring(p.slack_webhook_url FROM
  '^https://hooks[.]slack(?:-gov)?[.]com/services/(T[A-Z0-9]{1,31})/B[A-Z0-9]{1,31}/[A-Za-z0-9_-]+$')`;
const webhookHash = sql`encode(sha256(convert_to(p.slack_webhook_url, 'UTF8')), 'hex')`;
const activeConnection = sql`slack_approval_connections c
  JOIN projects p ON p.id = c.project_id AND c.webhook_hash = ${webhookHash} AND c.team_id = ${team}`;

export async function getSlackConnection(
  db: Database, projectId: string, env: SlackEnv, expectedWebhook?: string | null
) {
  const appId = configuredApp(env);
  if (!appId || expectedWebhook === null) return null;
  // A queued notification must not receive buttons from a replacement channel.
  const destination = expectedWebhook === undefined ? sql`TRUE` : sql`c.webhook_hash = ${await sha256Hex(expectedWebhook)}`;
  const result = await db.execute<SlackConnection>(sql`
    SELECT c.id AS "connectionId", c.team_id AS "teamId", c.app_id AS "appId"
    FROM ${activeConnection} WHERE p.id = ${projectId} AND c.app_id = ${appId} AND ${destination}
  `);
  return result.rows[0] ?? null;
}

export async function slackStatus(db: Database, projectId: string, userId: string, env: SlackEnv) {
  const appId = configuredApp(env);
  const result = await db.execute<{ teamId: string | null; enabled: boolean; slackUserId: string | null }>(sql`
    SELECT ${team} AS "teamId", c.id IS NOT NULL AS enabled, l.slack_user_id AS "slackUserId"
    FROM projects p JOIN org_members m ON m.org_id = p.org_id AND m.user_id = ${userId}
    LEFT JOIN slack_approval_connections c ON c.project_id = p.id AND c.app_id = ${appId}
      AND c.team_id = ${team} AND c.webhook_hash = ${webhookHash}
    LEFT JOIN slack_approval_links l ON l.connection_id = c.id AND l.member_id = m.id AND l.user_id = m.user_id
    WHERE p.id = ${projectId} AND m.role IN ('owner', 'admin')
  `);
  const row = result.rows[0];
  return row ? { ...row, appId, available: !!(row.teamId && appId) } : null;
}

export async function setSlackEnabled(
  db: Database, projectId: string, userId: string, env: SlackEnv, enabled: boolean
) {
  const appId = configuredApp(env);
  if (enabled && !appId) return false;
  const owner = sql`
    SELECT p.id, ${team} AS team, ${webhookHash} AS hash
    FROM projects p JOIN org_members m ON m.org_id = p.org_id AND m.user_id = ${userId}
    WHERE p.id = ${projectId} AND m.role = 'owner' FOR UPDATE OF p FOR SHARE OF m
  `;
  // Replacing the webhook or Slack app requires a new opt-in and new links.
  // Repeating the exact same opt-in must preserve existing links.
  const result = await db.execute<{ ok: boolean }>(sql`
    WITH owner AS (${owner}), removed AS (
      DELETE FROM slack_approval_connections c USING owner o
      WHERE c.project_id = o.id AND (${!enabled} OR c.app_id IS DISTINCT FROM ${appId}
        OR c.webhook_hash IS DISTINCT FROM o.hash)
      RETURNING c.id
    ), enabled AS (
      INSERT INTO slack_approval_connections(project_id, team_id, webhook_hash, app_id)
      SELECT o.id, o.team, o.hash, ${appId} FROM owner o LEFT JOIN removed ON true
      WHERE ${enabled} AND o.team IS NOT NULL
      ON CONFLICT (project_id) DO NOTHING
    )
    SELECT EXISTS(SELECT FROM owner WHERE ${!enabled} OR team IS NOT NULL) AS ok
  `);
  return !!result.rows[0]?.ok;
}

function matches(projectId: string, identity: SlackIdentity) {
  return sql`p.id = ${projectId} AND c.id = ${identity.connectionId}
    AND c.app_id = ${identity.appId} AND c.team_id = ${identity.teamId}`;
}

// Call only after verifying Slack's signature, timestamp and configured app ID.
// Return the code exclusively to the clicking user's ephemeral Slack response.
export async function issueSlackCode(db: Database, projectId: string, identity: SlackIdentity, signedAt: number) {
  if (!/^[UW][A-Z0-9]{1,31}$/.test(identity.slackUserId) || !Number.isSafeInteger(signedAt)) return null;
  const code = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
  const hash = await sha256Hex(code);
  const result = await db.execute(sql`
    INSERT INTO slack_approval_codes(connection_id, slack_user_id, signed_at, code_hash)
    SELECT c.id, ${identity.slackUserId}, to_timestamp(${signedAt}), ${hash}
    FROM ${activeConnection}
    WHERE ${matches(projectId, identity)}
      AND to_timestamp(${signedAt}) BETWEEN now() - interval '5 minutes' AND now() + interval '30 seconds'
      AND NOT EXISTS (SELECT FROM slack_approval_links l
        WHERE l.connection_id = c.id AND l.slack_user_id = ${identity.slackUserId})
    FOR SHARE OF c, p
    ON CONFLICT (connection_id, slack_user_id) DO UPDATE
      SET signed_at = excluded.signed_at, code_hash = excluded.code_hash
      WHERE slack_approval_codes.signed_at < excluded.signed_at
    RETURNING connection_id
  `);
  return result.rows.length ? code : null;
}

export async function linkSlackAccount(
  db: Database, projectId: string, userId: string, env: SlackEnv, code: string
) {
  const appId = configuredApp(env);
  if (!appId || !/^[a-f0-9]{32}$/.test(code)) return false;
  // Consume once even if a unique constraint prevents binding. No transfer
  // between users or projects, and a new link always has a fresh identity.
  const result = await db.execute(sql`
    WITH reviewer AS (
      SELECT c.id, m.id AS member_id, m.user_id
      FROM ${activeConnection}
      JOIN org_members m ON m.org_id = p.org_id AND m.user_id = ${userId}
      WHERE p.id = ${projectId} AND c.app_id = ${appId} AND m.role IN ('owner', 'admin')
      FOR SHARE OF m, c, p
    ), consumed AS (
      UPDATE slack_approval_codes k SET code_hash = NULL FROM reviewer r
      WHERE k.connection_id = r.id AND k.code_hash = ${await sha256Hex(code)}
        AND k.signed_at > clock_timestamp() - interval '5 minutes'
      RETURNING k.connection_id, k.slack_user_id, r.member_id, r.user_id
    )
    INSERT INTO slack_approval_links(connection_id, slack_user_id, member_id, user_id)
    SELECT * FROM consumed ON CONFLICT DO NOTHING RETURNING id
  `);
  return result.rows.length === 1;
}

export async function unlinkSlackAccount(db: Database, projectId: string, userId: string) {
  // Revoke any concurrently issued code and refuse delayed Connect clicks
  // from before this unlink, even if newer than the last redeemed code.
  await db.execute(sql`
    WITH revoked AS (
      DELETE FROM slack_approval_links l USING slack_approval_connections c
      WHERE c.project_id = ${projectId} AND l.connection_id = c.id AND l.user_id = ${userId}
      RETURNING l.connection_id, l.slack_user_id
    )
    UPDATE slack_approval_codes k SET code_hash = NULL, signed_at = greatest(k.signed_at, clock_timestamp())
    FROM revoked r WHERE k.connection_id = r.connection_id AND k.slack_user_id = r.slack_user_id
  `);
}

const activeLink = sql`${activeConnection}
  JOIN slack_approval_links l ON l.connection_id = c.id
  JOIN org_members m ON m.id = l.member_id AND m.org_id = p.org_id AND m.user_id = l.user_id
    AND m.role IN ('owner', 'admin')`;

export async function findSlackReviewer(
  db: Database, projectId: string, identity: SlackIdentity, signedAt: number
): Promise<SlackReviewer | null> {
  if (!Number.isSafeInteger(signedAt)) return null;
  const result = await db.execute<{ userId: string; linkId: string; name: string | null }>(sql`
    SELECT m.user_id AS "userId", l.id AS "linkId", u.name
    FROM ${activeLink} LEFT JOIN users u ON u.id = m.user_id
    WHERE ${matches(projectId, identity)} AND l.slack_user_id = ${identity.slackUserId}
      AND l.linked_at <= to_timestamp(${signedAt})
  `);
  const row = result.rows[0];
  if (!row) return null;
  // Callers may pass a full Slack callback. Never copy its response URL or
  // other untrusted fields into the reviewer record.
  const { appId, teamId, slackUserId, connectionId } = identity;
  const name = row.name?.trim();
  return {
    appId, teamId, slackUserId, connectionId, ...row,
    name: name && !/@|lp_sess_|sk_(?:live|dev|stg|cli)_/i.test(name) ? name : null,
  };
}

// Used inside the final guarded approval or rejection statement. Revalidate
// the exact link, even if the same user unlinked and linked again during upload.
export function slackCommitGuard(projectId: string, actorId: string | null, reviewer: SlackReviewer) {
  return sql`EXISTS (
    SELECT FROM ${activeLink}
    WHERE ${matches(projectId, reviewer)} AND m.user_id = ${actorId}
      AND l.id = ${reviewer.linkId} AND l.slack_user_id = ${reviewer.slackUserId}
    FOR SHARE OF p, c, l, m
  )`;
}
