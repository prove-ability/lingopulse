import { useEffect, useMemo, useState } from 'react';
import { getLocaleDirection, type EnvironmentName } from '@lingopulse/core';
import type { LingoPulseApiClient, ReleaseDiff, TranslationChange } from '../lib/api';
import { useDashboardCopy } from '../lib/dashboardMessages';
import { Badge, Button, Card, Input, Select } from './ui';

interface PanelProps {
  client: LingoPulseApiClient;
  projectId: string;
  env: EnvironmentName;
  activeVersion: number | null;
  onRefresh: () => void;
  onCompared: (token: string) => void;
  busy: boolean;
}

// The workspace remounts this panel on each successful project read. A late
// response must never populate another environment or a newer saved revision.
export function ReleaseDiffPanel({ client, projectId, env, activeVersion, onRefresh, onCompared, busy }: PanelProps) {
  const { t } = useDashboardCopy();
  const [result, setResult] = useState<ReleaseDiff | 'failed' | 'stale' | null>(null);
  useEffect(() => {
    let cancelled = false;
    void client.getReleaseDiff(projectId, env).then(diff => {
      if (cancelled) return;
      if (diff.activeVersion !== activeVersion) return setResult('stale');
      if (env === 'prod' && diff.reviewToken) onCompared(diff.reviewToken);
      setResult(diff);
    }, () => {
      if (!cancelled) setResult('failed');
    });
    return () => { cancelled = true; };
  }, [client, projectId, env, activeVersion, onCompared]);

  return (
    <Card aria-labelledby="diff-title" padded={false} className="mb-5 space-y-4 p-4 sm:p-5">
      <div>
        <h2 id="diff-title" className="flex flex-wrap items-center gap-2 text-base font-semibold">
          {t('diff.title')}
          <Badge tone="brand">{env} · {activeVersion === null ? t('app.unpublished') : `v${activeVersion}`}</Badge>
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-ink-muted">{t('diff.scope')}</p>
      </div>
      {result === null ? (
        <p role="status" className="text-sm text-ink-muted">{t('diff.loading')}</p>
      ) : typeof result === 'string' ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-danger">
          {t(`diff.${result}`)}
          <Button variant="secondary" size="sm" disabled={busy} onClick={onRefresh}>{t('app.refresh')}</Button>
        </div>
      ) : (
        <ReleaseChanges diff={result} />
      )}
    </Card>
  );
}

const kinds = ['all', 'added', 'changed', 'removed'] as const;
const tone = { added: 'success', changed: 'brand', removed: 'danger' } as const;
const pageSize = 10;

export function ReleaseChanges({ diff, prefix = 'diff' }: { diff: ReleaseDiff; prefix?: string }) {
  const { t } = useDashboardCopy();
  const [kind, setKind] = useState<typeof kinds[number]>('all');
  const [locale, setLocale] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const { changes, activeVersion } = diff;
  const locales = useMemo(() => Array.from(new Set(changes.map(c => c.locale))).sort(), [changes]);
  const { counts, rows } = useMemo(() => {
    const term = search.trim().toLowerCase();
    const counts = { all: 0, added: 0, changed: 0, removed: 0 };
    const rows = changes.filter(c => {
      if (locale && locale !== c.locale) return false;
      if (term && ![`${c.namespace}:${c.key}`, c.before, c.after].some(s => s?.toLowerCase().includes(term))) return false;
      counts.all++;
      counts[c.kind]++;
      return kind === 'all' || kind === c.kind;
    });
    return { counts, rows };
  }, [changes, locale, search, kind]);
  const start = page * pageSize;
  const end = Math.min(start + pageSize, rows.length);

  if (!changes.length) {
    return <p role="status" className="text-sm">{t(activeVersion === null ? 'diff.empty' : 'diff.same')}</p>;
  }

  return (
    <>
      {activeVersion === null && <p className="text-sm">{t('diff.first')}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {kinds.map(k => (
            <Button key={k} variant={kind === k ? 'primary' : 'secondary'} size="sm"
              aria-pressed={kind === k} onClick={() => { setKind(k); setPage(0); }}>
              {t(`diff.${k}`)} <span className="tabular-nums">{counts[k]}</span>
            </Button>
          ))}
        </div>
        <div className="flex min-w-0 flex-[1_1_25rem] flex-wrap gap-2 sm:max-w-lg">
          <label className="sr-only" htmlFor={prefix + '-search'}>{t('strings.search')}</label>
          <Input id={prefix + '-search'} type="search" className="min-w-0 flex-[2_1_14rem]"
            value={search} placeholder={t('diff.search')}
            onChange={e => { setSearch(e.target.value); setPage(0); }} />
          <label className="sr-only" htmlFor={prefix + '-locale'}>{t('diff.locales')}</label>
          <Select id={prefix + '-locale'} className="min-w-0 flex-[1_1_8rem]" value={locale}
            onChange={e => { setLocale(e.target.value); setPage(0); }}>
            <option value="">{t('diff.locales')}</option>
            {locales.map(loc => <option key={loc} value={loc}>{loc}</option>)}
          </Select>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <p role="status">
          {rows.length ? t('diff.range', { start: start + 1, end, total: rows.length }) : t('diff.noMatch')}
          {rows.length < changes.length && <span className="ml-2 font-medium text-ink">{t('diff.filtered')}</span>}
        </p>
        {rows.length > pageSize && (
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={!page} onClick={() => setPage(page - 1)}>{t('diff.previous')}</Button>
            <Button variant="secondary" size="sm" disabled={end === rows.length} onClick={() => setPage(page + 1)}>{t('diff.next')}</Button>
          </div>
        )}
      </div>
      <ul className="space-y-3 [overflow-wrap:anywhere]">
        {rows.slice(start, end).map(change => (
          <li key={JSON.stringify([change.namespace, change.key, change.locale])} data-change={change.kind}
            className="overflow-hidden rounded-lg border border-line">
            <div className="flex flex-wrap items-center gap-2 bg-elevated px-3 py-2">
              <Badge tone={tone[change.kind]}>{t(`diff.${change.kind}`)}</Badge>
              <code className="text-xs font-medium"><bdi>{change.namespace}:{change.key}</bdi></code>
              <Badge className="ml-auto font-mono">{change.locale}</Badge>
            </div>
            <dl className="grid divide-y divide-line sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              {(['before', 'after'] as const).map(side => {
                const value = change[side];
                return (
                  <div key={side} className="min-w-0 px-3 py-2.5">
                    <dt className="mb-1 text-xs font-medium text-ink-muted">
                      {t(side === 'before' ? 'diff.live' : 'diff.saved')}
                    </dt>
                    <dd data-side={side} className="whitespace-pre-wrap text-sm">
                      {value === null || value === '' ? (
                        <em className="text-ink-muted">{t(value === null ? 'diff.missing' : 'diff.blank')}</em>
                      ) : (
                        <span className="block" lang={change.locale} dir={getLocaleDirection(change.locale)}>
                          {value.trim() === value ? value : JSON.stringify(value)}
                        </span>
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
