import { useState } from 'react';
import { formatQaFinding, useDashboardCopy } from '../lib/dashboardMessages';
import type { QaFinding } from '@lingopulse/core';
import type { QaIssueRecord, StringItem } from '../lib/api';
import { Badge, Button, Card, CardHeader, Input } from './ui';

const QA_LABELS = {
  ko: {
    placeholder_mismatch: '변수 누락', glossary_violation: '용어집 위반',
    length_overflow: '길이 초과', korean_josa: '한국어 조사',
  },
  en: {
    placeholder_mismatch: 'Missing placeholder', glossary_violation: 'Glossary',
    length_overflow: 'Text length', korean_josa: 'Korean particle',
  },
  'zh-Hans': {
    placeholder_mismatch: '缺少占位符', glossary_violation: '术语不一致',
    length_overflow: '文本过长', korean_josa: '韩语助词',
  },
  'zh-Hant': {
    placeholder_mismatch: '缺少預留位置', glossary_violation: '術語不一致',
    length_overflow: '文字過長', korean_josa: '韓語助詞',
  },
};

interface QaTabProps {
  items: StringItem[];
  locales: string[];
  persistedIssues: QaIssueRecord[];
  busy: boolean;
  onLaunchInContext: (targetUrl: string) => Promise<void>;
  onUpdateIssueStatus: (
    issueId: string,
    status: 'resolved' | 'ignored'
  ) => Promise<void>;
}

interface FlattenedFinding {
  id: string;
  key: string;
  locale: string;
  finding: QaFinding;
}

/**
 * Automated zero-cost QA Center + Phase 3 In-Context Live Editor launcher + DOM overflow reports.
 */
export function QaTab({
  items,
  locales,
  persistedIssues,
  busy,
  onLaunchInContext,
  onUpdateIssueStatus,
}: QaTabProps) {
  const { t, locale } = useDashboardCopy();
  const [targetUrl, setTargetUrl] = useState('');

  const allFindings: FlattenedFinding[] = items.flatMap((item) =>
    Object.entries(item.qa.findings ?? {}).flatMap(([locale, list]) =>
      list.map((finding, idx) => ({
        id: `${item.id}:${locale}:${finding.type}:${idx}`,
        key: `${item.namespace}:${item.key}`,
        locale,
        finding,
      }))
    )
  );

  const blockingErrors = allFindings.filter((f) => f.finding.severity === 'error');
  const warnings = allFindings.filter((f) => f.finding.severity === 'warning');

  const missingTranslations = items.flatMap((item) =>
    locales
      .filter((loc) => !item.translations[loc]?.value)
      .map((loc) => ({
        id: `${item.id}:missing:${loc}`,
        key: `${item.namespace}:${item.key}`,
        locale: loc,
      }))
  );

  const unseenKeys = items.filter((item) => item.lastSeenAt === null);

  return (
    <div className="space-y-6">
      <Card tone="brand">
        <CardHeader
          title={t('qa.title')}
          description={t('qa.description')}
        />
        <div className="mt-4 flex flex-wrap gap-2">
          <Input
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            aria-label={t('qa.url')}
            placeholder={t('qa.url')}
            className="flex-1 font-mono text-xs"
          />
          <Button
            size="sm"
            disabled={busy || !targetUrl.trim()}
            onClick={() => void onLaunchInContext(targetUrl.trim())}
          >
            {t('qa.open')}
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader
          title={t('qa.overflow', { count: persistedIssues.length })}
          description={t('qa.overflowDescription')}
        />
        {persistedIssues.length === 0 ? (
          <p className="mt-3 text-sm text-success">
            {t('qa.noOverflow')}
          </p>
        ) : (
          <div className="mt-4 space-y-2">
            {persistedIssues.map((issue) => (
              <div
                key={issue.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/35 bg-amber-500/10 px-4 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-warning">
                    {issue.namespace}:{issue.key} ({issue.locale})
                  </span>
                  {typeof issue.metadata?.occurrences === 'number' &&
                    issue.metadata.occurrences > 1 && (
                      <Badge tone="warning">×{issue.metadata.occurrences}</Badge>
                    )}
                  <span className="text-ink">
                    scrollWidth {String(issue.metadata?.scrollWidth ?? '?')}px &gt; clientWidth{' '}
                    {String(issue.metadata?.clientWidth ?? '?')}px
                  </span>
                  {Boolean(issue.metadata?.path) && (
                    <span className="font-mono text-ink-muted">
                      @ {String(issue.metadata.path)}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button
                    size="xs"
                    variant="success"
                    disabled={busy}
                    aria-label={`${t('qa.resolve')} · ${issue.namespace}:${issue.key} (${issue.locale})`}
                    onClick={() => void onUpdateIssueStatus(issue.id, 'resolved')}
                  >
                    {t('qa.resolve')}
                  </Button>
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={busy}
                    aria-label={`${t('qa.ignore')} · ${issue.namespace}:${issue.key} (${issue.locale})`}
                    onClick={() => void onUpdateIssueStatus(issue.id, 'ignored')}
                  >
                    {t('qa.ignore')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title={t('qa.blocking', { count: blockingErrors.length })}
        />
        {blockingErrors.length === 0 ? (
          <p className="mt-3 text-sm text-success">
            {t('qa.noBlocking')}
          </p>
        ) : (
          <ul className="mt-4 space-y-2 text-xs text-danger">
            {blockingErrors.map((entry) => (
              <li
                key={entry.id}
                className="rounded-lg border border-danger/30 bg-rose-500/10 px-3 py-2 font-mono"
              >
                {entry.key} ({entry.locale}) — {formatQaFinding(entry.finding, locale)}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader
          title={t('qa.warnings', { count: warnings.length })}
        />
        {warnings.length === 0 ? (
          <p className="mt-3 text-sm text-success">
            {t('qa.noWarnings')}
          </p>
        ) : (
          <ul className="mt-4 space-y-2 text-xs">
            {warnings.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-amber-500/10 px-3 py-2"
              >
                <div>
                  <span className="font-mono font-semibold text-warning">
                    {entry.key} ({entry.locale})
                  </span>
                  <span className="ml-2 text-ink">{formatQaFinding(entry.finding, locale)}</span>
                </div>
                <Badge tone="warning" className="font-mono text-[10px]">
                  {QA_LABELS[locale][entry.finding.type]}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader
          title={t('qa.missing', { missing: missingTranslations.length, unseen: unseenKeys.length })}
        />
        {missingTranslations.length > 0 && (
          <ul className="mt-4 space-y-1.5 text-xs text-warning">
            {missingTranslations.map((m) => (
              <li
                key={m.id}
                className="rounded-lg border border-warning/25 bg-amber-500/10 px-3 py-1.5 font-mono"
              >
                {m.key} → {m.locale} · {t('qa.untranslated')}
              </li>
            ))}
          </ul>
        )}
        {unseenKeys.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {unseenKeys.map((k) => (
              <Badge key={k.id} tone="neutral" className="font-mono text-[11px]">
                {k.namespace}:{k.key}
              </Badge>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
