import { createHmac } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { app, bootstrap, env, objects, pg, put, writeObject } from './releaseFixture.js';
import { signUserSession } from '../lib/session.js';

const operator = {
  ...env, SLACK_APP_ID: 'AAPP', SLACK_SIGNING_SECRET: 'synthetic-signature-fixture',
  DASHBOARD_URL: 'https://dashboard.example.test',
};
const hook = 'https://hooks.slack.com/services/TWORK/BCHANNEL/test-fixture';
const responseUrl = 'https://hooks.slack.com/actions/TWORK/123/response-fixture';
const slack = { teamId: 'TWORK', userId: 'UUSER' };
type Button = { type: 'button'; action_id: string; value: string };
type Message = { text: string; blocks?: { text?: { text: string }; elements?: Button[] }[] };
function button(message: Message, id: string) {
  const result = message.blocks?.flatMap(b => b.elements ?? []).find(b => b.action_id === id);
  expect(result, JSON.stringify(message)).toBeDefined();
  return result!;
}

afterEach(() => vi.unstubAllGlobals());

async function fixture(enabled = true, fail = false) {
  const messages: Message[] = [];
  const replies: Message[] = [];
  const destinations: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    destinations.push(url);
    (url === hook ? messages : replies).push(JSON.parse(String(init.body)));
    if (fail) throw new Error('offline');
    return new Response('ok');
  });
  const settings = enabled ? operator : { ...env, DASHBOARD_URL: operator.DASHBOARD_URL };
  const actor = async (name: string) => {
    const user = { userId: crypto.randomUUID(), name, email: name + '@example.test' };
    return { ...user, ...await signUserSession(user, env.AUTH_SESSION_SECRET!) };
  };
  const owner = await actor('Owner');
  const editor = await actor('Editor');
  const { id } = await bootstrap('actions', owner.token);
  await pg.query("INSERT INTO org_members(org_id,user_id,email,role) SELECT org_id,$1,$2,'editor' FROM projects WHERE id=$3",
    [editor.userId, editor.email, id]);
  await pg.query('UPDATE projects SET slack_webhook_url=$1 WHERE id=$2', [hook, id]);
  const run = async (path: string, init: RequestInit) => {
    const tasks: Promise<unknown>[] = [];
    const res = await app.request('https://api.example.test/api/v1' + path, init, settings, {
      waitUntil(p) { tasks.push(p); }, passThroughOnException() {}, props: {},
    });
    for (const task of tasks) await task;
    return res;
  };
  const api = (path: string, data?: object, token = owner.token, method = data ? 'POST' : 'GET') =>
    run('/projects/' + id + path, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: data && JSON.stringify(data),
    });
  const click = (action: Button, overrides: object = {}, offset = 2, key = operator.SLACK_SIGNING_SECRET) => {
    const raw = new URLSearchParams({ payload: JSON.stringify({
      type: 'block_actions', api_app_id: operator.SLACK_APP_ID, team: { id: slack.teamId },
      user: { id: slack.userId }, response_url: responseUrl, actions: [action],
      container: { is_ephemeral: action.action_id === 'lp_confirm' }, ...overrides,
    }) }).toString();
    const ts = String(Math.floor(Date.now() / 1000) + offset);
    const signature = createHmac('sha256', key).update('v0:' + ts + ':' + raw).digest('hex');
    return run('/slack/interactions', {
      method: 'POST', body: raw, headers: {
        'Content-Type': 'application/x-www-form-urlencoded', 'X-Slack-Request-Timestamp': ts,
        'X-Slack-Signature': 'v0=' + signature,
      },
    });
  };
  const save = async (en: string) => {
    expect((await api('/strings', { key: 'title', translations: { en } }, editor.token, 'PUT')).status).toBe(200);
  };
  if (enabled) expect((await api('/slack/approvals', { enabled }, owner.token, 'PUT')).status).toBe(200);
  await save('Private release draft');
  const { reviewToken } = await (await api('/releases/diff?env=prod')).json() as { reviewToken: string };
  const submitted = await api('/releases/requests', { env: 'prod', reviewToken, notes: 'Editor notes' }, editor.token);
  expect(submitted.status).toBe(201);
  const { request } = await submitted.json() as { request: { id: string } };
  const requestId = request.id;
  const notice = messages[0]!;
  const link = async () => {
    expect((await click(button(notice, 'lp_link'))).status).toBe(200);
    const reply = replies.at(-1)!;
    expect(reply).toMatchObject({ response_type: 'ephemeral', replace_original: false });
    const code = reply.blocks?.[0]?.text?.text.split('\n').at(-1);
    expect(code).toMatch(/^[a-f0-9]{32}$/);
    expect((await api('/slack/approvals/link', { code })).status).toBe(200);
    expect((await api('/slack/approvals/link', { code })).status).toBe(409);
  };
  const preview = async () => {
    await link();
    await click(button(notice, 'lp_approve'));
    const reply = replies.at(-1)!;
    expect(reply).toMatchObject({ response_type: 'ephemeral' });
    expect(JSON.stringify(reply)).toContain('Private release draft');
    return button(reply, 'lp_confirm');
  };
  const audit = async (target = requestId) => {
    const res = await api('/releases/audit?env=prod&requestId=' + target);
    expect(res.status).toBe(200);
    const page = await res.json() as { requestId: string; events: { action: string; createdAt: string }[] };
    expect(page.requestId).toBe(target);
    return page.events;
  };
  return { id, owner, editor, notice, link, preview, messages, destinations, replies, api, click, save, audit,
    input: { requestId, reviewToken, env: 'prod' } };
}

it('publishes only after a private review and records one attributable decision even on retries', async () => {
  const { id, owner, notice, preview, destinations, click, audit, api, input, messages } = await fixture();
  const confirm = await preview();
  expect(await audit()).toMatchObject([{ action: 'request' }]);
  expect(objects.size).toBe(0);
  expect((await click(confirm, { container: { is_ephemeral: false } })).status).toBe(400);
  expect((await click(confirm)).status).toBe(200);
  expect((await click(confirm)).status).toBe(200);
  await click(button(notice, 'lp_reject'));
  const events = await audit();
  expect(events).toMatchObject([
    { action: 'publish', slack: null, status: 'succeeded', toVersion: 1 },
    { action: 'approve', slack, actor: { type: 'user', id: owner.userId } },
    { action: 'request', slack: null },
  ]);
  expect(Date.parse(events[1]!.createdAt)).toBeGreaterThan(0);
  expect(await audit(crypto.randomUUID())).toEqual([]);
  expect((await api('/releases/audit?env=prod&requestId=bad')).status).toBe(400);
  expect(messages).toHaveLength(2);
  expect(messages[1]?.text).toContain('Published');
  for (const message of messages) {
    expect(JSON.stringify(message)).toContain(operator.DASHBOARD_URL + '/?project=' + id + '&env=prod&request=' + input.requestId);
    for (const secret of [input.reviewToken, 'Private release draft', 'Editor notes', responseUrl]) {
      expect(JSON.stringify(message)).not.toContain(secret);
    }
  }
  expect(new Set(destinations)).toEqual(new Set([hook, responseUrl]));
});

it('rejects only as the linked reviewer and keeps the identity after unlinking', async () => {
  const { notice, link, api, click, messages, audit, owner } = await fixture();
  const reject = button(notice, 'lp_reject');
  await click(reject);
  await link();
  await click(reject, { user: { id: 'UOTHER' } });
  await click(reject, { team: { id: 'TOTHER' }, response_url: responseUrl.replace('TWORK', 'TOTHER') });
  expect(await audit()).toHaveLength(1);
  await click(reject);
  await api('/slack/approvals/link', undefined, owner.token, 'DELETE');
  expect(await audit()).toMatchObject([
    { action: 'reject', actor: { id: owner.userId }, slack }, { action: 'request', slack: null },
  ]);
  expect(messages[1]?.text).toContain('rejected');
  expect(objects.size).toBe(0);
});

it('refuses invalid Slack credentials, malformed callbacks and non-private reply endpoints before processing', async () => {
  const { notice, click, destinations, audit } = await fixture();
  const action = button(notice, 'lp_link');
  expect((await click(action, {}, 0, 'wrong')).status).toBe(401);
  for (const age of [-301, 60]) expect((await click(action, {}, age)).status).toBe(401);
  for (const override of [{ api_app_id: 'AOTHER' }, { actions: [] }, { response_url: hook },
    { response_url: 'https://example.test/actions/TWORK/123/secret' }, { user: { id: 'UUSER', team_id: 'TOTHER' } }]) {
    expect((await click(action, override)).status).toBe(400);
  }
  expect(destinations).toEqual([hook]);
  expect(await audit()).toHaveLength(1);
});

it.each(['edit', 'experiment', 'revoke', 'unlink'])('rechecks the reviewed revision and role at publication (%s)', async change => {
  const { owner, api, preview, click, audit, save, messages } = await fixture();
  const confirm = await preview();
  if (change === 'edit') await save('Unreviewed change');
  else if (change === 'experiment') await pg.exec(`
    INSERT INTO experiments(environment_id, string_key_id, name, status)
    SELECT e.id, k.id, 'Experiment', 'running' FROM environments e
      JOIN string_keys k ON k.project_id = e.project_id WHERE e.name = 'prod';
    INSERT INTO experiment_variants(experiment_id, variant_key, messages)
    SELECT id, v, jsonb_build_object('en', v) FROM experiments CROSS JOIN (VALUES ('A'),('B')) variants(v);
  `);
  else put.mockImplementationOnce(async (...args) => {
    if (change === 'unlink') await api('/slack/approvals/link', undefined, owner.token, 'DELETE');
    else await pg.query("UPDATE org_members SET role='viewer' WHERE user_id=$1", [owner.userId]);
    return writeObject(...args);
  });
  await click(confirm);
  expect(await audit()).toMatchObject([{ action: 'request' }]);
  if (change === 'experiment') expect(put).not.toHaveBeenCalled();
  expect(messages).toHaveLength(1);
  expect([...objects.keys()].some(key => key.endsWith('manifest.json'))).toBe(false);
});

it('keeps dashboard approval independent of Slack and ignores spoofed decision attribution', async () => {
  const { api, input, messages, click, audit } = await fixture(false, true);
  expect(JSON.stringify(messages)).not.toContain('lp_link');
  expect((await click({ type: 'button', action_id: 'lp_link', value: '' })).status).toBe(503);
  expect((await api('/releases', { ...input, slack })).status).toBe(201);
  expect(await audit()).toMatchObject([{ action: 'publish' }, { action: 'approve', slack: null }, { action: 'request' }]);
  expect(messages).toHaveLength(2);
});

it('keeps the approving identity and warns the channel when manifest delivery fails', async () => {
  const { preview, click, audit, messages } = await fixture();
  const confirm = await preview();
  put.mockImplementationOnce(writeObject).mockRejectedValueOnce(new Error('bucket unavailable'));
  await click(confirm);
  await click(confirm);
  expect(await audit()).toMatchObject([
    { action: 'publish', status: 'failed' }, { action: 'approve', slack, status: 'succeeded' }, { action: 'request' },
  ]);
  expect(messages).toHaveLength(2);
  expect(messages[1]?.text).toContain('Release approved · Delivery failed');
});

it('supports dashboard rejection with an optional reason kept out of the notification', async () => {
  const { api, input, messages, audit } = await fixture(false);
  const res = await api('/releases/requests/' + input.requestId + '/reject', { notes: 'Internal reason', slack });
  expect(res.status).toBe(200);
  expect(await audit()).toMatchObject([{ action: 'reject', slack: null, notes: 'Internal reason' }, { action: 'request' }]);
  expect(messages[1]?.text).toContain('rejected');
  expect(JSON.stringify(messages)).not.toContain('Internal reason');
});
