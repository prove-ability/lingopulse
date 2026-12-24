import { useState } from 'react';
import type { QaFinding } from '@lingopulse/core';
import type { QaIssueRecord, StringItem } from '../lib/api';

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
  const [targetUrl, setTargetUrl] = useState('http://127.0.0.1:5174/');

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
      <section className="rounded-xl border border-indigo-500/30 bg-slate-900/60 p-6">
        <h2 className="text-base font-medium text-indigo-300">
          웹 인컨텍스트 라이브 편집 세션 열기
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          30분 만료 HMAC 서명 토큰을 발급해 대상 웹 화면 위에서 `&lt;T /&gt;` 문구를 클릭해 바로
          수정합니다.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="http://127.0.0.1:5174/"
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200"
          />
          <button
            type="button"
            disabled={busy || !targetUrl.trim()}
            onClick={() => void onLaunchInContext(targetUrl.trim())}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            라이브 편집 열기 ↗
          </button>
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">
          1. 실제 화면 DOM 잘림(`dom_overflow`) 리포트 ({persistedIssues.length}건)
        </h2>
        {persistedIssues.length === 0 ? (
          <p className="mt-2 text-sm text-emerald-400">
            SDK에서 보고된 미해결 DOM 잘림 이슈가 없습니다.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {persistedIssues.map((issue) => (
              <div
                key={issue.id}
                className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold text-amber-300">
                    {issue.namespace}:{issue.key} ({issue.locale})
                  </span>
                  <span className="ml-2 text-slate-300">
                    scrollWidth {String(issue.metadata?.scrollWidth ?? '?')}px &gt; clientWidth{' '}
                    {String(issue.metadata?.clientWidth ?? '?')}px
                  </span>
                  {Boolean(issue.metadata?.path) && (
                    <span className="ml-2 font-mono text-slate-400">
                      @ {String(issue.metadata.path)}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onUpdateIssueStatus(issue.id, 'resolved')}
                    className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-500"
                  >
                    해결
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onUpdateIssueStatus(issue.id, 'ignored')}
                    className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                  >
                    무시
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">
          2. 배포 차단 이슈 — 변수(Placeholder) 누락 ({blockingErrors.length}건)
        </h2>
        {blockingErrors.length === 0 ? (
          <p className="mt-2 text-sm text-emerald-400">
            모든 번역의 필수 변수가 정상 유지되고 있습니다.
          </p>
        ) : (
          <ul className="mt-3 space-y-2 text-xs text-rose-300">
            {blockingErrors.map((entry) => (
              <li key={entry.id} className="rounded bg-rose-500/10 px-3 py-2 font-mono">
                {entry.key} ({entry.locale}) — {entry.finding.message}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">
          3. 품질 경고 — 용어집 · 길이 초과 · 한국어 조사 ({warnings.length}건)
        </h2>
        {warnings.length === 0 ? (
          <p className="mt-2 text-sm text-emerald-400">
            용어집 위반, 길이 초과, 한국어 조사 경고가 없습니다.
          </p>
        ) : (
          <ul className="mt-3 space-y-2 text-xs text-amber-200">
            {warnings.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center justify-between rounded bg-amber-500/10 px-3 py-2"
              >
                <div>
                  <span className="font-mono text-amber-300">
                    {entry.key} ({entry.locale})
                  </span>
                  <span className="ml-2">{entry.finding.message}</span>
                </div>
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px]">
                  {entry.finding.type}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">
          4. 미번역 로케일 ({missingTranslations.length}건) & SDK 미관측 키 ({unseenKeys.length}건)
        </h2>
        {missingTranslations.length > 0 && (
          <ul className="mt-3 space-y-1.5 text-xs text-amber-300">
            {missingTranslations.map((m) => (
              <li key={m.id} className="rounded bg-amber-500/10 px-3 py-1.5 font-mono">
                {m.key} → `{m.locale}` 번역 비어 있음
              </li>
            ))}
          </ul>
        )}
        {unseenKeys.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {unseenKeys.map((k) => (
              <span
                key={k.id}
                className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-300"
              >
                {k.namespace}:{k.key}
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
