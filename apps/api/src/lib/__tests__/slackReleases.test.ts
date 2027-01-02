import { describe, expect, it, vi } from 'vitest';
import { validateSlackWebhookUrl } from '../slack.js';
import {
  buildSlackPreview, buildSlackReleasePayload, canApproveInSlack, isSlackResponseUrl,
  releaseReviewUrl, sendSlackEphemeral, sendSlackRelease,
} from '../slackReleases.js';

const webhook = ['https://hooks.slack.com', 'services', 'T123', 'B456', 'dummy'].join('/');
const responseUrl = ['https://hooks.slack.com', 'actions', 'T123', '8877', 'reply'].join('/');
const target = {
  projectId: crypto.randomUUID(), projectName: 'Order form', env: 'prod',
  requestId: crypto.randomUUID(), dashboardUrl: 'https://dashboard.example.org/other?token=hidden#private',
} as const;
const actor = { id: crypto.randomUUID(), name: 'Morgan' };
const row = {
  namespace: 'common', key: 'checkout', locale: 'ko', kind: 'changed',
  before: '주문', after: '주문 확인',
} as const;
const connectionId = crypto.randomUUID();
const example = {
  ...target, connectionId, defaultLocale: 'ko', experimentCount: 1, experimentsChanged: false,
  changes: [row, { ...row, kind: 'removed', before: '', after: null },
    { ...row, kind: 'added', before: null, after: 'Line 1\nLine 2' }],
} as const;
const submission = { ...example, actor, action: 'request' } as const;
const preview = { ...example, linkId: crypto.randomUUID() };

describe('Release notifications', () => {
  it('links all events to the exact request without copying any unrelated dashboard URL state', () => {
    const url = 'https://dashboard.example.org/?project=' + target.projectId + '&env=prod&request=' + target.requestId;
    expect(releaseReviewUrl(target)).toBe(url);
    for (const input of [
      { ...submission, connectionId: null },
      { ...target, action: 'approve', actor, version: 5, delivery: 'succeeded' },
      { ...target, action: 'reject', actor },
    ] as const) {
      const data = { ...input, notes: 'private reason', reviewToken: 'private token' };
      const message = buildSlackReleasePayload(data);
      const publicText = JSON.stringify(message);
      expect(publicText).toContain(url);
      expect(publicText).toContain('Morgan');
      expect(publicText).toContain('Order form');
      expect(publicText).not.toMatch(/action_id|주문|private|hidden|Line 1/);
      expect(message).toMatchObject({ unfurl_links: false, unfurl_media: false });
    }
    expect(releaseReviewUrl({ ...target, dashboardUrl: 'http://other.test' })).toBeUndefined();
    expect(releaseReviewUrl({ ...target, dashboardUrl: 'https://user:secret@other.test' })).toBeUndefined();
    expect(releaseReviewUrl({ ...target, dashboardUrl: 'invalid' })).toBeUndefined();
  });

  it('sends the aggregate impact with a protected rejection and a private review step', () => {
    const message = buildSlackReleasePayload(submission);
    const value = target.requestId + ':' + connectionId;
    expect(message.blocks.at(-1)).toMatchObject({
      type: 'actions',
      elements: [
        { action_id: 'lp_approve', value, text: { text: 'Review in Slack' } },
        { action_id: 'lp_reject', value, confirm: { style: 'danger' } },
        { action_id: 'lp_link', value },
      ],
    });
    expect(JSON.stringify(message)).toContain('1 added · 1 changed · 1 removed');
    expect(JSON.stringify(message)).toContain('Default locale ko · Active A/B tests 1');
    expect(JSON.stringify(message)).not.toMatch(/lp_confirm|주문/);
  });

  it('does not turn an approval into a success notification if delivery failed or is unconfirmed', () => {
    for (const delivery of ['failed', 'pending', 'superseded'] as const) {
      const { text } = buildSlackReleasePayload({ ...target, action: 'approve', version: 4, delivery, actor });
      expect(text).toContain('approved');
      expect(text).toContain('v4');
      expect(text).not.toContain('Published');
    }
  });

  it('avoids leaking email-like names, credentials and Slack markup to the channel', () => {
    for (const value of ['mail@example.com', '<!channel>', 'lp_sess_fake', 'sk_live_fake', 'https://other.test/']) {
      const payload = buildSlackReleasePayload({ ...submission, projectName: value, actor: { ...actor, name: value } });
      expect(JSON.stringify(payload)).not.toContain(value);
      expect(JSON.stringify(payload)).toContain(actor.id.slice(0, 8));
    }
  });

  it('presents the entire private diff and binds the final confirmation to the linked reviewer', () => {
    expect(canApproveInSlack(preview)).toBe(true);
    const message = buildSlackPreview(preview);
    const blocks = JSON.stringify(message.blocks);
    expect(blocks).toContain('주문 확인');
    expect(message.blocks).toContainEqual({
      type: 'section',
      text: { type: 'plain_text', emoji: false, text: 'removed · "ko" · "common" / "checkout"\nBefore  ""\nAfter  (absent)' },
    });
    expect(message.text).not.toContain('주문');
    expect(message.blocks.at(-1)).toMatchObject({
      type: 'actions',
      elements: [{ action_id: 'lp_confirm', confirm: { style: 'primary' },
        value: [target.requestId, connectionId, preview.linkId].join(':') }],
    });
  });

  it('withholds the entire private diff and confirmation on oversize, sensitive or configuration changes', () => {
    for (const input of [
      { ...preview, changes: Array(11).fill(row) },
      { ...preview, changes: [{ ...row, after: 'x'.repeat(2001) }] },
      { ...preview, changes: Array(10).fill({ ...row, after: 'x'.repeat(1550) }) },
      { ...preview, changes: [{ ...row, after: 'sk_live_fake' }] },
      { ...preview, activeDefaultLocale: 'en' },
      { ...preview, experimentsChanged: true },
    ]) {
      expect(canApproveInSlack(input)).toBe(false);
      const message = JSON.stringify(buildSlackPreview(input));
      expect(message).toContain(releaseReviewUrl(input));
      expect(message).not.toMatch(/lp_confirm|sk_live_fake|주문|xxxxxxxx/);
    }
  });
});

describe('Slack outbound requests', () => {
  it('keeps ephemeral responses private and limited to verified action URLs for the expected workspace', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('ok'));
    for (const url of [
      webhook, responseUrl.replace('T123', 'T999'), responseUrl + '?x=abc', responseUrl + '#fragment',
      responseUrl.replace('https:', 'http:'), responseUrl.replace('.com/', '.com:5050/'),
      responseUrl.replace('//hooks', '//account@hooks'), responseUrl + '/path', responseUrl.replace('hooks.', 'other.'),
    ]) {
      expect(isSlackResponseUrl(url, 'T123')).toBe(false);
      expect((await sendSlackEphemeral(url, 'T123', { text: 'link code' }, fetchMock)).sent).toBe(false);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    const unsafe = { text: 'link code', response_type: 'in_channel', replace_original: true, delete_original: true };
    expect((await sendSlackEphemeral(responseUrl, 'T123', unsafe, fetchMock)).sent).toBe(true);
    const body = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string);
    expect(body).toMatchObject({ text: 'link code', response_type: 'ephemeral', replace_original: false });
    expect(body.delete_original).toBeUndefined();
    expect(isSlackResponseUrl(responseUrl.replace('.slack.com', '.slack-gov.com'), 'T123')).toBe(true);
  });

  it('refuses redirects and avoids exposing transport errors or Slack response bodies', async () => {
    const mock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(webhook, { status: 400 }))
      .mockRejectedValueOnce(new Error('failed ' + webhook));
    expect((await sendSlackRelease(null, submission, mock)).sent).toBe(false);
    for (const url of [responseUrl, webhook + '?q', webhook.replace('.com/', '.com:444/'), webhook + '/extra']) {
      expect(validateSlackWebhookUrl(url).valid).toBe(false);
    }
    expect(mock).not.toHaveBeenCalled();
    for (let i = 0; i < 2; i++) {
      const result = await sendSlackRelease(webhook, submission, mock);
      expect(result.sent).toBe(false);
      expect(result.error).not.toContain(webhook);
      expect(mock.mock.calls[i]![1]).toMatchObject({ redirect: 'error', method: 'POST' });
    }
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('aborts slow deliveries without retrying', async () => {
    vi.useFakeTimers();
    try {
      const slow = vi.fn<typeof fetch>((_, init) => new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('timeout')));
      }));
      const result = sendSlackRelease(webhook, submission, slow);
      await vi.advanceTimersByTimeAsync(5_000);
      expect((await result).sent).toBe(false);
      expect(slow).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
