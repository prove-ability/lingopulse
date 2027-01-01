/**
 * SSRF-safe Slack Incoming Webhook notification helper for Cloudflare Workers.
 *
 * Security:
 * - Strictly restricts target hosts to official Slack webhook origins
 *   (`https://hooks.slack.com/services/...` and `https://hooks.slack-gov.com/services/...`)
 *   so an attacker cannot pivot the API Worker into internal/metadata endpoints.
 * - All outbound calls are wrapped safely and intended to run via `c.executionCtx.waitUntil`
 *   so Slack downtime never slows down or breaks customer OTA releases or telemetry.
 */

const ALLOWED_SLACK_HOSTS = new Set(['hooks.slack.com', 'hooks.slack-gov.com']);

export interface SlackWebhookValidationResult {
  valid: boolean;
  normalized?: string;
  error?: string;
}

export function validateSlackWebhookUrl(raw: string): SlackWebhookValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: 'Slack 웹훅 URL을 입력해 주세요.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: '올바른 URL 형식이 아닙니다.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Slack 웹훅은 HTTPS URL만 허용됩니다.' };
  }

  if (!ALLOWED_SLACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return {
      valid: false,
      error:
        '보안상 공식 Slack Incoming Webhook URL(https://hooks.slack.com/services/...)만 등록할 수 있습니다.',
    };
  }

  if (!parsed.pathname.startsWith('/services/') || parsed.pathname.split('/').filter(Boolean).length < 4) {
    return {
      valid: false,
      error: '올바른 Slack Incoming Webhook 경로(/services/T.../B.../...)가 아닙니다.',
    };
  }

  return { valid: true, normalized: parsed.toString() };
}

/**
 * Masks the secret trailing segment of a Slack webhook URL before returning it to the UI.
 * Example: `https://hooks.slack.com/services/T000/B000/abcd...xyz` -> `https://hooks.slack.com/services/T000/B000/••••••••`
 */
export function maskSlackWebhookUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length >= 4) {
      return `${parsed.origin}/${parts[0]}/${parts[1]}/${parts[2]}/••••••••`;
    }
    return `${parsed.origin}/services/••••••••`;
  } catch {
    return 'configured';
  }
}

export interface SlackMessageInput {
  title: string;
  body: string;
  plainBody?: boolean;
  fields?: Array<{ label: string; value: string }>;
  dashboardUrl?: string;
}

export function buildSlackPayload(input: SlackMessageInput): Record<string, unknown> {
  const blocks: Array<Record<string, unknown>> = [
    {
      type: 'header',
      text: {
        type: 'plain_text',
        text: input.title.slice(0, 140),
        emoji: true,
      },
    },
    {
      type: 'section',
      text: {
        type: input.plainBody ? 'plain_text' : 'mrkdwn',
        text: input.body,
      },
    },
  ];

  if (input.fields && input.fields.length > 0) {
    blocks.push({
      type: 'section',
      fields: input.fields.slice(0, 10).map((f) => ({
        type: 'mrkdwn',
        text: `*${f.label}*\n${f.value}`,
      })),
    });
  }

  if (input.dashboardUrl) {
    blocks.push({
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `<${input.dashboardUrl}|LingoPulse 대시보드 열기 ↗>`,
        },
      ],
    });
  }

  return {
    text: input.plainBody ? input.title : `${input.title} — ${input.body}`,
    blocks,
  };
}

export async function sendSlackNotification(
  webhookUrl: string | null | undefined,
  input: SlackMessageInput,
  fetchImpl: typeof fetch = (u, init) => globalThis.fetch(u, init)
): Promise<{ sent: boolean; status?: number; error?: string }> {
  if (!webhookUrl) return { sent: false };

  const validation = validateSlackWebhookUrl(webhookUrl);
  if (!validation.valid || !validation.normalized) {
    return { sent: false, error: validation.error };
  }

  try {
    const res = await fetchImpl(validation.normalized, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(buildSlackPayload(input)),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        sent: false,
        status: res.status,
        error: errText || `Slack returned HTTP ${res.status}`,
      };
    }
    return { sent: true, status: res.status };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : 'Slack request failed',
    };
  }
}
