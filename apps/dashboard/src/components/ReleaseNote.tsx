import { useDashboardCopy } from '../lib/dashboardMessages';
import { TextArea } from './ui';

type Props = {
  id: 'prod-notes' | 'publish-notes' | 'rollback-notes' | 'request-notes' | 'reject-notes';
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
};

export function ReleaseNote({ id, value, onChange, disabled }: Props) {
  const { t } = useDashboardCopy();
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <label htmlFor={id} className="font-medium">
          {t(id === 'rollback-notes' ? 'audit.reason' : id === 'reject-notes' ? 'approval.reason' : 'audit.note')}
        </label>
        <span className="shrink-0 tabular-nums text-ink-muted">{value.length}/500</span>
      </div>
      <TextArea id={id} rows={2} maxLength={500} value={value} disabled={disabled}
        className="block resize-y" dir="auto" aria-describedby={id + '-hint'}
        onChange={event => onChange(event.target.value)} />
      <p id={id + '-hint'} className="text-xs text-ink-muted">
        {t('audit.hint')}{id !== 'rollback-notes' && id !== 'reject-notes' && ' ' + t('audit.slack')}
      </p>
    </div>
  );
}
