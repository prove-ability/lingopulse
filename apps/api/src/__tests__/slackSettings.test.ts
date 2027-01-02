import { readFile } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { app, bootstrap, env, migration, pg } from './releaseFixture.js';
import { generateApiKey } from '../lib/auth.js';
import { createDb } from '../lib/db.js';
import { signUserSession } from '../lib/session.js';
import {
  findSlackReviewer, getSlackConnection, issueSlackCode, slackCommitGuard, type SlackReviewer,
} from '../lib/slackIdentity.js';

const url = 'https://hooks.slack.com/services/TWORK/BCHANNEL/test-fixture';
const operator = { ...env, SLACK_APP_ID: 'AAPP', SLACK_SIGNING_SECRET: 'synthetic-slack-secret' };
const now = () => Math.floor(Date.now() / 1000);
const db = () => createDb(env.DATABASE_URL);

async function actor(name: string) {
  const user = { userId: crypto.randomUUID(), name, email: name + '@example.test' };
  const { token } = await signUserSession(user, env.AUTH_SESSION_SECRET!);
  return { ...user, token };
}

async function workspace() {
  const [owner, admin, editor] = await Promise.all([actor('Owner'), actor('Admin'), actor('Editor')]);
  const { id } = await bootstrap('workspace', owner.token);
  for (const m of [admin, editor]) {
    await pg.query('INSERT INTO org_members(org_id, user_id, email, role) SELECT org_id,$1,$2,$3 FROM projects WHERE id=$4',
      [m.userId, m.email, m.name.toLowerCase(), id]);
  }
  await pg.query('UPDATE projects SET slack_webhook_url = $1 WHERE id=$2', [url, id]);
  const call = async (method = 'GET', token = owner.token, data?: object, settings = env) => {
    const tasks: Promise<unknown>[] = [];
    const response = await app.request('/api/v1/projects/' + id + '/slack/approvals' + (['POST', 'DELETE'].includes(method) ? '/link' : ''), {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
    }, settings, { waitUntil(task) { tasks.push(task); }, passThroughOnException() {}, props: {} });
    await Promise.all(tasks);
    return response;
  };
  const request = (method = 'GET', token = owner.token, data?: object) => call(method, token, data, operator);
  const enable = async () => {
    const enabled = await request('PUT', owner.token, { enabled: true });
    expect(enabled.status).toBe(200);
    const connection = await getSlackConnection(db(), id, operator);
    expect(connection).toMatchObject({ appId: 'AAPP', teamId: 'TWORK' });
    return { ...connection!, slackUserId: 'UUSER' };
  };
  const guard = async (reviewer: SlackReviewer) => {
    const result = await db().execute<{ valid: boolean }>(sql`
      SELECT ${slackCommitGuard(id, reviewer.userId, reviewer)} AS valid
    `);
    return result.rows[0]?.valid;
  };
  return { id, owner, admin, editor, call, request, enable, guard };
}

it('defaults to notification-only and requires a signed-in project owner to opt in', async () => {
  const { id, owner, admin, editor, request, call, enable } = await workspace();
  expect(await (await call()).json()).toMatchObject({ available: false, enabled: false, appId: null });
  expect((await call('PUT', owner.token, { enabled: true })).status).toBe(409);
  expect((await request('PUT', admin.token, { enabled: true })).status).toBe(403);
  const denied = [editor.token, env.ADMIN_BOOTSTRAP_TOKEN];
  for (const type of ['secret', 'cli_read', 'cli_write'] as const) {
    const key = await generateApiKey(type);
    await pg.query(`INSERT INTO api_keys(project_id,name,key_type,key_prefix,key_hash)
      VALUES ($1,'local',$2,$3,$4)`, [id, type, key.keyPrefix, key.keyHash]);
    denied.push(key.rawKey);
  }
  for (const token of denied) {
    for (const method of ['GET', 'PUT', 'POST', 'DELETE']) {
      expect((await request(method, token, method === 'GET' ? undefined : { enabled: true })).status).toBe(403);
    }
  }
  const status = await request('GET', admin.token);
  expect(status.headers.get('Cache-Control')).toBe('no-store');
  expect(await status.json()).toEqual({
    ok: true, enabled: false, available: true, teamId: 'TWORK', slackUserId: null, appId: 'AAPP',
  });
  const connection = await enable();
  expect(await enable()).toEqual(connection);
  expect(await getSlackConnection(db(), id, operator, url)).toMatchObject({ connectionId: connection.connectionId });
  expect(await getSlackConnection(db(), id, operator, url + '2')).toBeNull();
  expect(await getSlackConnection(db(), id, operator, null)).toBeNull();
  const changed = { ...operator, SLACK_APP_ID: 'ADIFFERENT' };
  expect(await getSlackConnection(db(), id, changed)).toBeNull();
  expect(await (await call('PUT', owner.token, { enabled: true }, changed)).json()).toMatchObject({
    enabled: true, appId: 'ADIFFERENT',
  });
  expect((await enable()).connectionId).not.toBe(connection.connectionId);
  await pg.exec("UPDATE projects SET slack_webhook_url = 'https://hooks.slack.com/services/demo/legacy/key'");
  expect(await (await request()).json()).toMatchObject({ available: false, enabled: false });
  expect((await request('PUT', owner.token, { enabled: true })).status).toBe(409);
});

it('binds a private code to one project, one Slack actor and one current LingoPulse member', async () => {
  const { id, owner, admin, editor, request, enable, guard } = await workspace();
  const identity = await enable();
  const signed = now() - 3;
  const code = await issueSlackCode(db(), id, identity, signed);
  expect(code).toMatch(/^[a-f0-9]{32}$/);
  const stored = (await pg.query<{ code_hash: string }>('SELECT code_hash FROM slack_approval_codes')).rows[0]!;
  expect(stored.code_hash).toMatch(/^[a-f0-9]{64}$/);
  expect(stored.code_hash).not.toContain(code);
  expect(await issueSlackCode(db(), id, identity, signed)).toBeNull();
  const other = await bootstrap('second', owner.token);
  expect(await issueSlackCode(db(), other.id, identity, signed + 1)).toBeNull();
  const wrong = await app.request('/api/v1/projects/' + other.id + '/slack/approvals/link', {
    method: 'POST', headers: { Authorization: 'Bearer ' + owner.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  }, operator);
  expect(wrong.status).toBe(409);
  expect((await request('POST', editor.token, { code })).status).toBe(403);
  const linked = await request('POST', admin.token, { code, userId: owner.userId, slackUserId: 'UOTHER' });
  expect(await linked.json()).toMatchObject({ ok: true, enabled: true, slackUserId: 'UUSER' });
  expect(await (await request()).json()).toMatchObject({ slackUserId: null });
  expect((await request('POST', owner.token, { code })).status).toBe(409);
  expect(await issueSlackCode(db(), id, identity, signed + 1)).toBeNull();
  expect(await findSlackReviewer(db(), id, identity, signed)).toBeNull();
  const callback = { ...identity, responseUrl: 'never stored' };
  const reviewer = await findSlackReviewer(db(), id, callback, now() + 2);
  expect(reviewer).toMatchObject({ userId: admin.userId, ...identity });
  expect(reviewer).not.toHaveProperty('responseUrl');
  expect(await guard(reviewer!)).toBe(true);
  for (const change of [{ teamId: 'TOTHER' }, { appId: 'AOTHER' }, { slackUserId: 'UOTHER' }]) {
    expect(await findSlackReviewer(db(), id, { ...identity, ...change }, now() + 2)).toBeNull();
    expect(await guard({ ...reviewer!, ...change })).toBe(false);
  }
  await pg.exec("UPDATE org_members SET role='viewer' WHERE role='admin'");
  expect((await request('GET', admin.token)).status).toBe(403);
  expect(await guard(reviewer!)).toBe(false);
  expect(await findSlackReviewer(db(), id, identity, now() + 2)).toBeNull();
  await pg.query("DELETE FROM org_members WHERE user_id=$1", [admin.userId]);
  expect((await pg.query('SELECT id FROM slack_approval_links')).rows).toEqual([]);
});

it('grants only one account link when two reviewers redeem the same code', async () => {
  const { id, owner, admin, request, enable } = await workspace();
  const identity = await enable();
  const code = await issueSlackCode(db(), id, identity, now());
  const results = await Promise.all([owner, admin].map(m => request('POST', m.token, { code })));
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  expect((await pg.query('SELECT code_hash FROM slack_approval_codes')).rows).toEqual([{ code_hash: null }]);
  const linked = results[0]!.status === 200 ? owner : admin;
  expect(await findSlackReviewer(db(), id, identity, now() + 2)).toMatchObject({ userId: linked.userId });
});

it('expires, consumes and supersedes link codes without allowing account transfers or stale confirmations', async () => {
  const { id, owner, admin, request, enable, guard } = await workspace();
  const identity = await enable();
  const t = now() - 20;
  const expired = await issueSlackCode(db(), id, identity, t);
  await pg.exec("UPDATE slack_approval_codes SET signed_at = now() - interval '6 minutes'");
  expect((await request('POST', owner.token, { code: expired })).status).toBe(409);
  const old = await issueSlackCode(db(), id, identity, t + 1);
  const code = await issueSlackCode(db(), id, identity, t + 2);
  expect((await request('POST', owner.token, { code: old })).status).toBe(409);
  expect((await request('POST', owner.token, { code })).status).toBe(200);
  const reviewer = await findSlackReviewer(db(), id, identity, now() + 2);
  const other = await issueSlackCode(db(), id, { ...identity, slackUserId: 'UOTHER' }, t + 3);
  expect((await request('POST', owner.token, { code: other })).status).toBe(409);
  expect((await request('POST', admin.token, { code: other })).status).toBe(409);
  expect((await request('DELETE', owner.token)).status).toBe(200);
  expect(await guard(reviewer!)).toBe(false);
  expect((await request('POST', admin.token, { code })).status).toBe(409);
  expect(await issueSlackCode(db(), id, identity, t + 2)).toBeNull();
  expect(await issueSlackCode(db(), id, identity, t + 4)).toBeNull();
  const fresh = await issueSlackCode(db(), id, identity, now() + 1);
  expect((await request('POST', owner.token, { code: fresh })).status).toBe(200);
  expect(await guard(reviewer!)).toBe(false);
  const relinked = await findSlackReviewer(db(), id, identity, now() + 2);
  expect(await guard(relinked!)).toBe(true);
  await pg.query('UPDATE projects SET slack_webhook_url = $1', [url + '2']);
  expect(await guard(relinked!)).toBe(false);
  expect(await getSlackConnection(db(), id, operator)).toBeNull();
  const reset = await enable();
  expect(reset.connectionId).not.toBe(identity.connectionId);
  expect(await findSlackReviewer(db(), id, reset, now() + 2)).toBeNull();
  expect((await request('PUT', owner.token, { enabled: false })).status).toBe(200);
  expect(await getSlackConnection(db(), id, operator)).toBeNull();
  expect(await issueSlackCode(db(), id, reset, now())).toBeNull();
});

it('invalidates old Slack links and buttons when the webhook is replaced, even if later restored', async () => {
  const { id, owner, enable } = await workspace();
  const identity = await enable();
  const change = (slackWebhookUrl: string | null) => app.request('/api/v1/projects/' + id, {
    method: 'PATCH', headers: { Authorization: 'Bearer ' + owner.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ slackWebhookUrl }),
  }, operator);
  expect((await change(url)).status).toBe(200);
  expect(await enable()).toEqual(identity);
  expect((await change(url + '2')).status).toBe(200);
  expect((await change(url)).status).toBe(200);
  expect(await getSlackConnection(db(), id, operator)).toBeNull();
  expect((await enable()).connectionId).not.toBe(identity.connectionId);
  expect(await issueSlackCode(db(), id, identity, now())).toBeNull();
  expect((await change(null)).status).toBe(200);
  expect((await pg.query('SELECT id FROM slack_approval_connections')).rows).toEqual([]);
});

it('upgrades a pre-Slack schema twice without enabling actions or assigning past decisions to Slack', async () => {
  const { id, enable } = await workspace();
  const upgrade = await readFile(new URL('005-slack-approvals.sql', migration), 'utf8');
  await pg.exec('BEGIN');
  try {
    await pg.exec(`
      DROP TABLE slack_approval_links, slack_approval_codes, slack_approval_connections;
      ALTER TABLE release_requests DROP COLUMN decision_slack_team_id, DROP COLUMN decision_slack_user_id;
      INSERT INTO release_requests (environment_id,review_token,requested_by,decision,decided_by,decision_id,decided_at)
      SELECT id, repeat('0',64), gen_random_uuid(), 'reject', gen_random_uuid(), gen_random_uuid(), now()
      FROM environments WHERE name = 'prod';
    `);
    await pg.exec(upgrade);
    expect(await getSlackConnection(db(), id, operator)).toBeNull();
    const identity = await enable();
    await pg.exec(upgrade);
    expect(await enable()).toEqual(identity);
    const result = await pg.query('SELECT decision, decision_slack_team_id, decision_slack_user_id FROM release_requests');
    expect(result.rows).toEqual([{ decision: 'reject', decision_slack_team_id: null, decision_slack_user_id: null }]);
    await expect(pg.exec("UPDATE release_requests SET decision_slack_user_id = 'UOTHER'")).rejects.toMatchObject({ code: '23514' });
  } finally {
    await pg.exec('ROLLBACK');
  }
});
