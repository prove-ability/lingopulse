import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CopyProvider } from '@lingopulse/react';
import { LingoPulseApiClient, type PendingRequest, type ReleaseEvent } from '../../lib/api.js';
import { APP_COPY } from '../../lib/dashboardMessages.js';
import { parseReleaseLink, releaseSearch } from '../../lib/releaseLink.js';
import { LinkedRelease } from '../LinkedRelease.js';
import { ReleaseAccessNotice } from '../ReleaseAccessNotice.js';
import { SlackControls } from '../SlackApprovals.js';
import { AuditEvents } from '../ReleaseAudit.js';

const link = {
  project: '11111111-2222-4333-8444-555555555555', env: 'prod',
  request: 'aaaa1111-2222-4333-8444-555555555555',
} as const;
const query = releaseSearch(link);
const event: ReleaseEvent = {
  id: 'event', action: 'approve', requestId: link.request, fromVersion: null,
  toVersion: 1, notes: null, status: 'succeeded', createdAt: '2027-01-01T10:00:00Z',
  actor: { id: 'member', type: 'user', name: 'Reviewer' },
  slack: { teamId: 'T123', userId: 'U456' },
};
const status = { available: true, enabled: true, teamId: 'T123', appId: 'A123', slackUserId: null };
const baseUrl = 'https://api.example.com';
const interactionUrl = baseUrl + '/api/v1/slack/interactions';

function render(children: ReactNode, locale = 'en') {
  return renderToStaticMarkup(
    <CopyProvider project="test" publishableKey="pk_test" locale={locale} defaultLocale="en"
      fallback={APP_COPY} namespaces={['landing', 'dashboard']} seenSampleRate={0}>
      {children}
    </CopyProvider>
  );
}

describe('Release links', () => {
  it('retains only a validated target during a sign-in redirect', () => {
    expect(parseReleaseLink('?env=prod')).toBeNull();
    const result = parseReleaseLink(query + '&token=secret&action=approve&returnTo=https://example.com');
    expect(result).toEqual(link);
    expect(result && result !== 'invalid' && releaseSearch(result)).toBe(query);
  });
  it.each([
    '?request=', query + '&env=staging', query + '&request=' + link.request,
    query.replace(link.project, '../outside'), query.replace('prod', 'other'), query.replace(link.request, 'bad'),
  ])('rejects ambiguous or invalid targets %s', search => {
    expect(parseReleaseLink(search)).toBe('invalid');
  });

  it.each([
    ['en', 'Invalid release link', 'project owner', 'switch accounts'],
    ['ko', '배포 링크가 올바르지 않습니다', '소유자', '다른 계정으로 로그인'],
    ['zh-Hans', '发布链接无效', '项目所有者', '切换账号'],
    ['zh-Hant', '發布連結無效', '專案擁有者', '切換帳戶'],
  ])('distinguishes malformed links from a missing membership in %s', (locale, invalidTitle, owner, switchLabel) => {
    const props = { email: 'member@example.test', busy: false, onExit: vi.fn(), onSwitchAccount: vi.fn() };
    const invalid = render(<ReleaseAccessNotice invalid {...props} />, locale);
    expect(invalid).toContain(invalidTitle);
    expect(invalid).not.toContain(props.email);
    expect(invalid).not.toContain('linked-release-switch-account');
    const denied = render(<ReleaseAccessNotice invalid={false} {...props} />, locale);
    expect(denied).not.toContain(invalidTitle);
    for (const text of [props.email, 'Slack', 'LingoPulse', owner, switchLabel, 'id="linked-release-switch-account"']) {
      expect(denied).toContain(text);
    }
    for (const html of [invalid, denied]) {
      expect(html).toContain('role="alert"');
      expect(html).toContain('id="linked-release-exit"');
      expect(html).not.toMatch(/review-request|release-audit|bootstrap-project-name|<dialog|linked\./);
    }
  });

  const pending: PendingRequest = {
    id: link.request, notes: 'Target memo', stale: false, createdAt: event.createdAt,
    requestedBy: { type: 'user', id: 'editor', name: 'Requester' },
  };
  function page(request: PendingRequest | null, canDecide = true) {
    const client = new LingoPulseApiClient({ token: 'test' });
    return render(
      <LinkedRelease link={link} email="me@example.test" client={client} project={{ id: link.project, orgId: 'org', name: 'Project',
        slug: 'project', defaultLocale: 'en', supportedLocales: ['en'], createdAt: '' }}
        revision={1} activeVersion={1} canDecide={canDecide} busy={false} pending={request} banner={null}
        onRefresh={vi.fn()} onExit={vi.fn()} onLogout={vi.fn()} onConfirm={vi.fn()} />
    );
  }
  it('opens a matched request for a reviewer and shows a read-only view for other users', () => {
    const review = page(pending);
    expect(review).toContain('id="approval-review"');
    expect(review.split('<dialog')[1]).toContain('me@example.test');
    const html = page(pending, false);
    expect(html).toContain('id="linked-release-logout"');
    expect(html).toContain('me@example.test');
    expect(html).toContain('Target memo');
    expect(html).toContain('id="release-audit"');
    expect(html).not.toContain('id="review-request"');
    expect(html).not.toContain('<dialog');
  });
  it('never presents a newer request or its controls when the linked one is closed', () => {
    for (const request of [null, { ...pending, id: 'replacement', notes: 'Other memo' }]) {
      const html = page(request);
      expect(html).toContain('id="release-audit"');
      expect(html).toContain('id="linked-release-exit"');
      expect(html).not.toContain('Other memo');
      expect(html).not.toContain('id="review-request"');
      expect(html).not.toContain('<dialog');
    }
  });
});

describe('Slack approval controls and audit', () => {
  it.each([
    ['en', 'Via Slack'], ['ko', 'Slack에서 처리'], ['zh-Hans', '通过 Slack 操作'], ['zh-Hant', '透過 Slack 操作'],
  ])('renders labeled, private controls and actor attribution in %s', (locale, via) => {
    const html = render(<>
      <SlackControls role="owner" status={status} disabled={false} interactionUrl={interactionUrl} onChange={vi.fn()} />
      <AuditEvents events={[event]} />
    </>, locale);
    expect(html).toContain('id="toggle-slack-approvals"');
    expect(html).toContain('for="slack-link-code"');
    expect(html).toContain('type="password"');
    expect(html).toContain(interactionUrl);
    expect(html).toContain('A123');
    expect(html).toContain(via);
    expect(html).toContain('Reviewer');
    expect(html).toContain('T123 / U456');
    expect(html).toContain(event.createdAt);
    expect(html).not.toContain('slack.help');
  });
  it('restricts opt-in to owners and shows account actions only when applicable', () => {
    const props = { disabled: false, interactionUrl, onChange: vi.fn() };
    const admin = render(<SlackControls {...props} role="admin" status={{ ...status, slackUserId: 'U456' }} />);
    expect(admin).not.toContain('id="toggle-slack-approvals"');
    expect(admin).toContain('id="unlink-slack-account"');
    expect(admin).not.toContain('id="slack-link-code"');
    for (const available of [true, false]) {
      const html = render(<SlackControls {...props} role="owner" status={{ ...status, enabled: false, available }} />);
      expect(html.includes('id="toggle-slack-approvals"')).toBe(available);
      expect(html).not.toContain('id="slack-link-code"');
    }
    expect(render(<AuditEvents events={[{ ...event, slack: null }]} />)).not.toContain('data-slack-user');
  });

  it('sends private codes in the link body and never the URL', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({ ok: true, ...status }));
    const client = new LingoPulseApiClient({ baseUrl, token: 'test', fetchImpl });
    const code = 'a'.repeat(32);
    await client.slackApprovals('p/q');
    await client.slackApprovals('p/q', { enabled: true });
    await client.slackApprovals('p/q', { code });
    await client.slackApprovals('p/q', { unlink: true });
    const path = baseUrl + '/api/v1/projects/p%2Fq/slack/approvals';
    expect(client.slackInteractionUrl).toBe(interactionUrl);
    expect(fetchImpl.mock.calls.map(([url, opts]) => [url, opts?.method, opts?.body])).toEqual([
      [path, 'GET', undefined], [path, 'PUT', '{"enabled":true}'],
      [path + '/link', 'POST', JSON.stringify({ code })], [path + '/link', 'DELETE', '{}'],
    ]);
  });

  it('requires scoped events and rejects malformed or non-decision provenance', async () => {
    const page = { ok: true, env: link.env, requestId: link.request, events: [event], nextCursor: null };
    const fetchImpl = vi.fn<typeof fetch>();
    const client = new LingoPulseApiClient({ baseUrl, token: 'test', fetchImpl });
    const load = () => client.getReleaseAudit(link.project, link.env, undefined, link.request);
    fetchImpl.mockResolvedValueOnce(Response.json(page));
    await expect(load()).resolves.toEqual(page);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      baseUrl + '/api/v1/projects/' + link.project + '/releases/audit?env=prod&requestId=' + link.request
    );
    for (const invalid of [
      { ...page, requestId: 'other' }, { ...page, events: [{ ...event, requestId: 'other' }] },
      { ...page, events: [{ ...event, action: 'request', toVersion: null }] },
      { ...page, events: [{ ...event, slack: { teamId: 'T123', userId: 'bad' } }] },
    ]) {
      fetchImpl.mockResolvedValueOnce(Response.json(invalid));
      await expect(load()).rejects.toThrow('Invalid release audit page');
    }
  });
});
