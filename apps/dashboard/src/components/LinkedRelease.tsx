import { useEffect, useState, type ReactNode } from 'react';
import type { LingoPulseApiClient, PendingRequest, ProjectSummary, ReleaseReview } from '../lib/api';
import type { ReleaseLink } from '../lib/releaseLink';
import { useDashboardCopy } from '../lib/dashboardMessages';
import { PublishReviewDialog, PublishSummary, type ReleaseAction } from './PublishReviewDialog';
import { RequestInfo } from './ReleaseApproval';
import { ReleaseAccount } from './ReleaseAccessNotice';
import { ReleaseAudit } from './ReleaseAudit';
import { Badge, Banner, Button, Card } from './ui';

interface Props {
  link: ReleaseLink;
  email?: string;
  client: LingoPulseApiClient;
  project: ProjectSummary;
  pending: PendingRequest | null | undefined;
  revision: number;
  activeVersion: number | null;
  canDecide: boolean;
  busy: boolean;
  banner: ReactNode;
  onConfirm: (input: ReleaseAction) => Promise<'stale' | void>;
  onRefresh: () => void;
  onExit: () => void;
  onLogout: () => void;
}

// A completed or replaced request must never expose controls for its successor.
export function linkedRequest(link: ReleaseLink, pending: Props['pending']) {
  return pending?.id === link.request ? pending : null;
}

function ReadOnlyChanges({ client, link }: Pick<Props, 'client' | 'link'>) {
  const { t } = useDashboardCopy();
  const [review, setReview] = useState<ReleaseReview | 'changed' | 'failed'>();
  useEffect(() => {
    let cancelled = false;
    void client.getReleaseDiff(link.project, link.env).then(result => {
      if (cancelled) return;
      const target = linkedRequest(link, result.pendingRequest);
      setReview(target && !target.stale ? result : 'changed');
    }, () => { if (!cancelled) setReview('failed'); });
    return () => { cancelled = true; };
  }, [client, link]);

  if (!review) return <p role="status">{t('diff.loading')}</p>;
  if (review === 'failed') return <Banner kind="err">{t('review.failed')}</Banner>;
  if (review === 'changed') return <Banner kind="warn">{t('approval.changed')}</Banner>;
  return <PublishSummary review={review} expanded />;
}

export function LinkedRelease({
  client, link, email, project, pending, revision, activeVersion, busy, banner, canDecide,
  onConfirm, onRefresh, onExit, onLogout,
}: Props) {
  const { t } = useDashboardCopy();
  const [open, setOpen] = useState(true);
  const target = linkedRequest(link, pending);
  return (
    <main id="linked-release" className="min-h-screen bg-canvas px-4 py-6 text-ink">
      <div className="mx-auto max-w-3xl space-y-5 [overflow-wrap:anywhere]">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-ink-muted">LingoPulse · <bdi>{project.name}</bdi> · <bdi>{project.slug}</bdi></p>
            <h1 className="my-1 flex flex-wrap items-center gap-2 text-xl font-semibold">
              {t('approval.id', { id: link.request.slice(0, 8) })}<Badge tone="brand">{link.env}</Badge>
            </h1>
            <ReleaseAccount id="linked-release-account" email={email} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={onRefresh}>{t('app.refresh')}</Button>
            <Button size="sm" id="linked-release-exit" disabled={busy} onClick={onExit}>{t('linked.open')}</Button>
            <Button id="linked-release-logout" size="sm" variant="ghost" disabled={busy} onClick={onLogout}>{t('nav.logout')}</Button>
          </div>
        </header>
        {banner}
        {!revision && busy && <p role="status">{t('diff.loading')}</p>}
        {!!revision && pending === undefined && <Banner kind="warn">{t('approval.unavailable')}</Banner>}
        {target && (
          <Card className="space-y-4">
            <RequestInfo env={link.env} request={target} />
            {canDecide ? (
              <Button id="review-request" aria-haspopup="dialog" disabled={busy} onClick={() => setOpen(true)}>
                {t('approval.review')}
              </Button>
            ) : !target.stale && <ReadOnlyChanges key={revision} link={link} client={client} />}
          </Card>
        )}
        {!!revision && (
          <ReleaseAudit key={revision} client={client} env={link.env} projectId={link.project} requestId={link.request} />
        )}
        {open && target && canDecide && (
          <PublishReviewDialog
            client={client} project={project} env={link.env} mode="approval" reviewerEmail={email}
            pending={target} activeVersion={activeVersion} busy={busy} canPublish={!busy}
            onDismiss={refresh => {
              setOpen(false);
              if (refresh) onRefresh();
            }}
            onConfirm={async command => {
              await onConfirm(command);
              setOpen(false);
            }}
          />
        )}
      </div>
    </main>
  );
}
