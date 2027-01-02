import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CopyProvider } from '@lingopulse/react';
import type { PendingRequest, ReleaseEvent, ReleaseReview } from '../../lib/api.js';
import { APP_COPY } from '../../lib/dashboardMessages.js';
import { checkReview, PublishSummary } from '../PublishReviewDialog.js';
import { RequestInfo, releaseAccess } from '../ReleaseApproval.js';
import { AuditEvents } from '../ReleaseAudit.js';
import { ReleaseNote } from '../ReleaseNote.js';

const request: PendingRequest = {
  id: 'abcd6789-original', stale: false, createdAt: '2027-01-01T14:05:15Z',
  requestedBy: { type: 'user', id: 'editor-a', name: 'Lee <img>' }, notes: 'Check <b>CTA</b>',
};
const diff: ReleaseReview = {
  env: 'staging', activeVersion: 1, changes: [], pendingRequest: request, reviewToken: 'e'.repeat(64),
  defaultLocale: 'en', activeDefaultLocale: 'ko', experimentCount: 3, experimentsChanged: true,
};

describe('release controls', () => {
  it.each(['owner', 'admin'] as const)('only lets %s decide for a different member', role => {
    expect(releaseAccess(role, 'm', request)).toEqual({ canManage: true, direct: false, request: false, decide: true });
    expect(releaseAccess(role, 'editor-a', request).decide).toBe(false);
    expect(releaseAccess(role, 'm', null).direct).toBe(true);
    expect(releaseAccess(role, 'm', undefined).direct).toBe(false);
    expect(releaseAccess(role, 'm', { ...request, stale: true }).direct).toBe(false);
  });

  it('lets an editor submit a first or replacement request without exposing publishing', () => {
    expect(releaseAccess('editor', 'e', null)).toEqual({ canManage: false, direct: false, request: true, decide: false });
    expect(releaseAccess('editor', 'e', request).request).toBe(false);
    expect(releaseAccess('editor', 'e', { ...request, stale: true }).request).toBe(true);
    expect(releaseAccess('editor', 'e', undefined).request).toBe(false);
  });

  it('keeps unknown members and viewers read-only and tokens out of the decision flow', () => {
    for (const role of [undefined, 'viewer'] as const) {
      for (const state of [null, request, undefined]) {
        expect(Object.values(releaseAccess(role, 'm', state))).not.toContain(true);
      }
    }
    expect(releaseAccess('token', undefined, null).direct).toBe(true);
    expect(releaseAccess('token', undefined, request)).toMatchObject({ direct: false, request: false, decide: false });
  });

  it('blocks a new request, missing request or changed requester even with the same revision', () => {
    for (const pendingRequest of [null, { ...request, id: 'new' },
      { ...request, requestedBy: { ...request.requestedBy, id: 'another' } }]) {
      expect(checkReview('approval', request, { ...diff, pendingRequest }, 1, diff.reviewToken, true)).toBe('changed');
    }
    expect(checkReview('request', null, diff, 1, undefined, false)).toBe('changed');
    expect(checkReview('prod', null, { ...diff, env: 'prod' }, 1, undefined, false)).toBe('changed');
    expect(checkReview('request', request, diff, 1, undefined, false)).toBe('changed');
  });

  it('requires deliberate reload after changes and preserves the stale flag for rejection', () => {
    expect(checkReview('approval', request, diff, 1, 'different', false)).toBe('stale');
    expect(checkReview('approval', request, diff, 2, undefined, false)).toBe('stale');
    expect(checkReview('approval', request, diff, 1, 'different', true)).toEqual(diff);
    const stale = { ...request, stale: true };
    const latest = { ...diff, pendingRequest: stale };
    // A reverted configuration can make the request fresh again. Refresh the
    // workspace rather than showing a button blocked by its cached stale flag.
    expect(checkReview('approval', stale, diff, 1, diff.reviewToken, false)).toBe('changed');
    expect(checkReview('approval', request, latest, 1, diff.reviewToken, false)).toEqual(latest);
    expect(checkReview('request', stale, latest, 1, diff.reviewToken, false)).toEqual(latest);
  });
});

describe('release approval display', () => {
  it('shows all proposed locales and both variants in the reviewed revision', () => {
    const review = { ...diff, experimentCount: 1, experiments: [{
      id: 'exp', namespace: 'shop', stringKey: 'cta', trafficPercent: 60,
      variants: [
        { key: 'control', weight: 50, messages: { en: 'Shop <img>', ar: 'تسوق' } },
        { key: 'treatment', weight: 50, messages: { en: 'Buy {name}', ar: 'اشتر' } },
      ],
    }] };
    const html = renderToStaticMarkup(
      <CopyProvider project="test" publishableKey="pk_test" locale="en" defaultLocale="en"
        fallback={APP_COPY} namespaces={['dashboard']} seenSampleRate={0}>
        <PublishSummary review={review} expanded />
      </CopyProvider>
    );
    for (const label of ['id="release-experiments"', 'shop:cta', '60%', 'control', 'treatment',
      'Shop &lt;img&gt;', 'Buy {name}', 'lang="ar" dir="rtl"', 'تسوق', 'اشتر']) expect(html).toContain(label);
    expect(html).not.toContain(diff.reviewToken);
  });

  it.each([
    ['en', 'Awaiting approval', 'Release requested', 'Approved', 'Rejected', 'Reason for rejection'],
    ['ko', '승인 대기', '배포 요청', '승인', '반려', '반려 사유'],
    ['zh-Hans', '等待审批', '申请发布', '已批准', '已驳回', '驳回原因'],
    ['zh-Hant', '等待核准', '申請發布', '已核准', '已退回', '退回原因'],
  ])('links the decision and execution, escapes notes, and labels fields in %s', (locale, ...labels) => {
    const event: ReleaseEvent = {
      id: 'event', requestId: request.id, action: 'request', fromVersion: 1, toVersion: null, status: 'succeeded',
      createdAt: request.createdAt, actor: request.requestedBy, notes: request.notes,
    };
    const html = renderToStaticMarkup(
      <CopyProvider project="test" publishableKey="pk_test" locale={locale} defaultLocale="en"
        fallback={APP_COPY} namespaces={['dashboard']} seenSampleRate={0}>
        <RequestInfo request={request} env="staging" />
        <PublishSummary review={diff} expanded />
        <ReleaseNote id="reject-notes" value="Try again" onChange={() => {}} disabled={false} />
        <ReleaseNote id="request-notes" value="" onChange={() => {}} disabled={false} />
        <AuditEvents events={[
          { ...event, id: 'pub', action: 'publish', toVersion: 2, status: 'failed' },
          { ...event, id: 'yes', action: 'approve', toVersion: 2 },
          event,
          { ...event, id: 'no', action: 'reject', requestId: 'other-request' },
        ]} />
      </CopyProvider>
    );
    for (const label of labels) expect(html).toContain(label);
    expect(html.match(/data-request-id="abcd6789-original"/g)).toHaveLength(3);
    expect(html).toContain('v1 → v2');
    expect(html).not.toContain('vnull');
    expect(html).toContain('Check &lt;b&gt;CTA&lt;/b&gt;');
    expect(html).toContain('Lee &lt;img&gt;');
    expect(html).toContain('for="reject-notes"');
    expect(html).toContain('aria-describedby="request-notes-hint"');
    expect(html).not.toMatch(/id="reject-notes-hint"[^>]*>[^<]*Slack/);
    expect(html).toContain('A/B');
    expect(html).toContain('staging');
    expect(html).not.toContain('prod.');
    expect(html).not.toContain(diff.reviewToken);
  });
});
