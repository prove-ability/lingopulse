import type { EnvironmentName } from '@lingopulse/core';
import type { ReleaseComparison } from './releaseDiff.js';
import { sendSlackPayload } from './slack.js';

export { isSlackResponseUrl, sendSlackEphemeral } from './slack.js';

interface ReviewTarget {
  projectId: string;
  env: EnvironmentName;
  requestId: string;
  dashboardUrl?: string;
}

interface ReviewContext extends ReviewTarget {
  projectName: string;
}

type Change = ReleaseComparison['changes'][number];
interface ReviewSummary {
  changes: readonly Pick<Change, 'kind'>[];
  defaultLocale: string;
  activeDefaultLocale?: string | null;
  experimentCount: number;
  experimentsChanged: boolean;
}

export type SlackReleaseInput = ReviewContext & {
  actor: { id: string | null; name: string | null };
} & (
  | ({ action: 'request'; connectionId: string | null } & ReviewSummary)
  | { action: 'approve'; version: number; delivery: 'succeeded' | 'failed' | 'superseded' | 'pending' }
  | { action: 'reject' }
);

type PreviewInput = ReviewContext & ReviewSummary & {
  changes: readonly Change[];
  connectionId: string;
  linkId: string;
};

const plain = (text: string) => ({ type: 'plain_text', text, emoji: false });
const section = (text: string) => ({ type: 'section', text: plain(text) });
const credentials = /lp_sess_|(?:sk|pk)_(?:live|dev|stg|cli)_|xox[a-z]-|xapp-|hooks\.slack(?:-gov)?\.com\/(?:actions|services)\/|bearer\s+\S+|PRIVATE KEY-----/i;

// Names and translations may be user-authored. Only the trusted review URL
// goes into a markup block. Channel messages contain no draft text or notes.
function label(value: string | null, fallback: string) {
  if (!value || credentials.test(value) || /[@<>]|:\/\//.test(value)) return fallback;
  const clean = value.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim();
  return Array.from(clean).slice(0, 80).join('') || fallback;
}

export function releaseReviewUrl(input: ReviewTarget): string | undefined {
  if (!input.dashboardUrl) return;
  try {
    const base = new URL(input.dashboardUrl);
    if (base.username || base.password || base.protocol !== 'https:') return;
    const link = new URL('/', base);
    link.search = new URLSearchParams({
      project: input.projectId, env: input.env, request: input.requestId,
    }).toString();
    return link.href;
  } catch {
    return;
  }
}

function reviewBlocks(input: ReviewContext, title: string) {
  const project = label(input.projectName, 'LingoPulse');
  const blocks: Record<string, unknown>[] = [
    { type: 'header', text: plain(title) },
    section(`${project} · ${input.env} · Request #${input.requestId.slice(0, 8)}`),
  ];
  const url = releaseReviewUrl(input);
  if (url) {
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `<${url}|View request in LingoPulse>`, verbatim: true }],
    });
  }
  return blocks;
}

function summary(input: ReviewSummary) {
  const counts = { added: 0, changed: 0, removed: 0 };
  for (const row of input.changes) counts[row.kind]++;
  const old = input.activeDefaultLocale;
  const locale = old && old !== input.defaultLocale ? `${old} → ${input.defaultLocale}` : input.defaultLocale;
  return section(
    `${counts.added} added · ${counts.changed} changed · ${counts.removed} removed\n` +
    `Default locale ${locale} · Active A/B tests ${input.experimentCount}` +
    (input.experimentsChanged ? ' (settings changed)' : '')
  );
}

function button(action_id: string, caption: string, value: string) {
  return { type: 'button', action_id, text: plain(caption), value };
}

function decisionButton(input: ReviewContext, value: string, approve: boolean) {
  const style = approve ? 'primary' : 'danger';
  const action = approve ? 'Approve and publish' : 'Reject request';
  const question = approve
    ? `Publish the reviewed changes to ${input.env} now?`
    : `Reject this ${input.env} release request? To include a reason, reject in the dashboard.`;
  return {
    ...button(approve ? 'lp_confirm' : 'lp_reject', action, value),
    style,
    confirm: {
      title: plain(`Request #${input.requestId.slice(0, 8)}`), text: plain(question),
      confirm: plain(action), deny: plain('Cancel'), style,
    },
  };
}

const deliveryText = {
  succeeded: 'Published', failed: 'Delivery failed',
  superseded: 'Superseded by another release', pending: 'Delivery unconfirmed',
};

export function buildSlackReleasePayload(input: SlackReleaseInput) {
  const title = input.action === 'approve' ? `Release approved · ${deliveryText[input.delivery]} · v${input.version}`
    : input.action === 'reject' ? 'Release request rejected' : 'Release approval requested';
  const blocks = reviewBlocks(input, title);
  const id = input.actor.id;
  const suffix = id && /^[\da-f]{8}-/i.test(id) ? ' #' + id.slice(0, 8) : '';
  const actor = label(input.actor.name, 'LingoPulse member');
  const role = input.action === 'request' ? 'Requested' : input.action === 'approve' ? 'Approved' : 'Rejected';
  blocks.push(section(`${role} by ${actor}${suffix}`));
  if (input.action === 'request') {
    blocks.push(summary(input));
    if (input.connectionId) {
      const value = `${input.requestId}:${input.connectionId}`;
      blocks.push({
        type: 'actions',
        elements: [
          button('lp_approve', 'Review in Slack', value),
          decisionButton(input, value, false),
          button('lp_link', 'Connect account', value),
        ],
      });
    }
  }
  return {
    text: `LingoPulse · ${input.env} · ${title} · #${input.requestId.slice(0, 8)}`,
    blocks, unfurl_links: false, unfurl_media: false,
  };
}

export function sendSlackRelease(
  webhookUrl: string | null | undefined, input: SlackReleaseInput, fetchImpl?: typeof fetch
) {
  return sendSlackPayload(webhookUrl, buildSlackReleasePayload(input), fetchImpl);
}

// JSON quoting distinguishes an empty string from a deletion and prevents a
// newline in a translation from looking like a separate change or field.
function changeText(change: Change) {
  const quote = (s: string | null) => s === null ? '(absent)' : JSON.stringify(s)
    .replace(/[\p{Cf}\u2028\u2029]/gu, char =>
      char.split('').map(unit => '\\u' + unit.charCodeAt(0).toString(16).padStart(4, '0')).join(''));
  return `${change.kind} · ${quote(change.locale)} · ${quote(change.namespace)} / ${quote(change.key)}\n` +
    `Before  ${quote(change.before)}\nAfter  ${quote(change.after)}`;
}

// Enforce the same limits on confirmation. Never approve a partial diff.
export function canApproveInSlack(input: {
  changes: readonly Change[];
  experimentsChanged: boolean;
  defaultLocale?: string;
  activeDefaultLocale?: string | null;
}) {
  if (input.experimentsChanged || input.changes.length > 10 ||
      (input.activeDefaultLocale && input.activeDefaultLocale !== input.defaultLocale)) return false;
  let total = 0;
  for (const change of input.changes) {
    const line = changeText(change);
    total += line.length;
    if (line.length > 2_000 || total > 15_000 || credentials.test(line)) return false;
  }
  return true;
}

// Send only to the ephemeral response URL of the authenticated reviewer.
export function buildSlackPreview(input: PreviewInput) {
  const blocks = reviewBlocks(input, 'Review release request');
  blocks.push(summary(input));
  if (canApproveInSlack(input)) {
    for (const change of input.changes) blocks.push(section(changeText(change)));
    const value = `${input.requestId}:${input.connectionId}:${input.linkId}`;
    blocks.push({ type: 'actions', elements: [decisionButton(input, value, true)] });
  } else {
    blocks.push(section('Open the dashboard to review and approve this request in full.'));
  }
  return { text: `LingoPulse · Review ${input.env} request #${input.requestId.slice(0, 8)}`, blocks };
}
