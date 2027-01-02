import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { LingoPulseApiClient, SlackApprovals } from '../lib/api';
import { useDashboardCopy } from '../lib/dashboardMessages';
import { Badge, Button, Input } from './ui';

interface Props {
  client: Pick<LingoPulseApiClient, 'slackApprovals'>;
  projectId: string;
  role: 'owner' | 'admin';
  busy: boolean;
  interactionUrl: string;
}

type Mutation = NonNullable<Parameters<LingoPulseApiClient['slackApprovals']>[1]>;

export function SlackApprovalSettings({ client, projectId, role, busy, interactionUrl }: Props) {
  const { t } = useDashboardCopy();
  const [status, setStatus] = useState<SlackApprovals>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const [feedback, setFeedback] = useState<'slack.invalid' | 'slack.failed' | 'slack.saved'>();

  useEffect(() => {
    let cancelled = false;
    void client.slackApprovals(projectId).then(result => {
      if (!cancelled) setStatus(result);
    }, () => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [client, projectId, attempt]);

  async function change(action: Mutation) {
    if (busy || submitting.current || !status || ('enabled' in action && role !== 'owner')) return;
    submitting.current = true;
    setSaving(true);
    setFeedback(undefined);
    try {
      setStatus(await client.slackApprovals(projectId, action));
      setFeedback('slack.saved');
    } catch {
      // Never echo a private code, raw Slack error, or credential from the server.
      setFeedback('code' in action ? 'slack.invalid' : 'slack.failed');
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <section id="slack-approvals" aria-labelledby="slack-approvals-title"
      className="mt-5 space-y-3 border-t border-line pt-4 text-sm [overflow-wrap:anywhere]">
      <h3 id="slack-approvals-title" className="font-medium">{t('slack.title')}</h3>
      <p className="text-xs leading-relaxed text-ink-muted">{t('slack.optional')}</p>
      {failed ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert">{t('slack.failed')}</p>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => {
            setFailed(false);
            setAttempt(value => value + 1);
          }}>{t('audit.retry')}</Button>
        </div>
      ) : status ? (
        <SlackControls role={role} status={status} disabled={busy || saving} onChange={change}
          interactionUrl={interactionUrl} />
      ) : <p role="status">{t('slack.loading')}</p>}
      {feedback && <p role={feedback === 'slack.saved' ? 'status' : 'alert'}>{t(feedback)}</p>}
    </section>
  );
}

interface Controls {
  role: Props['role'];
  status: SlackApprovals;
  disabled: boolean;
  interactionUrl: string;
  onChange: (action: Mutation) => void;
}

export function SlackControls({ role, status, disabled, interactionUrl, onChange }: Controls) {
  const { t } = useDashboardCopy();
  const [code, setCode] = useState('');
  const valid = /^[a-f0-9]{32}$/.test(code.trim());
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || disabled) return;
    onChange({ code: code.trim() });
    setCode('');
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={status.enabled && status.available ? 'success' : 'neutral'}>
          {t(status.enabled && status.available ? 'slack.enabled' : 'slack.off')}
        </Badge>
        {status.teamId && <code dir="ltr" className="text-xs">{status.teamId}</code>}
        {role === 'owner' && (status.available || status.enabled) && (
          <Button id="toggle-slack-approvals" variant="secondary" size="sm" disabled={disabled}
            onClick={() => onChange({ enabled: !status.enabled })}>
            {t(status.enabled ? 'slack.disable' : 'slack.enable')}
          </Button>
        )}
      </div>
      {!status.available ? <p>{t('slack.unavailable')}</p> : (
        <div className="space-y-1 text-xs leading-relaxed text-ink-muted">
          <p>{t('slack.configure', { id: status.appId ?? '—' })}</p>
          <code dir="ltr" className="select-all">{interactionUrl}</code>
          {role === 'admin' && !status.enabled && <p>{t('slack.owner')}</p>}
        </div>
      )}
      {status.slackUserId ? (
        <div className="flex flex-wrap items-center gap-2">
          <span>{t('slack.linked')} · <code dir="ltr">{status.slackUserId}</code></span>
          <Button id="unlink-slack-account" size="sm" variant="danger" disabled={disabled}
            onClick={() => onChange({ unlink: true })}>{t('slack.unlink')}</Button>
        </div>
      ) : status.enabled && status.available && (
        <form method="post" onSubmit={submit} className="space-y-2">
          <label htmlFor="slack-link-code" className="font-medium">{t('slack.code')}</label>
          <p id="slack-code-help" className="text-xs leading-relaxed text-ink-muted">{t('slack.help')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Input id="slack-link-code" type="password" autoComplete="off" autoCapitalize="none"
              aria-describedby="slack-code-help" required spellCheck={false} value={code} disabled={disabled}
              className="min-w-0 max-w-sm font-mono" onChange={event => setCode(event.target.value)} />
            <Button id="link-slack-account" type="submit" size="sm" disabled={disabled || !valid}>
              {t('slack.link')}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
