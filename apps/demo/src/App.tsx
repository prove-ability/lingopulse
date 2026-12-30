import { useState } from 'react';
import type { ApplyMode, EnvironmentName, FallbackTree } from '@lingopulse/core';
import { CopyProvider, T, useLingoPulse, useT } from '@lingopulse/react';

/**
 * Built-in local fallback messages so the customer app renders immediately
 * even if the CDN is unreachable or no release has been published yet.
 */
const FALLBACK_MESSAGES: FallbackTree = {
  ko: {
    common: {
      'nav.pricing': '요금제 (로컬 폴백)',
      'hero.title': '재배포 없이 문구를 바꾸세요',
      'checkout.cta': '{planName} {planName|으로/로} 시작하기',
      greeting: '안녕하세요, {name}님!',
    },
  },
  en: {
    common: {
      'nav.pricing': 'Pricing (Local Fallback)',
      'hero.title': 'Update copy without redeploying',
      'checkout.cta': 'Start with {planName}',
      greeting: 'Hello, {name}!',
    },
  },
};

function DemoStorefront({
  planName,
  userName,
}: {
  planName: string;
  userName: string;
}) {
  const client = useLingoPulse();
  const { t, locale, version } = useT('common');
  const [refreshing, setRefreshing] = useState(false);

  async function handleRefreshCdn() {
    setRefreshing(true);
    try {
      await client.load(locale);
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900/70 p-8">
      <div className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div className="flex items-center gap-4">
          <span className="font-bold text-indigo-400">Sample SaaS</span>
          <span className="text-sm text-slate-300">
            <T id="nav.pricing" />
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span>
            Release: <strong className="text-emerald-400">v{client.getReleaseVersion()}</strong>{' '}
            (render #{version})
          </span>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefreshCdn()}
            className="rounded-lg border border-slate-700 px-3 py-1 text-slate-200 hover:bg-slate-800 disabled:opacity-40"
          >
            {refreshing ? '불러오는 중...' : 'CDN 새로고침'}
          </button>
        </div>
      </div>

      <div className="space-y-3 py-4 text-center">
        <p className="text-sm text-indigo-300">
          <T id="greeting" values={{ name: userName }} />
        </p>
        <h2 className="text-3xl font-bold tracking-tight text-white">
          <T id="hero.title" />
        </h2>
        <div className="pt-4">
          <button
            type="button"
            className="rounded-xl bg-indigo-600 px-6 py-3 text-base font-semibold text-white shadow-lg hover:bg-indigo-500"
          >
            <T id="checkout.cta" values={{ planName }} trackClick checkOverflow />
          </button>
        </div>
        <p className="pt-2 font-mono text-xs text-slate-500">
          useT() 결과: &quot;{t('checkout.cta', { planName })}&quot;
        </p>
      </div>
    </div>
  );
}

export function App() {
  const [project, setProject] = useState('my-saas');
  const [env, setEnv] = useState<EnvironmentName>('prod');
  const [publishableKey, setPublishableKey] = useState('pk_live_demo');
  const [locale, setLocale] = useState<'ko' | 'en'>('ko');
  const [applyMode, setApplyMode] = useState<ApplyMode>('immediate');
  const [planName, setPlanName] = useState('프로');
  const [userName, setUserName] = useState('민수');

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <header className="space-y-1">
        <h1 className="text-xl font-bold text-white">LingoPulse SDK 실시간 OTA 체험 앱</h1>
        <p className="text-xs text-slate-400">
          대시보드(`127.0.0.1:5173`)에서 문구를 수정·배포한 뒤 아래 `CDN 새로고침`을 누르면
          재배포 없이 새 문구를 가져옵니다. 화면 반영 시점은 캐시와 적용 방식에 따라 달라집니다.
        </p>
      </header>

      <section className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs sm:grid-cols-3">
        <label htmlFor="sdk-project" className="space-y-1">
          <span className="text-slate-400">SDK project (deliveryKey)</span>
          <input
            id="sdk-project"
            value={project}
            onChange={(e) => setProject(e.target.value)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono"
          />
        </label>
        <label className="space-y-1">
          <span className="text-slate-400">Publishable Key (`pk_*`)</span>
          <input
            value={publishableKey}
            onChange={(e) => setPublishableKey(e.target.value)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono"
          />
        </label>
        <label className="space-y-1">
          <span className="text-slate-400">Environment</span>
          <select
            value={env}
            onChange={(e) => setEnv(e.target.value as EnvironmentName)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5"
          >
            <option value="prod">prod</option>
            <option value="staging">staging</option>
            <option value="dev">dev</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-slate-400">Locale</span>
          <select
            value={locale}
            onChange={(e) => setLocale(e.target.value as 'ko' | 'en')}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5"
          >
            <option value="ko">ko (한국어)</option>
            <option value="en">en (English)</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-slate-400">Apply Mode</span>
          <select
            value={applyMode}
            onChange={(e) => setApplyMode(e.target.value as ApplyMode)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5"
          >
            <option value="immediate">immediate (즉시 교체)</option>
            <option value="next-load">next-load (SSR 안전)</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-slate-400">한국어 조사 테스트 (`planName`)</span>
          <div className="flex gap-1">
            {['프로', '팀플랜', '서울', '부산'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setPlanName(preset)}
                className={`flex-1 rounded border py-1 ${
                  planName === preset
                    ? 'border-indigo-500 bg-indigo-500/20 text-indigo-300'
                    : 'border-slate-700 bg-slate-950 text-slate-400'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </label>
      </section>

      <CopyProvider
        key={`${project}:${env}:${publishableKey}:${applyMode}`}
        project={project}
        env={env}
        publishableKey={publishableKey}
        locale={locale}
        namespaces={['common']}
        cdnBaseUrl="/cdn"
        apiBaseUrl=""
        applyMode={applyMode}
        seenSampleRate={1}
        fallback={FALLBACK_MESSAGES}
      >
        <DemoStorefront planName={planName} userName={userName} />
      </CopyProvider>

      <div className="flex items-center justify-end gap-2 text-xs text-slate-500">
        <span>사용자 이름 테스트:</span>
        <input
          value={userName}
          onChange={(e) => setUserName(e.target.value)}
          className="w-24 rounded border border-slate-800 bg-slate-900 px-2 py-1 text-slate-200"
        />
      </div>
    </div>
  );
}
