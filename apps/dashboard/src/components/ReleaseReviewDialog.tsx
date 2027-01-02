import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { EnvironmentName } from '@lingopulse/core';
import type { ProjectSummary } from '../lib/api';
import { useDashboardCopy } from '../lib/dashboardMessages';
import { Badge, Button } from './ui';

interface Props {
  action: 'prod' | 'rollback' | 'request' | 'approval' | 'reject';
  title: string;
  project: ProjectSummary;
  env: EnvironmentName;
  children: ReactNode;
  busy: boolean;
  blocked: boolean;
  confirm: string;
  onDismiss: () => void;
  onConfirm: () => void;
  onReload?: () => void;
  terminal?: boolean;
  onReject?: () => void;
}

export function ReleaseReviewDialog({
  action, title, project, env, children, busy, blocked, confirm, onDismiss, onConfirm, onReload, terminal, onReject,
}: Props) {
  const { t } = useDashboardCopy();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const showError = !!onReload || terminal;
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    cancel.current?.focus();
    return () => element.close();
  }, []);
  useLayoutEffect(() => {
    if (!busy && showError) cancel.current?.focus();
  }, [busy, showError]);

  return (
    <dialog id={action + '-review'} ref={dialog} aria-labelledby={action + '-review-title'}
      onCancel={event => { event.preventDefault(); if (!busy) onDismiss(); }}
      className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl scroll-pb-24 rounded-2xl border border-line bg-surface text-ink shadow-xl backdrop:bg-black/55 [overflow-wrap:anywhere]">
      <div className="space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id={action + '-review-title'} className="text-lg font-semibold tracking-tight">{title}</h1>
          <Badge tone="warning">{env}</Badge>
        </div>
        <p className="text-sm font-medium"><bdi>{project.name}</bdi> · <bdi>{project.slug}</bdi></p>
        {children}
      </div>
      <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-line bg-surface p-4 sm:px-6">
        <Button ref={cancel} id={'cancel-' + action} variant="secondary" disabled={busy} onClick={onDismiss}>
          {t('review.cancel')}
        </Button>
        {onReject && (
          <Button id="reject-request" variant="danger" disabled={busy} onClick={onReject}>
            {t('approval.reject')}
          </Button>
        )}
        {onReload ? (
          <Button id={'reload-' + action} variant="secondary" disabled={busy} onClick={() => {
            cancel.current?.focus();
            onReload();
          }}>{t('review.reload')}</Button>
        ) : !terminal && (
          <Button id={'confirm-' + action} variant={action === 'reject' ? 'danger' : 'primary'} disabled={busy || blocked} onClick={onConfirm}>
            {confirm}
          </Button>
        )}
      </div>
    </dialog>
  );
}
