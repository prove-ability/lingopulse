import { useState } from 'react';
import type { QaFinding } from '@lingopulse/core';
import type { QaIssueRecord, StringItem } from '../lib/api';
import { Badge, Button, Card, CardHeader, Input } from './ui';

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
          title="웹 인컨텍스트 라이브 편집 세션 열기"
          description="30분 만료 HMAC 서명 토큰을 발급해 대상 웹 화면 위에서 <T /> 문구를 클릭해 바로 수정합니다."
        />
        <div className="mt-4 flex flex-wrap gap-2">
          <Input
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://your-app.com/ 또는 http://127.0.0.1:5174/"
            className="flex-1 font-mono text-xs"
          />
          <Button
            size="sm"
            disabled={busy || !targetUrl.trim()}
            onClick={() => void onLaunchInContext(targetUrl.trim())}
          >
            라이브 편집 열기 ↗
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader
          title={`1. 실제 화면 DOM 잘림 (dom_overflow) 리포트 (${persistedIssues.length}건)`}
          description="SDK checkOverflow가 수집한 실제 브라우저 텍스트 넘침 이슈입니다."
        />
        {persistedIssues.length === 0 ? (
          <p className="mt-3 text-sm text-success">
            ✓ SDK에서 보고된 미해결 DOM 잘림 이슈가 없습니다.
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
                      <Badge tone="warning">×{issue.metadata.occurrences}회</Badge>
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
                    onClick={() => void onUpdateIssueStatus(issue.id, 'resolved')}
                  >
                    해결
                  </Button>
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void onUpdateIssueStatus(issue.id, 'ignored')}
                  >
                    무시
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title={`2. 배포 차단 이슈 — 변수(Placeholder) 누락 (${blockingErrors.length}건)`}
        />
        {blockingErrors.length === 0 ? (
          <p className="mt-3 text-sm text-success">
            ✓ 모든 번역의 필수 변수가 정상 유지되고 있습니다.
          </p>
        ) : (
          <ul className="mt-4 space-y-2 text-xs text-danger">
            {blockingErrors.map((entry) => (
              <li
                key={entry.id}
                className="rounded-lg border border-danger/30 bg-rose-500/10 px-3 py-2 font-mono"
              >
                {entry.key} ({entry.locale}) — {entry.finding.message}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader
          title={`3. 품질 경고 — 용어집 · 길이 초과 · 한국어 조사 (${warnings.length}건)`}
        />
        {warnings.length === 0 ? (
          <p className="mt-3 text-sm text-success">
            ✓ 용어집 위반, 길이 초과, 한국어 조사 경고가 없습니다.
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
                  <span className="ml-2 text-ink">{entry.finding.message}</span>
                </div>
                <Badge tone="warning" className="font-mono text-[10px]">
                  {entry.finding.type}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader
          title={`4. 미번역 로케일 (${missingTranslations.length}건) & SDK 미관측 키 (${unseenKeys.length}건)`}
        />
        {missingTranslations.length > 0 && (
          <ul className="mt-4 space-y-1.5 text-xs text-warning">
            {missingTranslations.map((m) => (
              <li
                key={m.id}
                className="rounded-lg border border-warning/25 bg-amber-500/10 px-3 py-1.5 font-mono"
              >
                {m.key} → `{m.locale}` 번역 비어 있음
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
