import type { EnvironmentName } from '@lingopulse/core';
import type { OrgMemberRecord, PendingRequest } from '../lib/api';
import { useDashboardCopy } from '../lib/dashboardMessages';
import { Actor } from './ReleaseAudit';
import { Badge } from './ui';

// An unresolved membership must never expose direct publish or review controls.
// Token sessions retain direct publishing but cannot make a decision for a user.
export function releaseAccess(
  role: OrgMemberRecord['role'] | 'token' | undefined,
  userId: string | undefined,
  pending: PendingRequest | null | undefined,
) {
  const reviewer = role === 'admin' || role === 'owner';
  const canManage = reviewer || role === 'token';
  return {
    canManage,
    direct: canManage && pending === null,
    request: role === 'editor' && (pending === null || !!pending?.stale),
    decide: reviewer && !!userId && !!pending && userId !== pending.requestedBy.id,
  };
}

export function RequestInfo({ request, env }: { request: PendingRequest; env: EnvironmentName }) {
  const { t, locale } = useDashboardCopy();
  return (
    <div className="min-w-0 space-y-2 rounded-xl border border-line bg-subtle px-4 py-3 text-sm [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="warning">{t(request.stale ? 'approval.outdated' : 'approval.pending')}</Badge>
        <strong>{env} · {t('approval.id', { id: request.id.slice(0, 8) })}</strong>
        <time className="text-xs text-ink-muted sm:ml-auto" dateTime={request.createdAt}>
          {new Date(request.createdAt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}
        </time>
      </div>
      <div className="flex flex-wrap items-baseline gap-1.5 text-xs">
        <span className="text-ink-muted">{t('approval.by')}</span><Actor actor={request.requestedBy} />
      </div>
      {request.notes && <p data-notes="" dir="auto" className="whitespace-pre-wrap">{request.notes}</p>}
      <p className="text-xs leading-relaxed text-ink-muted">{t(request.stale ? 'approval.stale' : 'approval.waiting')}</p>
    </div>
  );
}
