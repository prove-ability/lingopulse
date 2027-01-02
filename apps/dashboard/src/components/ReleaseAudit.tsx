import { useEffect, useState } from 'react';
import type { EnvironmentName } from '@lingopulse/core';
import type { DeliveryStatus, LingoPulseApiClient, ReleaseActor, ReleaseEvent } from '../lib/api';
import { useDashboardCopy } from '../lib/dashboardMessages';
import { Badge, Button, Card } from './ui';

export function Actor({ actor }: { actor?: ReleaseActor | null }) {
  const { t } = useDashboardCopy();
  if (!actor) return <span className="text-ink-muted">{t('audit.unknown')}</span>;
  const label = actor.type === 'user' ? actor.name || t('audit.user')
    : t(actor.type === 'secret' ? 'audit.secret' : 'audit.admin');
  return (
    <span data-actor="" className="min-w-0 font-medium [overflow-wrap:anywhere]">
      <bdi>{label}</bdi>
      {actor.id && <code className="ml-1.5 text-xs text-ink-muted" dir="ltr">#{actor.id.slice(0, 8)}</code>}
    </span>
  );
}

const tone = { pending: 'warning', failed: 'danger', succeeded: 'success', superseded: 'neutral' } as const;
export function DeliveryBadge({ status }: { status: DeliveryStatus }) {
  const { t } = useDashboardCopy();
  return <Badge tone={tone[status]}>{t(`audit.${status}`)}</Badge>;
}

const actionIcon = { publish: '↑', rollback: '↶', request: '→', approve: '✓', reject: '×' };

export function AuditEvents({ events }: { events: ReleaseEvent[] }) {
  const { t, locale } = useDashboardCopy();
  const formatter = new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    second: '2-digit', timeZoneName: 'short',
  });
  return (
    <ol className="divide-y divide-line">
      {events.map(event => (
        <li key={event.id} data-event={event.action} data-status={event.status} data-request-id={event.requestId}
          className="flex min-w-0 items-start gap-3 py-4 text-sm last:pb-0">
          <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-lg text-lg ${
            event.action === 'reject' || event.action === 'rollback' ? 'bg-amber-500/10 text-warning' : 'bg-brand-soft text-brand'
          }`}>{actionIcon[event.action]}</span>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="font-semibold">{t(`audit.${event.action}`)}</span>
              {event.toVersion !== null ? (
                <span className="font-mono text-xs font-semibold" dir="ltr">
                  {event.fromVersion !== null && 'v' + event.fromVersion + ' → '}v{event.toVersion}
                </span>
              ) : event.fromVersion !== null && (
                <span className="text-xs text-ink-muted">{t('approval.base', { version: event.fromVersion })}</span>
              )}
              {event.requestId && (
                <Badge>{t('approval.id', { id: event.requestId.slice(0, 8) })}</Badge>
              )}
              {(event.action === 'publish' || event.action === 'rollback' || event.status === 'superseded') &&
                <DeliveryBadge status={event.status} />}
              <time className="text-xs text-ink-muted sm:ml-auto" dateTime={event.createdAt}>
                {formatter.format(new Date(event.createdAt))}
              </time>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Actor actor={event.actor} />
              {event.slack && (
                <span data-slack-user={event.slack.userId} className="text-ink-muted [overflow-wrap:anywhere]">
                  {t('slack.via')} · <bdi dir="ltr">{event.slack.teamId} / {event.slack.userId}</bdi>
                </span>
              )}
            </div>
            {event.notes && (
              <p data-notes="" dir="auto" className="whitespace-pre-wrap [overflow-wrap:anywhere]">{event.notes}</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

interface Props {
  client: Pick<LingoPulseApiClient, 'getReleaseAudit'>;
  projectId: string;
  env: EnvironmentName;
  requestId?: string;
}

// Remounted per project, environment and workspace refresh. A failed request
// leaves existing events visible and retries only the requested page.
export function ReleaseAudit({ client, projectId, env, requestId }: Props) {
  const { t } = useDashboardCopy();
  const [events, setEvents] = useState<ReleaseEvent[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [request, setRequest] = useState<{ cursor?: string }>({});
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  useEffect(() => {
    let cancelled = false;
    void client.getReleaseAudit(projectId, env, request.cursor, requestId).then(page => {
      if (cancelled) return;
      setEvents(current => request.cursor ? [...current, ...page.events] : page.events);
      setNext(page.nextCursor);
      setStatus('ready');
    }, () => {
      if (!cancelled) setStatus('failed');
    });
    return () => { cancelled = true; };
  }, [client, projectId, env, request, requestId]);

  function load(cursor?: string) {
    setStatus('loading');
    setRequest({ cursor });
  }

  return (
    <Card id="release-audit" aria-labelledby="audit-title" className="min-w-0 scroll-mt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="audit-title" className="text-base font-semibold tracking-tight">{t('audit.title')}</h2>
        <Badge tone="brand">{env}</Badge>
      </div>
      <p className="mt-1 text-xs text-ink-muted">{requestId ? t('linked.scope') : t('audit.scope')}</p>
      {events.length > 0 && <AuditEvents events={events} />}
      {status === 'loading' && <p role="status" className="mt-4 text-sm text-ink-muted">{t('audit.loading')}</p>}
      {status === 'failed' && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-danger">{t('audit.error')}</p>
          <Button id="audit-retry" size="sm" variant="secondary" onClick={() => load(request.cursor)}>
            {t('audit.retry')}
          </Button>
        </div>
      )}
      {status === 'ready' && !events.length && <p role="status" className="mt-4 text-sm text-ink-muted">{requestId ? t('linked.missing') : t('audit.empty')}</p>}
      {status === 'ready' && next && (
        <Button id="audit-more" variant="secondary" size="sm" className="mt-4" onClick={() => load(next)}>
          {t('audit.more')}
        </Button>
      )}
    </Card>
  );
}
