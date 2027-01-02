import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { signUserSession } from '../lib/session.js';
import { app, auditPage, env, migration, objects, pg, put, request, writeObject, type Project } from './releaseFixture.js';

async function actor(name: string) {
  const user = { userId: crypto.randomUUID(), name, email: name + '@example.test' };
  const { token } = await signUserSession(user, env.AUTH_SESSION_SECRET!);
  return { ...user, token, identity: { type: 'user', name, id: user.userId } };
}

// The API reads membership from PostgreSQL on every request. Test real sessions
// in the same org, including changes to roles after a review was opened.
async function team(environment = 'prod') {
  const [owner, admin, editor, viewer] = await Promise.all([
    actor('Owner'), actor('Admin'), actor('Editor'), actor('Viewer'),
  ]);
  const result = await request('/admin/bootstrap', { orgSlug: 'team', projectSlug: 'shop' }, owner.token);
  expect(result.status).toBe(201);
  const { project, keys } = await result.json() as { project: Project; keys: { secretKey: string } };
  for (const member of [admin, editor, viewer]) {
    await pg.query('INSERT INTO org_members(org_id, user_id, email, role) SELECT org_id, $1, $2, $3 FROM projects WHERE id = $4',
      [member.userId, member.email, member.name.toLowerCase(), project.id]);
  }
  const base = '/projects/' + project.id;
  const path = base + '/releases';
  const save = async (value: string) => {
    const res = await request(base + '/strings', { key: 'title', translations: { en: value } }, editor.token, 'PUT');
    expect(res.status).toBe(200);
  };
  const review = async (token = editor.token, name = environment) => {
    const res = await request(path + '/diff?env=' + name, undefined, token);
    expect(res.status).toBe(200);
    return await res.json() as { reviewToken: string; pendingRequest: { id: string; stale: boolean } | null };
  };
  const pending = async () => {
    const res = await request(path + '/requests?env=' + environment, undefined, viewer.token);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.status).toBe(200);
    return (await res.json() as { request: unknown }).request;
  };
  const submit = async (notes = '  Editor note  ') => {
    const { reviewToken } = await review();
    const res = await request(path + '/requests', { env: environment, reviewToken, notes,
      requestedBy: owner.identity, decision: 'approve' }, editor.token);
    expect(res.status).toBe(201);
    const { request: submitted } = await res.json() as { request: { id: string } };
    return { requestId: submitted.id, env: environment, reviewToken };
  };
  await save('First');
  const audit = async () => (await auditPage(project, environment, viewer.token)).events;
  return { project, owner, admin, editor, viewer, secret: keys.secretKey, path, pending, review, submit, save, audit };
}

it.each(['dev', 'staging', 'prod'])('keeps %s offline until a distinct reviewer approves exactly the submitted revision', async name => {
  const { path, submit, pending, audit, review, admin, owner, editor, viewer } = await team(name);
  const reviewer = name === 'prod' ? owner : admin;
  const input = await submit();
  const { requestId } = input;
  const expected = { id: requestId, requestedBy: editor.identity, stale: false, notes: 'Editor note' };
  expect(await pending()).toMatchObject(expected);
  expect(await review(reviewer.token)).toMatchObject({ pendingRequest: expected, reviewToken: input.reviewToken });
  expect(await audit()).toMatchObject([{ action: 'request', actor: editor.identity, requestId, notes: 'Editor note' }]);
  for (const token of [viewer.token, editor.token]) {
    expect((await request(path, input, token)).status).toBe(403);
    expect((await request(path, { env: name, reviewToken: input.reviewToken }, token)).status).toBe(403);
  }
  expect((await request(path, { ...input, notes: 'overridden' }, reviewer.token)).status).toBe(400);
  expect(put).not.toHaveBeenCalled();
  expect((await pg.query('SELECT id FROM releases')).rows).toEqual([]);
  const res = await request(path, input, reviewer.token);
  expect(res.status).toBe(201);
  expect(await res.json()).toMatchObject({ release: { notes: 'Editor note', publishedBy: reviewer.userId } });
  expect(await pending()).toBeNull();
  const events = await audit();
  expect(events).toMatchObject([
    { action: 'publish', requestId, status: 'succeeded', actor: reviewer.identity, notes: 'Editor note', toVersion: 1 },
    { action: 'approve', requestId, actor: reviewer.identity, status: 'succeeded', toVersion: 1 },
    { action: 'request', requestId, actor: editor.identity, notes: 'Editor note', toVersion: null },
  ]);
  expect(new Set(events.map(e => e.id)).size).toBe(3);
  expect(JSON.stringify(events)).not.toContain(input.reviewToken);
  for (const value of objects.values()) {
    expect(value).not.toContain('Editor note');
    expect(value).not.toContain(requestId);
    expect(value).not.toContain(reviewer.userId);
  }
  expect((await request(path, input, reviewer.token)).status).toBe(409);
  expect(await audit()).toEqual(events);
  expect(put.mock.calls.filter(([k]) => k.endsWith('/manifest.json'))).toHaveLength(1);
});

it('blocks direct and machine approvals while pending, including self approval after a role change', async () => {
  const { path, submit, audit, editor, owner, viewer, secret } = await team();
  const input = await submit();
  const { requestId, ...direct } = input;
  const reject = path + '/requests/' + requestId + '/reject';
  for (const token of [viewer.token, owner.token, env.ADMIN_BOOTSTRAP_TOKEN]) {
    expect((await request(path + '/requests', direct, token)).status).toBe(403);
  }
  for (const token of [editor.token, viewer.token, env.ADMIN_BOOTSTRAP_TOKEN]) {
    expect((await request(reject, {}, token)).status).toBe(403);
  }
  for (const token of [owner.token, env.ADMIN_BOOTSTRAP_TOKEN]) {
    const response = await request(path, direct, token);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ details: { code: 'REQUEST_PENDING' } });
  }
  const tasks: Promise<unknown>[] = [];
  for (const [url, data, code] of [
    [path, direct, 409], [path, input, 403], [reject, {}, 403], [path + '/requests', direct, 403],
  ] as const) {
    const response = await app.request('/api/v1' + url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }, env, { waitUntil(task) { tasks.push(task); }, passThroughOnException() {}, props: {} });
    expect(response.status).toBe(code);
  }
  await Promise.all(tasks);
  expect((await request(path + '/requests', direct, editor.token)).status).toBe(409);
  await pg.exec("UPDATE org_members SET role = 'admin' WHERE role = 'editor'");
  expect((await request(path, input, editor.token)).status).toBe(403);
  expect((await request(reject, {}, editor.token)).status).toBe(403);
  expect(await audit()).toHaveLength(1);
  expect(put).not.toHaveBeenCalled();
});

it('scopes rejection to the request, records a reason once and paginates across event types', async () => {
  const { path, submit, review, editor, owner, admin, pending, project } = await team();
  const { reviewToken } = await review();
  const submitPath = path + '/requests';
  for (const query of ['', '?env=wrong', '?env=prod&env=dev']) {
    expect((await request(submitPath + query, undefined, editor.token)).status).toBe(400);
  }
  expect((await request(submitPath, { env: 'prod', reviewToken, notes: 'a'.repeat(501) }, editor.token)).status).toBe(400);
  const first = await submit();
  const reject = submitPath + '/' + first.requestId + '/reject';
  expect((await request(reject, { notes: 123 }, owner.token)).status).toBe(400);
  expect((await request(path, { ...first, requestId: 'invalid' }, owner.token)).status).toBe(400);
  const foreign = await request('/admin/bootstrap', { orgSlug: 'team', projectSlug: 'new-project' }, owner.token);
  expect(foreign.status).toBe(201);
  const other = (await foreign.json() as { project: Project }).project;
  const foreignResponse = await request(reject.replace(project.id, other.id), { notes: 'wrong project' }, owner.token);
  expect([404, 409]).toContain(foreignResponse.status);
  const dev = await review(owner.token, 'dev');
  expect(dev.pendingRequest).toBeNull();
  expect((await request(path, { ...first, env: 'dev', reviewToken: dev.reviewToken }, owner.token)).status).toBe(409);
  expect((await request(reject, { notes: '  Fix terminology  ' }, admin.token)).status).toBe(200);
  expect(await pending()).toBeNull();
  expect((await request(reject, {}, owner.token)).status).toBe(409);
  const second = await submit();
  expect(second.requestId).not.toBe(first.requestId);
  expect((await request(path, first, owner.token)).status).toBe(409);
  expect(put).not.toHaveBeenCalled();
  expect((await request(path, second, owner.token)).status).toBe(201);
  const { events } = await auditPage(project, 'prod');
  expect(events.map(e => e.action)).toEqual(['publish', 'approve', 'request', 'reject', 'request']);
  expect(events[3]).toMatchObject({ actor: admin.identity, notes: 'Fix terminology', requestId: first.requestId });
  for (const [i, event] of events.entries()) {
    const tail = await auditPage(project, 'prod&cursor=' + event.id);
    expect(tail.events).toEqual(events.slice(i + 1));
    expect((await request(path + '/audit?env=dev&cursor=' + event.id)).status).toBe(404);
  }
});

it('requires a replacement after a same-count edit even if a reviewer supplies the latest token', async () => {
  const { path, submit, save, review, owner, editor, audit, pending } = await team();
  const input = await submit();
  await save('Second');
  const latest = await review(owner.token);
  expect(latest.pendingRequest).toMatchObject({ id: input.requestId, stale: true });
  expect(await pending()).toMatchObject({ stale: true });
  for (const body of [input, { ...input, reviewToken: latest.reviewToken }]) {
    const res = await request(path, body, owner.token);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ details: { code: 'REVIEW_REQUIRED' } });
  }
  expect((await request(path + '/requests', input, editor.token)).status).toBe(409);
  const replacement = await submit('New copy');
  expect(await audit()).toMatchObject([
    { action: 'request', requestId: replacement.requestId, notes: 'New copy' },
    { action: 'request', requestId: input.requestId, status: 'superseded' },
  ]);
  expect(put).not.toHaveBeenCalled();
  expect((await request(path, replacement, owner.token)).status).toBe(201);
});

it('invalidates a pending release if a running experiment changes without a translation edit', async () => {
  const { path, owner, submit, pending } = await team();
  await pg.exec(`
    INSERT INTO translations(string_key_id, locale, value) SELECT id, 'ko', '첫째' FROM string_keys;
    INSERT INTO experiments(environment_id, string_key_id, name, status)
    SELECT e.id, k.id, 'Experiment', 'running' FROM environments e
      JOIN string_keys k ON k.project_id = e.project_id WHERE e.name = 'prod';
    INSERT INTO experiment_variants(experiment_id, variant_key, messages)
    SELECT id, v, jsonb_build_object('en', v) FROM experiments CROSS JOIN (VALUES ('A'),('B')) variants(v);
  `);
  const input = await submit();
  await pg.exec(`UPDATE experiment_variants SET messages = '{"en":"Second"}'`);
  expect(await pending()).toMatchObject({ stale: true });
  expect((await request(path, input, owner.token)).status).toBe(409);
  expect(put).not.toHaveBeenCalled();
});

it('applies experiment QA to editor requests and approval, including legacy pending requests', async () => {
  const { path, owner, editor, submit, review, pending, audit } = await team();
  await pg.exec(`
    INSERT INTO translations(string_key_id, locale, value) SELECT id, 'ko', '안녕 {{user.name}}' FROM string_keys;
    UPDATE translations SET value = 'First {{user.name}}' WHERE locale = 'en';
    INSERT INTO experiments(environment_id, string_key_id, name, status)
    SELECT e.id, k.id, 'Experiment', 'running' FROM environments e
      JOIN string_keys k ON k.project_id = e.project_id WHERE e.name = 'prod';
    INSERT INTO experiment_variants(experiment_id, variant_key, messages)
    SELECT id, v, jsonb_build_object('en', v || ' {{user.name}}') FROM experiments
      CROSS JOIN (VALUES ('A'),('B')) variants(v);
  `);
  const approved = await submit();
  await pg.exec(`UPDATE projects SET supported_locales = ARRAY['ko']`);
  expect(await pending()).toMatchObject({ stale: true });
  expect((await request(path, approved, owner.token)).status).toBe(409);
  await pg.exec(`
    UPDATE projects SET supported_locales = ARRAY['ko','en'];
    UPDATE experiment_variants SET messages = '{"en":"Missing"}' WHERE variant_key = 'B';
  `);
  const { reviewToken } = await review();
  const body = { env: 'prod', reviewToken };
  const attempted = await request(path + '/requests', body, editor.token);
  expect(attempted.status).toBe(422);
  expect(await attempted.json()).toMatchObject({ details: { code: 'EXPERIMENT_QA_FAILED', issues: [
    { reason: 'missing_placeholders', variantKey: 'B', locale: 'en', missing: ['{{user.name}}'] },
  ] } });

  // A pending request accepted before experiment validation existed must
  // still pass QA when its matching revision is approved.
  await pg.query('UPDATE release_requests SET review_token = $1', [reviewToken]);
  expect((await request(path, { ...body, requestId: approved.requestId }, owner.token)).status).toBe(422);
  expect(await audit()).toMatchObject([{ action: 'request', status: 'succeeded' }]);
  expect(await pending()).toMatchObject({ id: approved.requestId });
  expect(put).not.toHaveBeenCalled();
});

it.each(['save', 'reject', 'demote', 'approve'])('rechecks a racing %s during bundle upload before consuming approval', async action => {
  const { path, owner, admin, submit, save, audit } = await team('staging');
  const input = await submit();
  const deploy = (token: string) => request(path, input, token);
  put.mockImplementationOnce(async (key, body, options) => {
    if (action === 'save') await save('Changed');
    if (action === 'reject') {
      const res = await request(path + '/requests/' + input.requestId + '/reject', { notes: 'Stop' }, owner.token);
      expect(res.status).toBe(200);
    }
    if (action === 'demote') await pg.exec("UPDATE org_members SET role = 'viewer' WHERE role = 'admin'");
    if (action === 'approve') expect((await deploy(owner.token)).status).toBe(201);
    return writeObject(key, body, options);
  });
  expect([409, 403]).toContain((await deploy(admin.token)).status);
  const winners = action === 'approve' ? 1 : 0;
  const events = await audit();
  expect(events.filter(e => e.action === 'approve')).toHaveLength(winners);
  expect(events.filter(e => e.action === 'publish')).toHaveLength(winners);
  expect((await pg.query('SELECT id FROM releases')).rows).toHaveLength(winners);
  expect(put.mock.calls.filter(([key]) => key.endsWith('/manifest.json'))).toHaveLength(winners);
  if (winners) expect(events[1]).toMatchObject({ actor: owner.identity });
});

it('distinguishes approval from a failed delivery and prevents replay', async () => {
  const { path, owner, submit, audit, pending } = await team();
  const input = await submit();
  put.mockImplementationOnce(writeObject).mockRejectedValueOnce(new Error('bucket unavailable'));
  expect((await request(path, input, owner.token)).status).toBe(503);
  expect(await pending()).toBeNull();
  expect((await request(path, input, owner.token)).status).toBe(409);
  expect(await audit()).toMatchObject([
    { action: 'publish', requestId: input.requestId, status: 'failed' },
    { action: 'approve', requestId: input.requestId, status: 'succeeded' },
    { action: 'request', requestId: input.requestId },
  ]);
  expect((await pg.query('SELECT id FROM environments WHERE active_release_id IS NOT NULL')).rows).toEqual([]);
});

it('applies the additive migration twice without losing pre-approval history', async () => {
  const { path, owner, submit, audit } = await team('dev');
  expect((await request(path, { env: 'dev' }, owner.token)).status).toBe(201);
  const history = await audit();
  const sql = await readFile(new URL('004-release-approvals.sql', migration), 'utf8');
  await pg.exec('BEGIN');
  try {
    // Reproduce the old schema exclusively inside the in-memory PGlite transaction.
    await pg.exec('DROP TABLE release_requests');
    await pg.exec(sql);
    await pg.exec(sql);
    await pg.exec(await readFile(new URL('005-slack-approvals.sql', migration), 'utf8'));
    expect(await audit()).toEqual(history);
    const submitted = await submit();
    await pg.exec(sql);
    expect((await audit())[0]).toMatchObject({ action: 'request', fromVersion: 1, requestId: submitted.requestId });
  } finally {
    await pg.exec('ROLLBACK');
  }
});

it.each(['removed', 'viewer'])('requires a new request after the original editor becomes %s', async role => {
  const { path, owner, editor, submit, pending, audit } = await team();
  const input = await submit();
  await pg.exec(role === 'removed' ? "DELETE FROM org_members WHERE role = 'editor'" :
    "UPDATE org_members SET role = 'viewer' WHERE role = 'editor'");
  expect(await pending()).toMatchObject({ stale: true });
  expect((await request(path, input, owner.token)).status).toBe(409);
  const replacement = await actor('Replacement');
  await pg.query("INSERT INTO org_members(org_id,user_id,email,role) SELECT org_id,$1,$2,'editor' FROM projects",
    [replacement.userId, replacement.email]);
  const res = await request(path + '/requests', { env: input.env, reviewToken: input.reviewToken }, replacement.token);
  expect(res.status).toBe(201);
  expect(await audit()).toMatchObject([
    { action: 'request', actor: replacement.identity },
    { action: 'request', actor: editor.identity, status: 'superseded' },
  ]);
  expect(put).not.toHaveBeenCalled();
});

it('does not reorder live A/B buckets when approving a copy change to a legacy release', async () => {
  const { path, owner, submit, save } = await team('staging');
  await pg.exec(`
    INSERT INTO translations(string_key_id, locale, value) SELECT id, 'ko', '첫째' FROM string_keys;
    INSERT INTO experiments(environment_id, string_key_id, name, status)
    SELECT e.id, k.id, 'Checkout', 'running' FROM environments e
      JOIN string_keys k ON k.project_id = e.project_id WHERE e.name = 'staging';
    INSERT INTO experiment_variants(experiment_id, variant_key, messages)
    SELECT id, v, jsonb_build_object('en', v) FROM experiments CROSS JOIN (VALUES ('control'),('B')) variants(v);
  `);
  const res = await request(path, { env: 'staging' }, owner.token);
  expect(res.status).toBe(201);
  const { manifest } = await res.json() as { manifest: { activeExperiments: { variants: { key: string }[] }[] } };
  const variants = manifest.activeExperiments[0]!.variants;
  if (variants[0]?.key !== 'control') variants.reverse();
  expect(variants.map(v => v.key)).toEqual(['control', 'B']);
  await pg.query('UPDATE releases SET manifest_json = $1', [manifest]);
  const key = [...objects.keys()].find(k => k.endsWith('/manifest.json'))!;
  objects.set(key, JSON.stringify(manifest));
  await save('Copy only');
  const input = await submit();
  const diff = await request(path + '/diff?env=staging', undefined, owner.token);
  expect(await diff.json()).toMatchObject({ experimentsChanged: false, experimentCount: 1 });
  const approved = await request(path, input, owner.token);
  expect(approved.status).toBe(201);
  expect(await approved.json()).toMatchObject({ manifest: { activeExperiments: manifest.activeExperiments } });
});

it('blocks requests that fail variable QA and stops a direct publish racing a new request', async () => {
  const { path, editor, owner, review, submit, audit } = await team('dev');
  await pg.exec("UPDATE string_keys SET placeholders = '[\"{name}\"]'::jsonb");
  const invalid = await request(path + '/requests', { env: 'dev', reviewToken: (await review()).reviewToken }, editor.token);
  expect(invalid.status).toBe(422);
  expect(await audit()).toEqual([]);
  await pg.exec("UPDATE string_keys SET placeholders = '[]'::jsonb");
  put.mockImplementationOnce(async (key, body, options) => {
    await submit();
    return writeObject(key, body, options);
  });
  expect((await request(path, { env: 'dev' }, owner.token)).status).toBe(409);
  expect(await audit()).toMatchObject([{ action: 'request' }]);
  expect(put.mock.calls.filter(([key]) => key.endsWith('/manifest.json'))).toHaveLength(0);
});
