import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LingoPulseApiClient, ProdReview, ProjectSummary } from '../lib/api';
import { useDashboardCopy } from '../lib/dashboardMessages';
import { ReleaseChanges } from './ReleaseDiffPanel';
import { Badge, Banner, Button } from './ui';

interface Props {
  client: LingoPulseApiClient;
  project: ProjectSummary;
  activeVersion: number | null;
  comparedToken?: string;
  busy: boolean;
  canPublish: boolean;
  onDismiss: (refresh: boolean) => void;
  onConfirm: (token: string) => Promise<'stale' | void>;
}

export function ProdReviewDialog({
  client, project, activeVersion, comparedToken, busy, canPublish, onDismiss, onConfirm,
}: Props) {
  const { t } = useDashboardCopy();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [review, setReview] = useState<ProdReview | 'loading' | 'failed' | 'stale'>('loading');
  const emptyFirstRelease = typeof review !== 'string' && review.activeVersion === null && !review.changes.length;
  const ready = typeof review !== 'string' && !emptyFirstRelease && canPublish;

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    cancel.current?.focus();
    return () => element.close();
  }, []);

  useLayoutEffect(() => {
    if (!busy && review === 'stale') cancel.current?.focus();
  }, [busy, review]);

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
      if (await onConfirm(review.reviewToken) === 'stale') {
        // Never retry a publish automatically. Discard the stale token and
        // require a fresh review even when the change counts are identical.
        setReview('stale');
      }
    } finally {
      submitting.current = false;
    }
  }

  return (
    <dialog id="prod-review" ref={dialog} aria-labelledby="review-title"
      onCancel={event => { event.preventDefault(); dismiss(); }}
      className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl rounded-2xl border border-line bg-surface text-ink shadow-xl backdrop:bg-black/55">
      <div className="space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="review-title" className="text-lg font-semibold tracking-tight">{t('review.title')}</h2>
          <Badge tone="warning">prod</Badge>
        </div>
        <p className="text-sm font-medium [overflow-wrap:anywhere]"><bdi>{project.name}</bdi> · <bdi>{project.slug}</bdi></p>
        {review === 'loading' ? (
          <p role="status" className="text-sm text-ink-muted">{t('diff.loading')}</p>
        ) : typeof review === 'string' ? (
          <Banner kind="err">{t(`review.${review}`)}</Banner>
        ) : (
          <ProdSummary review={review} expanded={attempt > 0} />
        )}
      </div>
      <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-line bg-surface p-4 sm:px-6">
        <Button ref={cancel} id="cancel-prod" variant="secondary" disabled={busy} onClick={dismiss}>
          {t('review.cancel')}
        </Button>
        {review === 'stale' || review === 'failed' ? (
          <Button id="reload-prod" variant="secondary" onClick={() => {
            cancel.current?.focus();
            setReview('loading');
            setAttempt(value => value + 1);
          }}>{t('review.reload')}</Button>
        ) : (
          <Button id="confirm-prod" disabled={!ready} onClick={() => void confirm()}>
            {t(busy ? 'review.publishing' : 'review.confirm')}
          </Button>
        )}
      </div>
    </dialog>
  );
}

export function ProdSummary({ review, expanded = false }: { review: ProdReview; expanded?: boolean }) {
  const { t } = useDashboardCopy();
  const { activeVersion, changes } = review;
  const removed = changes.filter(c => c.kind === 'removed');
  const counts = {
    total: changes.length,
    added: changes.filter(c => c.kind === 'added').length,
    changed: changes.filter(c => c.kind === 'changed').length,
    removed: removed.length,
  };
  return (
    <>
      <p className="text-sm leading-relaxed text-ink-muted">
        <strong className="text-ink">{t('diff.live')} · {activeVersion === null ? t('app.unpublished') : `v${activeVersion}`}</strong>
        <br />{t('review.scope')}
      </p>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(['total', 'added', 'changed', 'removed'] as const).map(key => (
          <div key={key} className="rounded-lg border border-line bg-canvas px-3 py-2">
            <dt className="text-xs font-medium text-ink-muted">{key === 'total' ? t('review.total') : t(`diff.${key}`)}</dt>
            <dd data-count={key} className={`text-xl font-semibold tabular-nums ${key === 'removed' && counts.removed ? 'text-danger' : ''}`}>
              {counts[key]}
            </dd>
          </div>
        ))}
      </dl>
      {removed.length > 0 && (
        <section aria-labelledby="prod-deletions" className="rounded-lg border border-danger/35 bg-rose-500/5 p-3">
          <h3 id="prod-deletions" className="mb-2 text-sm font-semibold text-danger">{t('review.deleted')}</h3>
          <ul className="max-h-40 space-y-2 overflow-auto overscroll-contain" tabIndex={0}>
            {removed.map(({ namespace, key, locale }) => (
              <li data-removed="" key={JSON.stringify([namespace, key, locale])}
                className="flex flex-wrap items-center justify-between gap-1.5 text-xs [overflow-wrap:anywhere]">
                <code><bdi>{namespace}:{key}</bdi></code>
                <Badge tone="danger">{locale}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}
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
