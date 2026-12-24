import type { QaFinding } from '@lingopulse/core';
import type { StringItem } from '../lib/api';

interface QaTabProps {
  items: StringItem[];
  locales: string[];
}

interface FlattenedFinding {
  id: string;
  key: string;
  locale: string;
  finding: QaFinding;
}

/**
 * Automated zero-cost QA Center driven by `@lingopulse/core`'s `runTranslationQa`:
 * - Placeholder mismatches (release-blocking errors)
 * - Glossary violations, length overflow risks, and hardcoded Korean josa warnings
 * - Missing translations per locale & unseen keys (`lastSeenAt === null`)
 */
export function QaTab({ items, locales }: QaTabProps) {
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
      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">
          1. 배포 차단 이슈 — 변수(Placeholder) 누락 ({blockingErrors.length}건)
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
          2. 품질 경고 — 용어집 · 길이 초과 · 한국어 조사 ({warnings.length}건)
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
          3. 미번역 로케일 ({missingTranslations.length}건)
        </h2>
        {missingTranslations.length === 0 ? (
          <p className="mt-2 text-sm text-emerald-400">모든 지원 언어에 번역이 채워져 있습니다.</p>
        ) : (
          <ul className="mt-3 space-y-1.5 text-xs text-amber-300">
            {missingTranslations.map((m) => (
              <li key={m.id} className="rounded bg-amber-500/10 px-3 py-1.5 font-mono">
                {m.key} → `{m.locale}` 번역 비어 있음
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">
          4. SDK 미관측 키 (Dead Key 후보 · {unseenKeys.length}건)
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          실제 서비스에서 아직 `key_seen` 텔레메트리가 수집되지 않은 키 목록입니다. (90일 이상
          미관측 시 정리 권장)
        </p>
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
