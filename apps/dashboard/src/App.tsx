import { useState } from 'react';
import { extractPlaceholders, interpolate } from '@lingopulse/core';

type Tab = 'strings' | 'qa' | 'experiments' | 'glossary' | 'settings';

interface StringRow {
  namespace: string;
  key: string;
  placeholders: string[];
  ko: string;
  en: string;
  context: string;
}

const INITIAL_ROWS: StringRow[] = [
  {
    namespace: 'common',
    key: 'checkout.cta',
    placeholders: ['planName'],
    ko: '{planName} {planName|으로/로} 시작하기',
    en: 'Start with {planName}',
    context: '결제 메인 버튼 (짧은 문구 권장)',
  },
  {
    namespace: 'common',
    key: 'greeting',
    placeholders: ['name'],
    ko: '안녕하세요, {name}님!',
    en: 'Hello, {name}!',
    context: '대시보드 상단 인사말',
  },
  {
    namespace: 'common',
    key: 'nav.pricing',
    placeholders: [],
    ko: '요금제',
    en: 'Pricing',
    context: '상단 네비게이션 메뉴',
  },
];

const NAV_ITEMS: Array<{ id: Tab; label: string; badge?: string }> = [
  { id: 'strings', label: '문구 & 번역 (A)' },
  { id: 'qa', label: 'QA 센터 (B)', badge: '예시' },
  { id: 'experiments', label: '실험실 (C)' },
  { id: 'glossary', label: '용어집 & AI 규칙' },
  { id: 'settings', label: '설정 & SDK 연동' },
];

export function App() {
  const [activeTab, setActiveTab] = useState<Tab>('strings');
  const [rows, setRows] = useState<StringRow[]>(INITIAL_ROWS);
  const [releaseVersion, setReleaseVersion] = useState(42);
  const [samplePlan, setSamplePlan] = useState('프로');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const missingPlaceholderRows = rows.flatMap((row) => {
    const koMissing = row.placeholders.filter((p) => !extractPlaceholders(row.ko).includes(p));
    const enMissing = row.placeholders.filter((p) => !extractPlaceholders(row.en).includes(p));
    const issues: string[] = [];
    if (koMissing.length > 0) issues.push(`${row.key} (ko): 누락 ${koMissing.join(', ')}`);
    if (enMissing.length > 0) issues.push(`${row.key} (en): 누락 ${enMissing.join(', ')}`);
    return issues;
  });

  function updateRow(index: number, field: 'ko' | 'en', value: string) {
    setRows((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
    );
  }

  function handlePublish() {
    if (missingPlaceholderRows.length > 0) {
      setStatusMessage('배포 차단: 누락된 변수(placeholder)를 먼저 수정하세요.');
      return;
    }
    setReleaseVersion((v) => v + 1);
    setStatusMessage(`v${releaseVersion + 1} 배포 시뮬레이션 완료 (R2 manifest 포인터 갱신 예정)`);
  }

  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      <aside className="w-60 shrink-0 border-r border-slate-800 bg-slate-900/60 p-4">
        <div className="mb-6">
          <div className="text-lg font-bold tracking-tight text-indigo-400">LingoPulse</div>
          <div className="text-xs text-slate-400">my-saas · prod · v{releaseVersion}</div>
        </div>
        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition ${
                activeTab === item.id
                  ? 'bg-indigo-600/20 font-medium text-indigo-300'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <span>{item.label}</span>
              {item.badge && (
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </nav>
      </aside>

      <main className="flex-1 p-8">
        <header className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold">
              {NAV_ITEMS.find((i) => i.id === activeTab)?.label}
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Vite + React SPA · Hono API (Workers) · R2 CDN · Neon PostgreSQL
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                if (releaseVersion > 1) {
                  setReleaseVersion((v) => v - 1);
                  setStatusMessage(`v${releaseVersion - 1} 롤백 시뮬레이션 완료`);
                }
              }}
              className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"
            >
              이전 버전 롤백
            </button>
            <button
              onClick={handlePublish}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
            >
              prod 배포 (v{releaseVersion + 1})
            </button>
          </div>
        </header>

        {statusMessage && (
          <div
            className={`mb-5 rounded-lg border px-4 py-2.5 text-sm ${
              statusMessage.startsWith('배포 차단')
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {statusMessage}
          </div>
        )}

        {activeTab === 'strings' && (
          <section className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm">
              <span className="text-slate-400">한국어 조사 실시간 미리보기 (`planName`):</span>
              <input
                value={samplePlan}
                onChange={(e) => setSamplePlan(e.target.value)}
                className="w-32 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-100"
              />
              <span className="font-medium text-indigo-300">
                → {interpolate(rows[0]?.ko ?? '', { planName: samplePlan })}
              </span>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/50">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Key / 맥락</th>
                    <th className="px-4 py-3">한국어 (ko)</th>
                    <th className="px-4 py-3">English (en)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {rows.map((row, idx) => (
                    <tr key={`${row.namespace}:${row.key}`}>
                      <td className="px-4 py-3 align-top">
                        <div className="font-mono text-xs text-indigo-300">{row.key}</div>
                        <div className="mt-1 text-xs text-slate-500">{row.context}</div>
                      </td>
                      <td className="px-4 py-3">
                        <input
                          value={row.ko}
                          onChange={(e) => updateRow(idx, 'ko', e.target.value)}
                          className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input
                          value={row.en}
                          onChange={(e) => updateRow(idx, 'en', e.target.value)}
                          className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {activeTab === 'qa' && (
          <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="mb-3 text-base font-medium">실시간 변수(Placeholder) 검증</h2>
            {missingPlaceholderRows.length === 0 ? (
              <p className="text-sm text-emerald-400">
                모든 번역의 필수 변수가 정상 유지되고 있습니다.
              </p>
            ) : (
              <ul className="space-y-2 text-sm text-rose-300">
                {missingPlaceholderRows.map((msg) => (
                  <li key={msg} className="rounded bg-rose-500/10 px-3 py-2">
                    {msg}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {activeTab === 'experiments' && (
          <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-sm text-slate-300">
            Phase 4에서 활성 실험 키 한정 A/B 버킷팅, 일별 집계(`experiment_daily_stats`), 최소 표본 경고 UI가 연결됩니다.
          </section>
        )}

        {activeTab === 'glossary' && (
          <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-sm text-slate-300">
            Phase 2에서 브랜드 용어집, 금지어, 말투(해요체/하십시오체) 규칙 및 AI 맥락 번역 연동이 추가됩니다.
          </section>
        )}

        {activeTab === 'settings' && (
          <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-sm text-slate-300">
            API 키(`pk_*` / `sk_*`), 허용 Origin 목록, JSON 임포트/익스포트, BYOK AI 키 설정 화면이 들어갑니다.
          </section>
        )}
      </main>
    </div>
  );
}
