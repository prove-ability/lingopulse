import { useEffect, useRef, useState } from 'react';
import type { LingoPulseApiClient, ProdReview, ProjectSummary } from '../lib/api';
import { useDashboardCopy } from '../lib/dashboardMessages';
import { ChangeSummary, ReleaseChanges } from './ReleaseDiffPanel';
import { ReleaseNote } from './ReleaseNote';
import { ReleaseReviewDialog } from './ReleaseReviewDialog';
import { Banner } from './ui';

interface Props {
  client: LingoPulseApiClient;
  project: ProjectSummary;
  activeVersion: number | null;
  comparedToken?: string;
  busy: boolean;
  canPublish: boolean;
  onDismiss: (refresh: boolean) => void;
  onConfirm: (token: string, notes?: string) => Promise<'stale' | void>;
}

export function ProdReviewDialog({
  client, project, activeVersion, comparedToken, busy, canPublish, onDismiss, onConfirm,
}: Props) {
  const { t } = useDashboardCopy();
  const [notes, setNotes] = useState('');
  const submitting = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [review, setReview] = useState<ProdReview | 'loading' | 'failed' | 'stale'>('loading');
  const emptyFirstRelease = typeof review !== 'string' && review.activeVersion === null && !review.changes.length;
  const ready = typeof review !== 'string' && !emptyFirstRelease && canPublish;

  useEffect(() => {
    let cancelled = false;
    void client.getReleaseDiff(project.id, 'prod').then(diff => {
      if (cancelled) return;
      const changed = activeVersion !== diff.activeVersion ||
        (comparedToken !== undefined && comparedToken !== diff.reviewToken);
      setReview(attempt === 0 && changed ? 'stale' : diff);
    }, () => {
      if (!cancelled) setReview('failed');
    });
    return () => { cancelled = true; };
  }, [client, project.id, activeVersion, comparedToken, attempt]);

  function dismiss() {
    if (!busy && !submitting.current) onDismiss(review === 'stale' || attempt > 0 || emptyFirstRelease);
  }

  async function confirm() {
    if (!ready || submitting.current) return;
    submitting.current = true;
    try {
      if (await onConfirm(review.reviewToken, notes.trim() || undefined) === 'stale') {
        // Never retry a publish automatically. Discard the stale token and
        // require a fresh review even when the change counts are identical.
        setReview('stale');
      }
    } finally {
      submitting.current = false;
    }
  }

  return (
    <ReleaseReviewDialog action="prod" title={t('review.title')} project={project} env="prod"
      busy={busy} blocked={!ready} confirm={t(busy ? 'review.publishing' : 'review.confirm')}
      onDismiss={dismiss} onConfirm={() => void confirm()}
      onReload={review === 'stale' || review === 'failed' ? () => {
        setReview('loading');
        setAttempt(value => value + 1);
      } : undefined}>
      {review === 'loading' ? (
        <p role="status" className="text-sm text-ink-muted">{t('diff.loading')}</p>
      ) : typeof review === 'string' ? (
        <Banner kind="err">{t(`review.${review}`)}</Banner>
      ) : (
        <>
          <ProdSummary review={review} expanded={attempt > 0} />
          <ReleaseNote id="prod-notes" value={notes} onChange={setNotes} disabled={busy} />
        </>
      )}
    </ReleaseReviewDialog>
  );
}

export function ProdSummary({ review, expanded = false }: { review: ProdReview; expanded?: boolean }) {
  const { t } = useDashboardCopy();
  const { activeVersion, changes } = review;
  return (
    <>
      <p className="text-sm leading-relaxed text-ink-muted">
        <strong className="text-ink">{t('diff.live')} · {activeVersion === null ? t('app.unpublished') : `v${activeVersion}`}</strong>
        <br />{t('review.scope')}
      </p>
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
