import { useEffect, useState } from 'react';
import {
  getLocaleDirection,
  getLocaleFallbackChain,
  interpolate,
  runTranslationQa,
  type FallbackTree,
} from '@lingopulse/core';
import { CopyProvider, useT } from '@lingopulse/react';
import { FreeJsonQaTool } from './FreeJsonQaTool';
import type { LegalDocKind } from './LegalView';
import type { UiLocale } from '../lib/uiLocale';
import { Badge, Button, Card, Input, ThemeToggle } from './ui';

interface LandingViewProps {
  locale: UiLocale;
  onSwitchLocale: (next: UiLocale) => void;
  onStartAuth: () => void;
  onOpenLegal: (kind: LegalDocKind) => void;
}

type LandingLocale = UiLocale;

/**
 * Self-dogfooding fallback tree powered by `@lingopulse/react` `<CopyProvider>` + `useT()`.
 * Using a local no-op fetch keeps the marketing page 100% network-error-free while running
 * the exact same React SDK runtime that customers install.
 */
const LANDING_COPY: FallbackTree = {
  ko: {
    landing: {
      'nav.playground': '라이브 체험',
      'nav.jsonQa': '무료 JSON QA',
      'nav.features': '기능 (A·B·C)',
      'nav.quickstart': '5분 연동',
      'nav.pricing': '요금제',
      'nav.cta': '무료로 시작하기',
      'hero.status': 'Edge CDN 가동 중 · Powered by @lingopulse/react',
      'hero.titleLine1': '배포 없이 문구를 바꾸고,',
      'hero.titleLine2': '화면 깨짐을 막고, 전환율을 실험하세요.',
      'hero.subtitle':
        '오타 하나 고치려고 빌드·배포하지 마세요. LingoPulse SDK 한 줄로 실시간 OTA 번역 배포, 변수·한국어 조사·DOM 잘림 자동 QA, 카피 A/B 테스트까지 인원 제한 없이 시작할 수 있습니다.',
      'hero.ctaPrimary': 'Google / 이메일로 무료 시작 →',
      'hero.ctaSecondary': '5분 설치 코드 보기',
      'metric.ai': '런타임 AI 호출 (정적 CDN)',
      'metric.rollback': 'Immutable 포인터 롤백',
      'metric.seats': '팀원 시트 과금 $0',
      'metric.node': 'ESM + CJS 듀얼 SDK',
      'playground.title': '한국어 조사 자동 처리 & 실시간 QA 체험',
      'playground.desc':
        '해외 i18n 툴(Lokalise · Crowdin)에 없는 한국어 조사 엔진과 변수 누락 차단을 브라우저에서 바로 테스트해 보세요.',
      'features.eyebrow': 'Unified Workflow',
      'features.title': '번역 배포부터 전환율 실험까지 하나의 파이프라인',
      'features.subtitle':
        '도구 3개를 따로 붙일 필요 없이 SDK 한 줄로 A → B → C 루프를 닫습니다.',
      'quickstart.eyebrow': '5-Minute Setup',
      'quickstart.title': '기존 프로젝트에 5분 만에 연동',
      'quickstart.subtitle':
        '신규 앱은 @lingopulse/react, 이미 i18next를 사용 중이라면 어댑터 3줄만 추가하세요.',
      'pricing.eyebrow': 'Transparent Pricing',
      'pricing.title': '인원 수 제한 없는 투명한 요금제',
      'pricing.subtitle':
        '개발자·PM·마케터·디자이너 몇 명이 들어와도 시트 과금이 없습니다.',
      'pricing.earlyAccess':
        'Early Access 베타 기간 동안 모든 핵심 기능을 무료로 이용하실 수 있습니다 (카드 등록 불필요).',
    },
  },
  en: {
    landing: {
      'nav.playground': 'Playground',
      'nav.jsonQa': 'Free JSON QA',
      'nav.features': 'A·B·C Loop',
      'nav.quickstart': '5-Min Setup',
      'nav.pricing': 'Pricing',
      'nav.cta': 'Start Free',
      'hero.status': 'Edge CDN Live · Powered by @lingopulse/react',
      'hero.titleLine1': 'Ship copy changes in 1s,',
      'hero.titleLine2': 'catch UI breaks, and A/B test copy.',
      'hero.subtitle':
        'Stop redeploying your app to fix a single typo. One SDK line gives you Cloudflare R2 OTA delivery, automated placeholder & DOM overflow QA, and copy A/B testing with unlimited seats.',
      'hero.ctaPrimary': 'Start Free with Google / Email →',
      'hero.ctaSecondary': 'View 5-Min Quickstart',
      'metric.ai': 'Runtime AI Calls (Static CDN)',
      'metric.rollback': 'Immutable Pointer Rollback',
      'metric.seats': 'Team Seat Tax ($0)',
      'metric.node': 'ESM + CJS Dual SDK',
      'playground.title': 'Live Korean Particle & Rule QA Playground',
      'playground.desc':
        'Test our zero-cost placeholder validator and Korean particle engine ({planName|으로/로}) right in the browser.',
      'features.eyebrow': 'Unified Workflow',
      'features.title': 'One Pipeline from Copy Delivery to Conversion Lift',
      'features.subtitle':
        'Close the A → B → C loop with a single lightweight SDK instead of stitching 3 separate SaaS tools.',
      'quickstart.eyebrow': '5-Minute Setup',
      'quickstart.title': 'Drop into Any React or i18next App in 5 Minutes',
      'quickstart.subtitle':
        'Use @lingopulse/react for new apps, or add 3 lines with @lingopulse/i18next-adapter to existing projects.',
      'pricing.eyebrow': 'Transparent Pricing',
      'pricing.title': 'Simple Pricing with Unlimited Seats',
      'pricing.subtitle':
        'Invite engineers, PMs, designers, and marketers with zero per-seat surcharges.',
      'pricing.earlyAccess':
        'All core features are free during Early Access — no credit card required.',
    },
  },
};

const offlineNoopFetch: typeof fetch = async () =>
  new Response(null, { status: 304 });

export function LandingView({
  locale,
  onSwitchLocale,
  onStartAuth,
  onOpenLegal,
}: LandingViewProps) {
  return (
    <CopyProvider
      project="lingopulse-landing"
      publishableKey="pk_live_dogfood"
      locale={locale}
      defaultLocale="en"
      namespaces={['landing']}
      fallback={LANDING_COPY}
      seenSampleRate={0}
      fetchImpl={offlineNoopFetch}
    >
      <LandingContent
        locale={locale}
        onSwitchLocale={onSwitchLocale}
        onStartAuth={onStartAuth}
        onOpenLegal={onOpenLegal}
      />
    </CopyProvider>
  );
}

interface LandingContentProps {
  locale: LandingLocale;
  onSwitchLocale: (next: LandingLocale) => void;
  onStartAuth: () => void;
  onOpenLegal: (kind: LegalDocKind) => void;
}

/**
 * High-converting Developer-Grade SaaS Landing Page (Linear / Resend / Stripe aesthetic).
 * Self-dogfoods `@lingopulse/react` for instant KO/EN switching and uses strict semantic tokens.
 */
function LandingContent({
  locale,
  onSwitchLocale,
  onStartAuth,
  onOpenLegal,
}: LandingContentProps) {
  const { t } = useT('landing');
  const isKo = locale === 'ko';

  const [playgroundTab, setPlaygroundTab] = useState<'josa' | 'global'>(
    isKo ? 'josa' : 'global'
  );
  const [sampleWord, setSampleWord] = useState('프로');
  const [sampleTemplate, setSampleTemplate] = useState(
    '{planName}{planName|으로/로} 지금 시작하기'
  );
  const [sampleCount, setSampleCount] = useState<number>(1);
  const [sampleGlobalLocale, setSampleGlobalLocale] = useState<string>('en-US');
  const [heroWord, setHeroWord] = useState<string>('프로');
  const [heroRelease, setHeroRelease] = useState<'v12' | 'v11'>('v12');
  const [sdkTab, setSdkTab] = useState<'react' | 'i18next'>('react');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const heroBrokenCopy = `${heroWord}으로 지금 시작하기`;
  const heroFixedCopy = interpolate(
    heroRelease === 'v12'
      ? '{w}{w|으로/로} 지금 시작하기'
      : '{w}{w|으로/로} 무료 체험하기',
    { w: heroWord },
    'ko'
  );

  const liveRendered = interpolate(sampleTemplate, { planName: sampleWord }, 'ko');
  const globalPluralRendered = interpolate(
    sampleGlobalLocale.startsWith('ar')
      ? '{count|zero:لا يوجد أعضاء/one:عضو واحد نشط/two:عضوان نشطان/few:# أعضاء نشطين/other:# عضو نشط}'
      : '{count|=0:No active seats/one:1 active seat/other:# active seats}',
    { count: sampleCount },
    sampleGlobalLocale
  );
  const globalChain = getLocaleFallbackChain(sampleGlobalLocale, 'en').join(' → ');
  const globalDir = getLocaleDirection(sampleGlobalLocale);
  const liveQa = runTranslationQa({
    sourceText: 'Start with {planName} now',
    targetText: sampleTemplate,
    targetLocale: 'ko',
    expectedPlaceholders: ['planName'],
  });

  const reactSnippet = `npm install @lingopulse/react

import { CopyProvider, T } from '@lingopulse/react';

export function App() {
  return (
    <CopyProvider
      project="my-saas"
      publishableKey="pk_live_xxxx"
      locale="ko"
      fallback={{ ko: { common: { 'checkout.cta': '${sampleTemplate}' } } }}
    >
      <button>
        <T id="checkout.cta" values={{ planName: '${sampleWord}' }} trackClick checkOverflow />
      </button>
    </CopyProvider>
  );
}`;

  const i18nextSnippet = `npm install @lingopulse/i18next-adapter

import i18next from 'i18next';
import { createLingoPulseBackend } from '@lingopulse/i18next-adapter';

i18next
  .use(createLingoPulseBackend({
    project: 'my-saas',
    publishableKey: 'pk_live_xxxx',
  }))
  .init({ lng: 'ko', fallbackLng: 'ko', ns: ['common'] });`;

  const activeSnippet = sdkTab === 'react' ? reactSnippet : i18nextSnippet;

  function handleCopy() {
    void navigator.clipboard?.writeText(activeSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Top Glass Header */}
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand text-xs font-bold text-white shadow-sm">
              LP
            </div>
            <span className="text-base font-bold tracking-tight text-ink">LingoPulse</span>
            <Badge tone="brand">v0.1 Beta</Badge>
          </div>

          <nav className="hidden items-center gap-5 text-xs font-medium text-ink-muted lg:flex">
            <a href="#playground" className="transition-colors hover:text-ink">
              {t('nav.playground')}
            </a>
            <a href="#json-qa" className="transition-colors hover:text-ink">
              {t('nav.jsonQa')}
            </a>
            <a href="#features" className="transition-colors hover:text-ink">
              {t('nav.features')}
            </a>
            <a href="#quickstart" className="transition-colors hover:text-ink">
              {t('nav.quickstart')}
            </a>
            <a href="#pricing" className="transition-colors hover:text-ink">
              {t('nav.pricing')}
            </a>
          </nav>

          <div className="flex items-center gap-2">
            {/* Self-dogfooded KO / EN switcher */}
            <div
              role="group"
              aria-label="Language"
              className="inline-flex items-center rounded-lg border border-line bg-elevated p-0.5 text-[11px] font-medium"
            >
              {(['ko', 'en'] as const).map((loc) => (
                <button
                  key={loc}
                  type="button"
                  aria-pressed={locale === loc}
                  onClick={() => onSwitchLocale(loc)}
                  className={`cursor-pointer rounded-md px-2 py-1 uppercase transition-colors ${
                    locale === loc
                      ? 'bg-surface font-semibold text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {loc}
                </button>
              ))}
            </div>
            <ThemeToggle />
            <Button size="sm" onClick={onStartAuth}>
              {t('nav.cta')}
            </Button>
          </div>
        </div>
      </header>

      <main className="lp-hero-glow">
        <div className="mx-auto max-w-6xl space-y-16 px-6 py-10 md:py-14">
          {/* Split Stop-the-Scroll Hero Section (Fits cleanly above the fold on 1280x800) */}
          <section className="grid items-center gap-8 lg:grid-cols-12 lg:gap-10">
            {/* Left: Crisp Messaging & CTAs */}
            <div className="lg:col-span-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-line-strong bg-surface/90 px-3.5 py-1 text-xs font-medium text-ink-muted shadow-xs">
                <span className="h-1.5 w-1.5 rounded-full bg-success" />
                {t('hero.status')}
              </div>

              <h1 className="mt-5 text-3xl font-bold tracking-tight text-ink sm:text-[2.65rem] sm:leading-[1.15]">
                {t('hero.titleLine1')}
                <br />
                <span className="bg-gradient-to-r from-brand to-indigo-400 bg-clip-text text-transparent">
                  {t('hero.titleLine2')}
                </span>
              </h1>

              <p className="mt-4 max-w-xl text-sm leading-relaxed text-ink-muted sm:text-base">
                {t('hero.subtitle')}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Button size="md" className="px-6 py-2.5 shadow-md" onClick={onStartAuth}>
                  {t('hero.ctaPrimary')}
                </Button>
                <a
                  href="#json-qa"
                  className="inline-flex items-center justify-center rounded-lg border border-line-strong bg-surface px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-elevated"
                >
                  {isKo ? '무료 JSON QA 검사기 ↓' : 'Free JSON QA Tool ↓'}
                </a>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[11px] text-ink-faint">
                <span>✓ {isKo ? '팀원 시트 과금 $0' : '$0 seat tax'}</span>
                <span>✓ {isKo ? 'MIT 오픈소스 SDK' : 'MIT OSS SDK'}</span>
                <span>✓ {isKo ? '카드 등록 불필요' : 'No card required'}</span>
              </div>
            </div>

            {/* Right: Instant Visual Proof — Before/After Josa + 1s OTA Rollback + DOM Overflow Slack */}
            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-xl">
                {/* Window Chrome */}
                <div className="flex items-center justify-between border-b border-line bg-elevated/80 px-4 py-2.5">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
                    <span className="ml-2 font-mono text-[11px] text-ink-muted">
                      lingopulse · edge-cdn (prod)
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge tone={heroRelease === 'v12' ? 'success' : 'warning'}>
                      {heroRelease} LIVE
                    </Badge>
                    <button
                      type="button"
                      onClick={() => setHeroRelease((v) => (v === 'v12' ? 'v11' : 'v12'))}
                      className="cursor-pointer rounded-md border border-line-strong bg-surface px-2 py-0.5 font-mono text-[10px] font-medium text-ink transition-colors hover:border-brand/60 hover:text-brand"
                    >
                      {heroRelease === 'v12'
                        ? isKo
                          ? '⏪ v11 1초 롤백'
                          : '⏪ Rollback v11'
                        : isKo
                          ? '↻ v12 복원'
                          : '↻ Restore v12'}
                    </button>
                  </div>
                </div>

                {/* Live Before / After Comparison */}
                <div className="space-y-3.5 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-medium text-ink-muted">
                      {isKo ? '변수 바꿔보기 (planName):' : 'Try live variable (planName):'}
                    </span>
                    <div className="flex items-center gap-1">
                      {['프로', '팀플랜', '서울', '부산'].map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => setHeroWord(w)}
                          className={`cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                            heroWord === w
                              ? 'border-brand/50 bg-brand-soft font-semibold text-brand'
                              : 'border-line bg-elevated text-ink-muted hover:text-ink'
                          }`}
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div className="rounded-xl border border-danger/30 bg-rose-500/5 p-3">
                      <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-danger">
                        <span>✕ {isKo ? '기존 i18n (조사 깨짐)' : 'Legacy i18n'}</span>
                        <span className="font-mono">BUG</span>
                      </div>
                      <div className="mt-2 text-sm font-medium text-ink-muted line-through decoration-danger/70">
                        {heroBrokenCopy}
                      </div>
                      <div className="mt-1.5 font-mono text-[10px] text-ink-faint">
                        {`"{planName}으로..."`}
                      </div>
                    </div>

                    <div className="rounded-xl border border-success/40 bg-emerald-500/8 p-3">
                      <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-success">
                        <span>✓ LingoPulse OTA</span>
                        <span className="font-mono">18ms</span>
                      </div>
                      <div className="mt-2 text-sm font-bold text-ink">{heroFixedCopy}</div>
                      <div className="mt-1.5 font-mono text-[10px] text-success">
                        {`{planName}{planName|으로/로}`}
                      </div>
                    </div>
                  </div>

                  {/* Live QA + Slack Telemetry Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/35 bg-amber-500/8 px-3.5 py-2.5 text-[11px]">
                    <div className="flex items-center gap-2">
                      <Badge tone="warning">DOM QA</Badge>
                      <span className="font-mono text-ink">
                        checkout.cta (de){' '}
                        <span className="font-semibold text-warning">142px &gt; 96px</span>
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-ink-muted">
                      {isKo ? 'Slack 알림 발송됨 ✓' : 'Slack alerted ✓'}
                    </span>
                  </div>

                  {/* Mini A/B Winner Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-[11px]">
                    <div className="flex items-center gap-2">
                      <Badge tone="brand">A/B Z-TEST</Badge>
                      <span className="text-ink-muted">
                        Variant B <strong className="font-mono text-success">+18.4% CTR</strong>{' '}
                        <span className="font-mono text-ink-faint">(p=0.012)</span>
                      </span>
                    </div>
                    <span className="font-mono text-[10px] font-medium text-brand">
                      {isKo ? '1클릭 승격 준비됨' : 'Ready to promote'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Trust Metrics Strip */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { metric: isKo ? '0회' : '0 calls', label: t('metric.ai') },
              { metric: isKo ? '1초' : '1s', label: t('metric.rollback') },
              { metric: isKo ? '무제한' : 'Unlimited', label: t('metric.seats') },
              { metric: 'Node 18+', label: t('metric.node') },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl border border-line bg-surface px-4 py-3.5 text-center"
              >
                <div className="font-mono text-lg font-bold tracking-tight text-ink">
                  {stat.metric}
                </div>
                <div className="mt-1 text-xs text-ink-muted">{stat.label}</div>
              </div>
            ))}
          </section>

          {/* Proof-Through-Code Split Playground */}
          <section id="playground" className="scroll-mt-24 grid gap-6 lg:grid-cols-12">
            <Card className="flex flex-col justify-between lg:col-span-6">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge tone="brand">LIVE PLAYGROUND</Badge>
                  <div className="inline-flex rounded-lg border border-line bg-elevated p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setPlaygroundTab('josa')}
                      className={`cursor-pointer rounded-md px-2 py-0.5 font-medium transition-colors ${
                        playgroundTab === 'josa'
                          ? 'bg-surface text-ink shadow-xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {isKo ? '한국어 조사 & QA' : 'Korean Josa & QA'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlaygroundTab('global')}
                      className={`cursor-pointer rounded-md px-2 py-0.5 font-medium transition-colors ${
                        playgroundTab === 'global'
                          ? 'bg-surface text-ink shadow-xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {isKo ? '글로벌 복수형 · RTL' : 'Global Plurals · RTL'}
                    </button>
                  </div>
                </div>
                <h2 className="mt-3 text-lg font-bold tracking-tight">
                  {playgroundTab === 'josa'
                    ? t('playground.title')
                    : isKo
                      ? '전 세계 지역 폴백 · Intl.PluralRules · RTL 체험'
                      : 'Global BCP 47 Fallback · Intl.PluralRules · RTL'}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  {playgroundTab === 'josa'
                    ? t('playground.desc')
                    : isKo
                      ? '외부 라이브러리 0개로 영어/유럽어/아랍어 복수형, 지역 코드 폴백(zh-TW → zh-Hant), RTL 방향을 자동 처리합니다.'
                      : 'Zero-dependency CLDR pluralization, BCP 47 regional fallback chains (zh-TW → zh-Hant), and automatic RTL detection.'}
                </p>

                {playgroundTab === 'josa' ? (
                  <>
                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-muted">
                          {isKo ? '변수 값 (planName)' : 'Variable value (planName)'}
                        </label>
                        <Input
                          value={sampleWord}
                          onChange={(e) => setSampleWord(e.target.value)}
                          placeholder="프로 / 팀플랜 / 서울 / 부산"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-muted">
                          {isKo ? '문구 템플릿 (수정 가능)' : 'Template (editable)'}
                        </label>
                        <Input
                          value={sampleTemplate}
                          onChange={(e) => setSampleTemplate(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {['프로', '팀플랜', '서울', '부산'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setSampleWord(preset)}
                          className={`cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                            sampleWord === preset
                              ? 'border-brand/50 bg-brand-soft text-brand'
                              : 'border-line bg-elevated text-ink-muted hover:text-ink'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="mt-5 flex flex-wrap items-center gap-2">
                      {['en-US', 'zh-TW', 'pt-BR', 'ar-SA'].map((loc) => (
                        <button
                          key={loc}
                          type="button"
                          onClick={() => setSampleGlobalLocale(loc)}
                          className={`cursor-pointer rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                            sampleGlobalLocale === loc
                              ? 'border-brand/50 bg-brand-soft text-brand'
                              : 'border-line bg-elevated text-ink-muted hover:text-ink'
                          }`}
                        >
                          {loc}
                        </button>
                      ))}
                      <div className="ml-auto flex items-center gap-1.5 text-xs text-ink-muted">
                        <span>count:</span>
                        {[0, 1, 2, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setSampleCount(n)}
                            className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] ${
                              sampleCount === n
                                ? 'border-brand/50 bg-brand-soft text-brand'
                                : 'border-line bg-elevated text-ink-muted'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {playgroundTab === 'josa' ? (
                <div className="mt-5 space-y-2.5 rounded-xl border border-line bg-canvas p-4">
                  <div className="flex items-center justify-between text-[11px] text-ink-faint">
                    <span>{isKo ? '실시간 렌더링 결과' : 'Live rendered output'}</span>
                    <span className="font-mono">checkout.cta</span>
                  </div>
                  <div className="text-lg font-semibold text-ink">{liveRendered}</div>
                  {liveQa.length === 0 ? (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-success">
                      <span>✓</span>
                      <span>
                        {isKo
                          ? '배포 QA 통과 — 필수 변수 & 한국어 조사 규칙 정상'
                          : 'Release QA passed — placeholders & Korean particle rules OK'}
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {liveQa.map((f, i) => (
                        <div key={i} className="text-xs text-danger">
                          ✕ {isKo ? '배포 차단' : 'Blocked'}: {f.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-5 space-y-2.5 rounded-xl border border-line bg-canvas p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-faint">
                    <span className="font-mono">Fallback: {globalChain}</span>
                    <Badge tone={globalDir === 'rtl' ? 'warning' : 'success'}>
                      dir=&quot;{globalDir}&quot;
                    </Badge>
                  </div>
                  <div
                    dir={globalDir}
                    className="text-lg font-semibold text-ink"
                  >
                    {globalPluralRendered}
                  </div>
                  <div className="text-[11px] text-ink-muted">
                    {isKo
                      ? '✓ Intl.PluralRules 네이티브 엔진 (번들 크기 증가 0B)'
                      : '✓ Native Intl.PluralRules engine (0 bytes external dependency)'}
                  </div>
                </div>
              )}
            </Card>

            {/* Dark Code Surface (Stripe / Resend signature) */}
            <div className="lp-code-surface flex flex-col justify-between rounded-xl p-5 lg:col-span-6">
              <div>
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
                    <span className="ml-2 font-mono text-[11px] text-zinc-400">
                      {sdkTab === 'react' ? 'App.tsx' : 'i18n.ts'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="cursor-pointer rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-white/10"
                  >
                    {copied ? (isKo ? '✓ 복사됨' : '✓ Copied') : isKo ? '코드 복사' : 'Copy'}
                  </button>
                </div>
                <pre className="mt-4 overflow-x-auto font-mono text-xs leading-relaxed text-zinc-200">
                  {activeSnippet}
                </pre>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 text-[11px] text-zinc-400">
                <span>Cloudflare R2 Edge CDN · ETag 304</span>
                <span>Zero runtime dependencies</span>
              </div>
            </div>
          </section>

          {/* Free Lead Magnet: Client-side i18next JSON QA Checker */}
          <FreeJsonQaTool locale={locale} onStartAuth={onStartAuth} />

          {/* Value Loop A → B → C */}
          <section id="features" className="scroll-mt-24 space-y-8">
            <div className="text-center">
              <div className="text-xs font-semibold uppercase tracking-wider text-brand">
                {t('features.eyebrow')}
              </div>
              <h2 className="mt-2 text-2xl font-bold tracking-tight">{t('features.title')}</h2>
              <p className="mt-2 text-sm text-ink-muted">{t('features.subtitle')}</p>
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              {[
                {
                  badge: 'PHASE A · OTA DELIVERY',
                  tone: 'brand' as const,
                  title: isKo
                    ? '1초 OTA 배포 & 즉시 롤백'
                    : '1-Second OTA & Instant Rollback',
                  desc: isKo
                    ? 'Immutable JSON 번들을 Cloudflare R2 전 세계 엣지에 배포합니다. 장애가 나도 포인터 1개만 되돌려 1초 내 복구되며, 오프라인 시 앱 내장 fallback으로 안전합니다.'
                    : 'Immutable JSON bundles served globally from Cloudflare R2. Roll back any mistake in 1 second via a single manifest pointer while keeping bundled fallback safety.',
                },
                {
                  badge: 'PHASE B · VISUAL & RULE QA',
                  tone: 'warning' as const,
                  title: isKo
                    ? '자동 QA · 인컨텍스트 편집 · AI 번역'
                    : 'Automated QA · In-Context Edit · AI',
                  desc: isKo
                    ? '변수 누락 시 배포를 자동 차단하고, 실제 유저 브라우저의 DOM 잘림(overflow)을 수집합니다. PM은 라이브 웹 화면을 직접 클릭해 문구를 수정할 수 있습니다.'
                    : 'Block releases with broken placeholders, capture real DOM overflow reports from production, and let PMs edit copy inline on live pages without exposing secret keys.',
                },
                {
                  badge: 'PHASE C · GROWTH A/B',
                  tone: 'success' as const,
                  title: isKo
                    ? '카피 A/B 테스트 & 원클릭 승격'
                    : 'Copy A/B Testing & 1-Click Promote',
                  desc: isKo
                    ? '버튼·결제 헤드라인을 FNV-1a 결정적 버킷팅으로 분배하고, Two-proportion Z-test로 통계적 유의성(p < 0.05)이 확인되면 승자 문구를 클릭 한 번에 반영합니다.'
                    : 'Deterministically bucket users with FNV-1a, run two-proportion Z-test significance checks (p < 0.05), and promote the winning headline with a single click.',
                },
              ].map((item) => (
                <Card key={item.badge} className="flex flex-col justify-between">
                  <div>
                    <Badge tone={item.tone}>{item.badge}</Badge>
                    <h3 className="mt-3 text-base font-bold text-ink">{item.title}</h3>
                    <p className="mt-2 text-xs leading-relaxed text-ink-muted">{item.desc}</p>
                  </div>
                </Card>
              ))}
            </div>
          </section>

          {/* 5-Min Quickstart */}
          <section id="quickstart" className="scroll-mt-24">
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-brand">
                    {t('quickstart.eyebrow')}
                  </div>
                  <h2 className="mt-1 text-xl font-bold tracking-tight">
                    {t('quickstart.title')}
                  </h2>
                  <p className="mt-1 text-xs text-ink-muted">{t('quickstart.subtitle')}</p>
                </div>
                <div className="inline-flex rounded-lg border border-line bg-elevated p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setSdkTab('react')}
                    className={`cursor-pointer rounded-md px-3 py-1.5 font-medium transition ${
                      sdkTab === 'react'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    React / Next.js
                  </button>
                  <button
                    type="button"
                    onClick={() => setSdkTab('i18next')}
                    className={`cursor-pointer rounded-md px-3 py-1.5 font-medium transition ${
                      sdkTab === 'i18next'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {isKo ? '기존 i18next' : 'Existing i18next'}
                  </button>
                </div>
              </div>
              <pre className="lp-code-surface mt-5 overflow-x-auto rounded-xl p-5 font-mono text-xs leading-relaxed">
                {activeSnippet}
              </pre>
            </Card>
          </section>

          {/* Transparent Pricing */}
          <section id="pricing" className="scroll-mt-24 space-y-8">
            <div className="text-center">
              <div className="text-xs font-semibold uppercase tracking-wider text-brand">
                {t('pricing.eyebrow')}
              </div>
              <h2 className="mt-2 text-2xl font-bold tracking-tight">{t('pricing.title')}</h2>
              <p className="mt-2 text-sm text-ink-muted">{t('pricing.subtitle')}</p>
              <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-success/30 bg-success/10 px-4 py-1.5 text-xs font-medium text-success">
                <span>★</span>
                <span>{t('pricing.earlyAccess')}</span>
              </div>
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              {[
                {
                  name: 'Free',
                  price: '$0',
                  desc: isKo ? '인디 해커 & 사이드 프로젝트' : 'Indie hackers & side projects',
                  features: isKo
                    ? [
                        '프로젝트 1개 · 팀원 인원 무제한',
                        'Edge CDN OTA 배포 & 1초 롤백',
                        '0원 규칙 QA (변수·한국어 조사·용어집)',
                      ]
                    : [
                        '1 project · Unlimited team seats',
                        'Edge CDN OTA delivery & 1s rollback',
                        'Zero-cost rule QA (placeholders, josa, glossary)',
                      ],
                },
                {
                  name: 'Pro',
                  price: isKo ? '$19 / 월' : '$19 / mo',
                  desc: isKo ? '글로벌 출시 스타트업 주력' : 'Growing SaaS & global teams',
                  highlight: true,
                  features: isKo
                    ? [
                        '프로젝트 무제한 · 팀원 인원 무제한',
                        '웹 인컨텍스트 라이브 편집 & DOM 잘림 QA',
                        'AI 맥락 일괄 번역 (BYOK 무제한)',
                      ]
                    : [
                        'Unlimited projects · Unlimited seats',
                        'Live in-context web editing & DOM overflow QA',
                        'Context-aware AI batch translation (BYOK unlimited)',
                      ],
                },
                {
                  name: 'Growth',
                  price: isKo ? '$49 / 월' : '$49 / mo',
                  desc: isKo ? '전환율 최적화 그로스 팀' : 'Conversion-focused growth teams',
                  features: isKo
                    ? [
                        'Pro 기능 전체 포함',
                        '카피 A/B 테스트 & Z-test 통계 리포트',
                        '대용량 일별 이벤트 집계 & 우선 지원',
                      ]
                    : [
                        'Everything in Pro',
                        'Copy A/B testing & Z-test significance reports',
                        'High-volume daily telemetry & priority support',
                      ],
                },
              ].map((plan) => (
                <Card
                  key={plan.name}
                  tone={plan.highlight ? 'brand' : 'default'}
                  className="flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-brand">{plan.name}</span>
                      {plan.highlight && (
                        <Badge tone="brand">{isKo ? '추천' : 'Popular'}</Badge>
                      )}
                    </div>
                    <div className="mt-2 text-3xl font-bold tracking-tight text-ink">
                      {plan.price}
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">{plan.desc}</p>
                    <ul className="mt-5 space-y-2.5 text-xs text-ink-muted">
                      {plan.features.map((f) => (
                        <li key={f} className="flex items-start gap-2">
                          <span className="text-success">✓</span>
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <Button
                    variant={plan.highlight ? 'primary' : 'secondary'}
                    className="mt-6 w-full"
                    onClick={onStartAuth}
                  >
                    {isKo ? `${plan.name} 무료 체험 시작` : `Start ${plan.name} Free`}
                  </Button>
                </Card>
              ))}
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t border-line py-8 text-xs text-ink-faint">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6">
          <div>
            LingoPulse · Cloudflare Workers, R2 Edge CDN &amp; Neon PostgreSQL · Self-hosted with{' '}
            <code className="font-mono text-ink-muted">@lingopulse/react</code>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => onOpenLegal('privacy')}
              className="cursor-pointer transition-colors hover:text-ink"
            >
              {isKo ? '개인정보처리방침' : 'Privacy Policy'}
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal('terms')}
              className="cursor-pointer transition-colors hover:text-ink"
            >
              {isKo ? '이용약관' : 'Terms of Service'}
            </button>
            <a
              href="https://github.com/prove-ability/lingopulse"
              target="_blank"
              rel="noreferrer"
              className="transition-colors hover:text-ink"
            >
              GitHub
            </a>
            <a
              href="mailto:prove.ability00@gmail.com"
              className="transition-colors hover:text-ink"
            >
              Contact
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
