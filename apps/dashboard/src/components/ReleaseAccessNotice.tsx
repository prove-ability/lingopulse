import { useDashboardCopy } from '../lib/dashboardMessages';
import { Button, Card } from './ui';

interface Props {
  invalid: boolean;
  email?: string;
  busy: boolean;
  onExit: () => void;
  onSwitchAccount: () => void;
}

export function ReleaseAccount({ email, id }: { email?: string; id?: string }) {
  const { t } = useDashboardCopy();
  return (
    <p id={id} className="text-sm text-ink-muted [overflow-wrap:anywhere]">
      {email ? <>{t('linked.account')} · <bdi className="font-medium text-ink">{email}</bdi></> : t('auth.connected')}
    </p>
  );
}

// No project metadata or unverified link values are needed for either case.
export function ReleaseAccessNotice({ invalid, email, busy, onExit, onSwitchAccount }: Props) {
  const { t, locale } = useDashboardCopy();
  return (
    <main id="linked-release-unavailable" data-reason={invalid ? 'invalid' : 'access'} lang={locale}
      className="mx-auto max-w-lg px-4 py-10 text-ink">
      <Card as="div" className="space-y-4">
        <p className="text-sm font-semibold text-brand">LingoPulse</p>
        <div role="alert" className="space-y-2">
          <h1 className="text-xl font-semibold">{t(invalid ? 'linked.invalid' : 'linked.unavailable')}</h1>
          {!invalid && <ReleaseAccount id="linked-release-account" email={email} />}
          <p className="text-sm leading-relaxed">{t(invalid ? 'linked.invalidHelp' : 'linked.accessHelp')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!invalid && (
            <Button id="linked-release-switch-account" disabled={busy} onClick={onSwitchAccount}>
              {t('linked.switch')}
            </Button>
          )}
          <Button id="linked-release-exit" variant={invalid ? 'primary' : 'secondary'} disabled={busy} onClick={onExit}>
            {t('linked.exit')}
          </Button>
        </div>
      </Card>
    </main>
  );
}
