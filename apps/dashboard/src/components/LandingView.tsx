import { useState } from 'react';
import {
  getLocaleDirection,
  getLocaleFallbackChain,
  interpolate,
  runTranslationQa,
} from '@lingopulse/core';
import { useT } from '@lingopulse/react';
import { FreeJsonQaTool } from './FreeJsonQaTool';
import type { LegalDocKind } from './LegalView';
import { formatQaFinding } from '../lib/dashboardMessages';
import { useCopySnippet } from '../lib/useCopySnippet';
import type { LandingKey } from '../lib/landingMessages';
import type { UiLocale } from '../lib/uiLocale';
import { Badge, Button, Card, Input, ThemeToggle, UiLocaleSelect } from './ui';

const PLURAL_SAMPLES = {
  'en-US': '{count|=0:No active seats/one:1 active seat/other:# active seats}',
  'zh-TW': '{count|=0:沒有使用中的席次/other:# 個使用中的席次}',
  'pt-BR': '{count|=0:Nenhuma licença ativa/one:1 licença ativa/other:# licenças ativas}',
  'ar-SA': '{count|zero:لا يوجد أعضاء/one:عضو واحد نشط/two:عضوان نشطان/few:# أعضاء نشطين/other:# عضو نشط}',
};
type SampleLocale = keyof typeof PLURAL_SAMPLES;
const SAMPLE_LOCALES = Object.keys(PLURAL_SAMPLES) as SampleLocale[];

interface LandingViewProps {
  locale: UiLocale;
  onSwitchLocale: (next: UiLocale) => void;
  onStartAuth: () => void;
  onOpenLegal: (kind: LegalDocKind) => void;
}

export function LandingView({
  locale,
  onSwitchLocale,
  onStartAuth,
  onOpenLegal,
}: LandingViewProps) {
  const { t: translate } = useT('landing');
  const t: (key: LandingKey, values?: Record<string, string | number>) => string = translate;

  const [playgroundTab, setPlaygroundTab] = useState<'josa' | 'global'>(
    locale === 'ko' ? 'josa' : 'global'
  );
  const [sampleWord, setSampleWord] = useState('프로');
  const [sampleTemplate, setSampleTemplate] = useState(
    '{planName}{planName|으로/로} 지금 시작하기'
  );
  const [sampleCount, setSampleCount] = useState<number>(1);
  const [sampleGlobalLocale, setSampleGlobalLocale] = useState<SampleLocale>('en-US');
  const [heroWord, setHeroWord] = useState<string>('프로');
  const [heroRelease, setHeroRelease] = useState<'v12' | 'v11'>('v12');
  const [sdkTab, setSdkTab] = useState<'react' | 'i18next'>('react');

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
    PLURAL_SAMPLES[sampleGlobalLocale],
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
      project="YOUR_DELIVERY_KEY"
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
    project: 'YOUR_DELIVERY_KEY',
    publishableKey: 'pk_live_xxxx',
  }))
  .init({ lng: 'ko', fallbackLng: 'ko', ns: ['common'] });`;

  const activeSnippet = sdkTab === 'react' ? reactSnippet : i18nextSnippet;

  const { copy, status } = useCopySnippet(activeSnippet);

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
            <Badge tone="brand">{t('nav.beta')}</Badge>
          </div>

          <nav
            aria-label={t('nav.primary')}
            className="hidden items-center gap-5 text-xs font-medium text-ink-muted lg:flex"
          >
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

          <div className="flex flex-wrap items-center gap-2">
            <UiLocaleSelect value={locale} onChange={onSwitchLocale} />
            <ThemeToggle locale={locale} />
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
                  {t('hero.ctaTool')}
                </a>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[11px] text-ink-faint">
                <span>✓ {t('hero.trustSeats')}</span>
                <span>✓ {t('hero.trustOss')}</span>
                <span>✓ {t('hero.trustCard')}</span>
              </div>
            </div>

            {/* Right: Instant Visual Proof — Before/After Josa + OTA Rollback + DOM Overflow Slack */}
            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-xl">
                {/* Window Chrome */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-elevated/80 px-4 py-2.5">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
                    <span className="ml-2 font-mono text-[11px] text-ink-muted">
                      {t('demo.preview')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge tone={heroRelease === 'v12' ? 'success' : 'warning'}>
                      {heroRelease} {t('demo.active')}
                    </Badge>
                    <button
                      type="button"
                      onClick={() => setHeroRelease((v) => (v === 'v12' ? 'v11' : 'v12'))}
                      className="cursor-pointer rounded-md border border-line-strong bg-surface px-2 py-0.5 font-mono text-[10px] font-medium text-ink transition-colors hover:border-brand/60 hover:text-brand"
                    >
                      {t(heroRelease === 'v12' ? 'demo.rollback' : 'demo.restore')}
                    </button>
                  </div>
                </div>

                {/* Live Before / After Comparison */}
                <div className="space-y-3.5 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-medium text-ink-muted">
                      {t('demo.try')}
                    </span>
                    <div className="flex items-center gap-1">
                      {['프로', '팀플랜', '서울', '부산'].map((w) => (
                        <button
                          key={w}
                          lang="ko"
                          aria-pressed={heroWord === w}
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
                        <span>{t('demo.fixed')}</span>
                      </div>
                      <div lang="ko" className="mt-2 text-sm font-medium text-ink-muted">
                        {heroBrokenCopy}
                      </div>
                      <div className="mt-1.5 font-mono text-[10px] text-ink-faint">
                        {`"{planName}으로..."`}
                      </div>
                    </div>

                    <div className="rounded-xl border border-success/40 bg-emerald-500/8 p-3">
                      <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-success">
                        <span>✓ LingoPulse OTA</span>
                      </div>
                      <div lang="ko" className="mt-2 text-sm font-bold text-ink">{heroFixedCopy}</div>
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
                      {t('demo.alert')}
                    </span>
                  </div>

                  {/* Mini A/B Winner Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-[11px]">
                    <div className="flex items-center gap-2">
                      <Badge tone="brand">A/B Z-TEST</Badge>
                      <span className="text-ink-muted">
                        {t('demo.variant')} <strong className="font-mono text-success">+18.4% CTR</strong>{' '}
                        <span className="font-mono text-ink-faint">(p=0.012)</span>
                      </span>
                    </div>
                    <span className="font-mono text-[10px] font-medium text-brand">
                      {t('demo.promote')}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Trust Metrics Strip */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { metric: t('metric.aiVal'), label: t('metric.ai') },
              { metric: t('metric.rollbackVal'), label: t('metric.rollback') },
              { metric: t('metric.seatsVal'), label: t('metric.seats') },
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
          <section id="playground" className="scroll-mt-24 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card as="div" className="flex flex-col justify-between lg:col-span-6">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge tone="brand">{t('playground.badge')}</Badge>
                  <div className="inline-flex rounded-lg border border-line bg-elevated p-0.5 text-[11px]">
                    <button
                      type="button"
                      aria-pressed={playgroundTab === 'josa'}
                      onClick={() => setPlaygroundTab('josa')}
                      className={`cursor-pointer rounded-md px-2 py-0.5 font-medium transition-colors ${
                        playgroundTab === 'josa'
                          ? 'bg-surface text-ink shadow-xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {t('playground.josa')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={playgroundTab === 'global'}
                      onClick={() => setPlaygroundTab('global')}
                      className={`cursor-pointer rounded-md px-2 py-0.5 font-medium transition-colors ${
                        playgroundTab === 'global'
                          ? 'bg-surface text-ink shadow-xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {t('playground.global')}
                    </button>
                  </div>
                </div>
                <h2 className="mt-3 text-lg font-bold tracking-tight">
                  {playgroundTab === 'josa'
                    ? t('playground.title')
                    : t('playground.globalTitle')}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  {playgroundTab === 'josa'
                    ? t('playground.desc')
                    : t('playground.globalDesc')}
                </p>

                {playgroundTab === 'josa' ? (
                  <>
                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="playground-plan-name"
                          className="mb-1 block text-xs font-medium text-ink-muted"
                        >
                          {t('playground.variable')}
                        </label>
                        <Input
                          id="playground-plan-name"
                          value={sampleWord}
                          onChange={(e) => setSampleWord(e.target.value)}
                          placeholder="프로 / 팀플랜 / 서울 / 부산"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="playground-template"
                          className="mb-1 block text-xs font-medium text-ink-muted"
                        >
                          {t('playground.template')}
                        </label>
                        <Input
                          id="playground-template"
                          value={sampleTemplate}
                          onChange={(e) => setSampleTemplate(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {['프로', '팀플랜', '서울', '부산'].map((preset) => (
                        <button
                          key={preset}
                          lang="ko"
                          type="button"
                          aria-pressed={sampleWord === preset}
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
                      {SAMPLE_LOCALES.map((loc) => (
                        <button
                          key={loc}
                          type="button"
                          aria-pressed={sampleGlobalLocale === loc}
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
                        <span>{t('playground.count')}</span>
                        {[0, 1, 2, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            aria-pressed={sampleCount === n}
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
                    <span>{t('playground.output')}</span>
                    <span className="font-mono">checkout.cta</span>
                  </div>
                  <div lang="ko" className="text-lg font-semibold text-ink">{liveRendered}</div>
                  {liveQa.length === 0 ? (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-success">
                      <span>✓</span>
                      <span>
                        {t('playground.pass')}
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {liveQa.map((f, i) => (
                        <div key={i} className={f.severity === 'error' ? 'text-xs text-danger' : 'text-xs text-warning'}>
                          {t(f.severity === 'error' ? 'playground.block' : 'playground.warning')} · {formatQaFinding(f, locale)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-5 space-y-2.5 rounded-xl border border-line bg-canvas p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-faint">
                    <span className="font-mono">{t('playground.fallback')} · {globalChain}</span>
                    <Badge tone={globalDir === 'rtl' ? 'warning' : 'success'}>
                      dir=&quot;{globalDir}&quot;
                    </Badge>
                  </div>
                  <div
                    lang={sampleGlobalLocale}
                    dir={globalDir}
                    className="text-lg font-semibold text-ink"
                  >
                    {globalPluralRendered}
                  </div>
                  <div className="text-[11px] text-ink-muted">
                    {t('playground.native')}
                  </div>
                </div>
              )}
            </Card>

            {/* Dark Code Surface (Stripe / Resend signature) */}
            <div className="lp-code-surface flex min-w-0 flex-col justify-between rounded-xl p-5 lg:col-span-6">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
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
                    onClick={copy}
                    className="cursor-pointer rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-white/10"
                  >
                    {t('playground.copy')}
                  </button>
                </div>
                <p role="status" className="text-xs text-zinc-200 [&:not(:empty)]:mt-2">
                  {status && t(`playground.${status}`)}
                </p>
                <pre role="region" tabIndex={0} aria-label={sdkTab === 'react' ? 'App.tsx' : 'i18n.ts'} className="mt-4 overflow-x-auto font-mono text-xs leading-relaxed text-zinc-200">
                  <code>{activeSnippet}</code>
                </pre>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 text-[11px] text-zinc-400">
                <span>Cloudflare R2 Edge CDN · ETag 304</span>
                <span>{t('playground.dependencies')}</span>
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
                  badge: t('features.otaBadge'),
                  tone: 'brand' as const,
                  title: t('features.otaTitle'),
                  desc: t('features.otaBody'),
                },
                {
                  badge: t('features.qaBadge'),
                  tone: 'warning' as const,
                  title: t('features.qaTitle'),
                  desc: t('features.qaBody'),
                },
                {
                  badge: t('features.abBadge'),
                  tone: 'success' as const,
                  title: t('features.abTitle'),
                  desc: t('features.abBody'),
                },
              ].map((item) => (
                <Card as="article" key={item.badge} className="flex flex-col justify-between">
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
            <Card as="div">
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
                    aria-pressed={sdkTab === 'react'}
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
                    aria-pressed={sdkTab === 'i18next'}
                    onClick={() => setSdkTab('i18next')}
                    className={`cursor-pointer rounded-md px-3 py-1.5 font-medium transition ${
                      sdkTab === 'i18next'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {t('quickstart.existing')}
                  </button>
                </div>
              </div>
              <pre
                role="region"
                tabIndex={0}
                aria-label={t('quickstart.title')}
                className="lp-code-surface mt-5 overflow-x-auto rounded-xl p-5 font-mono text-xs leading-relaxed"
              >
                <code>{activeSnippet}</code>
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
                  desc: t('pricing.freeDesc'),
                  features: [t('pricing.freeSeats'), t('pricing.freeOta'), t('pricing.freeQA')],
                },
                {
                  name: 'Pro',
                  price: t('pricing.monthly', { amount: 19 }),
                  desc: t('pricing.proDesc'),
                  highlight: true,
                  features: [t('pricing.proSeats'), t('pricing.proEdit'), t('pricing.proAI')],
                },
                {
                  name: 'Growth',
                  price: t('pricing.monthly', { amount: 49 }),
                  desc: t('pricing.growthDesc'),
                  features: [t('pricing.growthPro'), t('pricing.growthAB'), t('pricing.growthSupport')],
                },
              ].map((plan) => (
                <Card
                  as="article"
                  key={plan.name}
                  tone={plan.highlight ? 'brand' : 'default'}
                  className="flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-brand">{plan.name}</span>
                      {plan.highlight && (
                        <Badge tone="brand">{t('pricing.popular')}</Badge>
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
                    {t('pricing.start', { plan: plan.name })}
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
            LingoPulse · Cloudflare Workers, R2 Edge CDN &amp; Neon PostgreSQL ·{' '}
            <code className="font-mono text-ink-muted">@lingopulse/react</code>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => onOpenLegal('privacy')}
              className="cursor-pointer transition-colors hover:text-ink"
            >
              {t('footer.privacy')}
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal('terms')}
              className="cursor-pointer transition-colors hover:text-ink"
            >
              {t('footer.terms')}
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
              {t('footer.contact')}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
