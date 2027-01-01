import { useEffect, useRef, useState } from 'react';
import type { EnvironmentName } from '@lingopulse/core';
import {
  deliveryUnconfirmed, LingoPulseApiError, type LingoPulseApiClient, type ProjectSummary, type ReleaseRecord,
  type RollbackReview, type VersionComparison,
} from '../lib/api';
import { useDashboardCopy } from '../lib/dashboardMessages';
import { ChangeSummary, ReleaseChanges } from './ReleaseDiffPanel';
import { Actor, DeliveryBadge } from './ReleaseAudit';
import { ReleaseNote } from './ReleaseNote';
import { ReleaseReviewDialog } from './ReleaseReviewDialog';
import { Badge, Banner, Button, Select } from './ui';

export interface HistoryActions {
  client: Pick<LingoPulseApiClient, 'compareReleases'>;
  canRollback: boolean;
  onRollback: (releaseId: string, reviewToken: string, notes?: string) => Promise<void>;
  onRefresh: () => void;
}

interface Props extends HistoryActions {
  env: EnvironmentName;
  project: ProjectSummary;
  releases: ReleaseRecord[];
  activeLabel: string;
  busy: boolean;
}

// The settings view keys this component by environment and loaded revision.
// Changing either must discard every selection, response and review token.
export function ReleaseHistory(props: Props) {
  const { releases, busy, activeLabel, canRollback } = props;
  const { t, locale } = useDashboardCopy();
  const active = releases.find(r => r.isActive);
  const [target, setTarget] = useState<ReleaseRecord>();
  if (!releases.length) return <p className="mt-4 text-sm text-ink-muted">{t('settings.noReleases')}</p>;
  return (
    <div className="mt-4 space-y-4">
      {releases.length > 1 ? (
        <VersionPicker {...props} />
      ) : <p className="text-sm text-ink-muted">{t('history.needTwo')}</p>}
      <ul className="space-y-2">
        {releases.map(rel => (
          <li key={rel.id} data-version={rel.versionNumber} data-active={rel.isActive}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-4 py-3 text-sm">
            <div className="flex min-w-0 flex-[1_1_22rem] flex-wrap items-center gap-x-2.5 gap-y-1.5">
              <span className="font-mono font-semibold text-brand">v{rel.versionNumber}</span>
              {rel.isActive && <Badge tone="success">{activeLabel}</Badge>}
              <time className="text-xs text-ink-muted" dateTime={rel.publishedAt}>
                {new Date(rel.publishedAt).toLocaleString(locale)}
              </time>
              {rel.publishStatus && rel.publishStatus !== 'succeeded' && (
                <span className="flex flex-wrap items-center gap-1 text-xs text-ink-muted">
                  {t('audit.initial')} <DeliveryBadge status={rel.publishStatus} />
                </span>
              )}
              <span data-publisher="" className="min-w-0 text-xs">
                <span className="mr-1.5 text-ink-muted">{t('audit.publisher')}</span>
                <Actor actor={rel.publisher} />
              </span>
              {rel.notes && <p className="w-full whitespace-pre-wrap text-sm [overflow-wrap:anywhere]" dir="auto">{rel.notes}</p>}
            </div>
            {active && !rel.isActive && canRollback && (
              <Button id={'rollback-v' + rel.versionNumber} variant="secondary" size="sm"
                disabled={busy} aria-haspopup="dialog"
                aria-label={t('settings.rollback') + ' · v' + rel.versionNumber}
                onClick={() => setTarget(rel)}>
                {t('settings.rollback')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {target && active && (
        <RollbackDialog {...props} active={active} target={target} close={() => setTarget(undefined)} />
      )}
    </div>
  );
}

function VersionPicker({ releases, client, project, env, activeLabel, busy }: Props) {
  const { t } = useDashboardCopy();
  const current = releases.find(r => r.isActive) ?? releases[0]!;
  const previous = releases.find(r => r.versionNumber < current.versionNumber) ?? releases.find(r => r !== current)!;
  const [from, setFrom] = useState(previous.id);
  const [to, setTo] = useState(current.id);
  const [result, setResult] = useState<VersionComparison | 'loading' | 'failed'>();
  const request = useRef(0);

  function select(start: string, end: string) {
    request.current++;
    setFrom(start);
    setTo(end);
    setResult(undefined);
  }

  async function compare() {
    const id = ++request.current;
    setResult('loading');
    try {
      const diff = await client.compareReleases(project.id, env, from, to);
      if (id !== request.current) return;
      const matches = [diff.from, diff.to].every(version =>
        releases.some(r => r.id === version.id && r.versionNumber === version.versionNumber)
      );
      setResult(matches ? diff : 'failed');
    } catch {
      if (id === request.current) setResult('failed');
    }
  }

  const options = releases.map(r => (
    <option key={r.id} value={r.id}>v{r.versionNumber}{r.isActive ? ' · ' + activeLabel : ''}</option>
  ));
  return (
    <div className="space-y-3 border-b border-line pb-4">
      <div className="grid min-w-0 grid-cols-[1fr_auto_1fr] items-end gap-2 sm:grid-cols-[1fr_auto_1fr_auto]">
        <div className="min-w-0">
          <label htmlFor="history-from" className="mb-1 block text-xs font-medium">{t('history.from')}</label>
          <Select id="history-from" value={from} onChange={e => select(e.target.value, to)}>{options}</Select>
        </div>
        <Button id="history-swap" className="h-10 w-10" variant="secondary"
          aria-label={t('history.swap')} title={t('history.swap')} disabled={from === to}
          onClick={() => select(to, from)}>⇄</Button>
        <div className="min-w-0">
          <label htmlFor="history-to" className="mb-1 block text-xs font-medium">{t('history.to')}</label>
          <Select id="history-to" value={to} onChange={e => select(from, e.target.value)}>{options}</Select>
        </div>
        <Button id="history-compare" className="col-span-full sm:col-span-1"
          disabled={busy || from === to || result === 'loading'} onClick={() => void compare()}>
          {t('history.compare')}
        </Button>
      </div>
      {from === to && <p role="status" className="text-sm text-ink-muted">{t('history.distinct')}</p>}
      {result === 'loading' && <p role="status" className="text-sm">{t('history.loading')}</p>}
      {result === 'failed' && <Banner kind="err">{t('history.failed')}</Banner>}
      {result && typeof result !== 'string' && (
        <div id="history-result" className="space-y-3">
          <VersionImpact diff={result} />
          <ReleaseChanges diff={result} prefix="history" />
        </div>
      )}
    </div>
  );
}

export function VersionImpact({ diff, rollback = false }: { diff: VersionComparison; rollback?: boolean }) {
  const { t } = useDashboardCopy();
  const { from, to } = diff;
  return (
    <>
      <div className="space-y-1 text-sm">
        <p role="status" className="font-semibold">
          {diff.env} · v{from.versionNumber} → v{to.versionNumber}
        </p>
        {rollback && <p className="text-ink-muted">{t('rollback.scope')}</p>}
        {from.defaultLocale !== to.defaultLocale && (
          <p className="font-medium">{t('history.locale', { from: from.defaultLocale, to: to.defaultLocale })}</p>
        )}
        {diff.experimentsChanged && (
          <p className="font-medium">{t('history.experiments', { from: from.experimentCount, to: to.experimentCount })}</p>
        )}
      </div>
      <ChangeSummary changes={diff.changes} removalId={rollback ? 'rollback-deletions' : undefined} />
    </>
  );
}

type ReviewState = RollbackReview | 'loading' | 'failed' | 'stale' | 'already' | 'uncertain' | 'unconfirmed';

function RollbackDialog({ client, project, env, active, target, busy, onRollback, onRefresh, close }:
  Props & { active: ReleaseRecord; target: ReleaseRecord; close: () => void }) {
  const { t } = useDashboardCopy();
  const [notes, setNotes] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [review, setReview] = useState<ReviewState>('loading');
  const submitting = useRef(false);

  useEffect(() => {
    let cancelled = false;
    // A historical comparison is never a rollback authorization. Always read
    // the actual live version here, even when the same pair was just compared.
    void client.compareReleases(project.id, env, 'active', target.id).then(diff => {
      if (cancelled) return;
      if (diff.to.versionNumber !== target.versionNumber ||
          (diff.from.id === active.id && diff.from.versionNumber !== active.versionNumber)) {
        setReview('failed');
        return;
      }
      setReview(!attempt && diff.from.id !== active.id ? 'stale' : diff);
    }, err => {
      if (cancelled) return;
      const code = err instanceof LingoPulseApiError ? (err.details as { code?: string } | undefined)?.code : undefined;
      setReview(code === 'ALREADY_ACTIVE' ? 'already' : 'failed');
    });
    return () => { cancelled = true; };
  }, [client, project.id, env, target.id, target.versionNumber, active.id, active.versionNumber, attempt]);

  async function confirm() {
    if (typeof review === 'string' || busy || submitting.current) return;
    submitting.current = true;
    try {
      await onRollback(target.id, review.reviewToken, notes.trim() || undefined);
      close();
    } catch (err) {
      if (deliveryUnconfirmed(err)) setReview('unconfirmed');
      else setReview(err instanceof LingoPulseApiError && err.status === 409 ? 'stale' : 'uncertain');
    } finally {
      submitting.current = false;
    }
  }

  function cancel() {
    if (busy || submitting.current) return;
    close();
    if (attempt || (typeof review === 'string' && review !== 'loading')) onRefresh();
  }

  return (
    <ReleaseReviewDialog action="rollback" title={t('rollback.title')} project={project} env={env}
      busy={busy} blocked={typeof review === 'string'} onDismiss={cancel} onConfirm={() => void confirm()}
      confirm={busy ? t('rollback.pending') : t('rollback.confirm', { version: target.versionNumber })}
      terminal={review === 'already' || review === 'uncertain' || review === 'unconfirmed'}
      onReload={review === 'failed' || review === 'stale' ? () => {
        setReview('loading');
        setAttempt(n => n + 1);
      } : undefined}>
      {review === 'loading' ? (
        <p role="status" className="text-sm">{t('history.loading')}</p>
      ) : typeof review === 'string' ? (
        <Banner kind="err">{t(review === 'unconfirmed' ? 'audit.delivery' : `rollback.${review}`)}</Banner>
      ) : (
        <>
          <VersionImpact diff={review} rollback />
          {review.changes.length ? (
            <details id="rollback-details" open={attempt > 0}>
              <summary className="cursor-pointer text-sm font-medium text-brand">{t('review.details')}</summary>
              <div className="mt-3 space-y-3">
                <ReleaseChanges diff={review} prefix="rollback" />
              </div>
            </details>
          ) : <p className="text-sm">{t('history.same')}</p>}
          <ReleaseNote id="rollback-notes" value={notes} onChange={setNotes} disabled={busy} />
        </>
      )}
    </ReleaseReviewDialog>
  );
}
