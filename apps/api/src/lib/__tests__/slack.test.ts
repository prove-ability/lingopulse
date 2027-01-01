import { describe, expect, it, vi } from 'vitest';
import {
  buildSlackPayload,
  maskSlackWebhookUrl,
  sendSlackNotification,
  validateSlackWebhookUrl,
} from '../slack.js';

const FAKE_SLACK_URL = ['https://hooks.slack.com', 'services', 'T_TEST', 'B_TEST', 'dummy-token'].join('/');

describe('Slack webhook SSRF guard & notifier', () => {
  it('accepts official Slack Incoming Webhook URLs and rejects SSRF targets', () => {
    const valid = validateSlackWebhookUrl(FAKE_SLACK_URL);
    expect(valid.valid).toBe(true);

    // Block internal IPs, localhost, HTTP, arbitrary domains, and malformed paths
    expect(validateSlackWebhookUrl('http://hooks.slack.com/services/T1/B1/X1').valid).toBe(false);
    expect(validateSlackWebhookUrl('https://169.254.169.254/latest/meta-data/').valid).toBe(false);
    expect(validateSlackWebhookUrl('https://127.0.0.1:8787/health').valid).toBe(false);
    expect(validateSlackWebhookUrl('https://evil.com/services/T1/B1/X1').valid).toBe(false);
    expect(validateSlackWebhookUrl('https://hooks.slack.com/other').valid).toBe(false);
  });

  it('masks trailing secret token segment before exposing to dashboard UI', () => {
    expect(
      maskSlackWebhookUrl('https://hooks.slack.com/services/T123/B456/secretTokenHere')
    ).toBe('https://hooks.slack.com/services/T123/B456/••••••••');
    expect(maskSlackWebhookUrl(null)).toBeNull();
  });

  it('keeps release notes out of notification markup and the Slack fallback', () => {
    const note = '<!channel> <@user>';
    const payload = buildSlackPayload({ title: 'Release', body: note, plainBody: true });
    expect(payload.text).toBe('Release');
    expect(payload.blocks).toContainEqual({ type: 'section', text: { type: 'plain_text', text: note } });
  });

  it('builds Block Kit payload and sends POST via fetchImpl', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('ok', { status: 200 }));
    const payload = buildSlackPayload({
      title: '🚀 배포 완료',
      body: 'prod v3 배포됨',
      fields: [{ label: 'Project', value: 'my-saas' }],
      dashboardUrl: 'https://lingopulse.proveailab.dev',
    });
    expect(Array.isArray(payload.blocks)).toBe(true);

    const res = await sendSlackNotification(
      FAKE_SLACK_URL,
      { title: 'Test', body: 'Hello Slack' },
      fetchMock
    );
    expect(res.sent).toBe(true);
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
