import type { StringItem } from '../lib/api';

interface QaTabProps {
  items: StringItem[];
  locales: string[];
}

/**
 * Automated QA overview driven by real Neon DB string metadata:
 * 1) Placeholder mismatches (release-blocking)
 * 2) Missing translations per supported locale
 * 3) Keys never observed by SDK telemetry (`lastSeenAt === null`)
 */
export function QaTab({ items, locales }: QaTabProps) {
  const placeholderIssues = items.flatMap((item) =>
    Object.entries(item.qa.missingPlaceholders).map(([locale, missing]) => ({
      id: `${item.id}:${locale}`,
      key: `${item.namespace}:${item.key}`,
      locale,
      missing,
    }))
  );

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
          1. 배포 차단 이슈 — 변수(Placeholder) 누락 ({placeholderIssues.length}건)
        </h2>
        {placeholderIssues.length === 0 ? (
          <p className="mt-2 text-sm text-emerald-400">
            모든 번역의 필수 변수가 정상 유지되고 있습니다.
          </p>
        ) : (
          <ul className="mt-3 space-y-2 text-sm text-rose-300">
            {placeholderIssues.map((issue) => (
              <li key={issue.id} className="rounded bg-rose-500/10 px-3 py-2 font-mono text-xs">
                {issue.key} ({issue.locale}) — 누락: {issue.missing.join(', ')}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-medium">
          2. 미번역 로케일 ({missingTranslations.length}건)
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
          3. SDK 미관측 키 (Dead Key 후보 · {unseenKeys.length}건)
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
