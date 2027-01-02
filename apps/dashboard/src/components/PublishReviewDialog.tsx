import { useEffect, useRef, useState } from 'react';
import type { EnvironmentName } from '@lingopulse/core';
import type { LingoPulseApiClient, PendingRequest, ProjectSummary, PublishInput, ReleaseReview } from '../lib/api';
import { useDashboardCopy } from '../lib/dashboardMessages';
import { RequestInfo } from './ReleaseApproval';
import { ExperimentReview } from './ExperimentReview';
import { ReleaseAccount } from './ReleaseAccessNotice';
import { ChangeSummary, ReleaseChanges } from './ReleaseDiffPanel';
import { ReleaseNote } from './ReleaseNote';
import { ReleaseReviewDialog } from './ReleaseReviewDialog';
import { Banner } from './ui';

export type ReleaseAction =
  | { action: 'publish'; input: PublishInput }
  | { action: 'request'; reviewToken: string; notes?: string }
  | { action: 'reject'; requestId: string; notes?: string };

type Mode = 'prod' | 'request' | 'approval';
type ReviewState = ReleaseReview | 'loading' | 'failed' | 'stale' | 'changed';

interface Props {
  client: LingoPulseApiClient;
  project: ProjectSummary;
  env: EnvironmentName;
  mode: Mode;
  pending: PendingRequest | null;
  activeVersion: number | null;
  comparedToken?: string;
  reviewerEmail?: string;
  busy: boolean;
  canPublish: boolean;
  onDismiss: (refresh: boolean) => void;
  onConfirm: (input: ReleaseAction) => Promise<'stale' | void>;
}

// Never silently switch from one editor's request to another, even when the
// translations are identical. The user must return to the updated workspace.
export function checkReview(mode: Mode, pending: PendingRequest | null, diff: ReleaseReview,
  activeVersion: number | null, comparedToken: string | undefined, reloaded: boolean): ReviewState {
  const next = diff.pendingRequest;
  if (pending?.id !== next?.id || next?.requestedBy.id !== pending?.requestedBy.id ||
      (mode === 'approval' && (!next || pending?.stale && !next.stale)) || (mode === 'request' && next && !next.stale) ||
      (mode === 'prod' && (next || diff.env !== 'prod'))) return 'changed';
  if (mode === 'approval' && next?.stale) return diff;
  if (!reloaded && (activeVersion !== diff.activeVersion ||
      (comparedToken !== undefined && comparedToken !== diff.reviewToken))) return 'stale';
  return diff;
}

export function PublishReviewDialog({
  client, project, env, mode, pending, activeVersion, comparedToken, reviewerEmail, busy, canPublish, onDismiss, onConfirm,
}: Props) {
  const { t } = useDashboardCopy();
  const [notes, setNotes] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const submitting = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [review, setReview] = useState<ReviewState>('loading');
  const diff = typeof review === 'string' ? null : review;
  const request = diff?.pendingRequest;
  const empty = diff?.activeVersion === null && !diff.changes.length;
  const outdated = mode === 'approval' && request?.stale;
  const ready = diff && canPublish && (rejecting || (!empty && !outdated));

  useEffect(() => {
    let cancelled = false;
    void client.getReleaseDiff(project.id, env).then(result => {
      if (!cancelled) setReview(checkReview(mode, pending, result, activeVersion, comparedToken, attempt > 0));
    }, () => {
      if (!cancelled) setReview('failed');
    });
    return () => { cancelled = true; };
  }, [client, project.id, env, mode, pending, activeVersion, comparedToken, attempt]);

  function dismiss() {
    if (!busy && !submitting.current) {
      onDismiss(review === 'changed' || review === 'stale' || attempt > 0 || empty || !!outdated);
    }
  }

  async function confirm() {
    if (!ready || !diff || submitting.current) return;
    const { reviewToken } = diff;
    const note = notes.trim() || undefined;
    let input: ReleaseAction;
    if (mode === 'request') input = { action: 'request', reviewToken, notes: note };
    else if (mode === 'approval' && request) {
      input = rejecting ? { action: 'reject', requestId: request.id, notes: note }
        : { action: 'publish', input: { env, requestId: request.id, reviewToken } };
    } else if (mode === 'prod' && env === 'prod') {
      input = { action: 'publish', input: { env, reviewToken, notes: note } };
    } else return;
    submitting.current = true;
    try {
      if (await onConfirm(input) === 'stale') setReview('stale');
    } finally {
      submitting.current = false;
    }
  }

  const action = rejecting ? 'reject' : mode;
  const title = action === 'prod' ? t('review.title') : t(`approval.${action}Title`);
  const label = action === 'prod' ? t(busy ? 'review.publishing' : 'review.confirm')
    : t(busy ? 'approval.saving' : `approval.${action}Confirm`);
  return (
    <ReleaseReviewDialog key={action} action={action} title={title} project={project} env={env}
      busy={busy} blocked={!ready} confirm={label} terminal={review === 'changed' || !!outdated && !rejecting}
      onDismiss={dismiss} onConfirm={() => void confirm()}
      onReject={action === 'approval' && request ? () => setRejecting(true) : undefined}
      onReload={review === 'stale' || review === 'failed' ? () => {
        setReview('loading');
        setAttempt(value => value + 1);
      } : undefined}>
      {reviewerEmail && <ReleaseAccount email={reviewerEmail} />}
      {review === 'loading' ? (
        <p role="status" className="text-sm text-ink-muted">{t('diff.loading')}</p>
      ) : review === 'changed' ? (
        <Banner kind="warn">{t('approval.changed')}</Banner>
      ) : typeof review === 'string' ? (
        <Banner kind="err">{t(`review.${review}`)}</Banner>
      ) : (
        <>
          {request && <RequestInfo request={request} env={env} />}
          {mode === 'request' && (
            <p className="text-sm font-medium">{t(request ? 'approval.replace' : 'approval.waiting')}</p>
          )}
          {!rejecting && !outdated && <PublishSummary review={review} expanded={attempt > 0 || mode !== 'prod'} />}
          {action !== 'approval' && (
            <ReleaseNote id={`${action}-notes`} value={notes} onChange={setNotes} disabled={busy} />
          )}
        </>
      )}
    </ReleaseReviewDialog>
  );
}

export function PublishSummary({ review, expanded = false }: { review: ReleaseReview; expanded?: boolean }) {
  const { t } = useDashboardCopy();
  const { activeVersion, changes } = review;
  return (
    <>
      <p className="text-sm leading-relaxed text-ink-muted">
        <strong className="text-ink">{t('diff.live')} · {activeVersion === null ? t('app.unpublished') : `v${activeVersion}`}</strong>
        <br />{t('review.scope', { env: review.env })}
      </p>
      <p className="text-xs font-medium">
        {t('approval.config', { locale: review.defaultLocale, count: review.experimentCount })}
      </p>
      {review.activeDefaultLocale && review.defaultLocale !== review.activeDefaultLocale && (
        <Banner kind="warn">{t('history.locale', { from: review.activeDefaultLocale, to: review.defaultLocale })}</Banner>
      )}
      <ExperimentReview review={review} id="release-experiments" />
      <ChangeSummary changes={changes} removalId="prod-deletions" />
      {changes.length ? (
        <details id="prod-review-details" open={expanded}>
          <summary className="cursor-pointer text-sm font-medium text-brand">{t('review.details')}</summary>
          <div className="mt-3 space-y-3">
            <ReleaseChanges diff={review} prefix="prod-diff" />
          </div>
        </details>
      ) : (
        <p role="status" className="text-sm">{t(activeVersion === null ? 'app.emptyProject' : 'diff.same')}</p>
      )}
    </>
  );
}
