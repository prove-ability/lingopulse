import { useState } from 'react';
import { interpolate, runTranslationQa } from '@lingopulse/core';
import { Badge, Button, Card, Input, ThemeToggle } from './ui';

interface LandingViewProps {
  onStartAuth: () => void;
}

/**
 * High-converting Developer-Grade SaaS Landing Page (Linear / Resend / Stripe aesthetic).
 * Built strictly on semantic tokens so both Light and Dark themes look first-class.
 */
export function LandingView({ onStartAuth }: LandingViewProps) {
  const [sampleWord, setSampleWord] = useState('프로');
  const [sampleTemplate, setSampleTemplate] = useState(
    '{planName}{planName|으로/로} 지금 시작하기'
  );
  const [sdkTab, setSdkTab] = useState<'react' | 'i18next'>('react');
  const [copied, setCopied] = useState(false);

  const liveRendered = interpolate(sampleTemplate, { planName: sampleWord });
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
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand text-xs font-bold text-white shadow-sm">
              LP
            </div>
            <span className="text-base font-semibold tracking-tight text-ink">LingoPulse</span>
            <Badge tone="brand">v0.1 Beta</Badge>
          </div>

          <nav className="hidden items-center gap-6 text-xs font-medium text-ink-muted md:flex">
            <a href="#playground" className="transition-colors hover:text-ink">
              라이브 체험
            </a>
            <a href="#features" className="transition-colors hover:text-ink">
              기능 (A·B·C)
            </a>
            <a href="#quickstart" className="transition-colors hover:text-ink">
              5분 연동
            </a>
            <a href="#pricing" className="transition-colors hover:text-ink">
              요금제
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <ThemeToggle compact />
            <Button size="sm" onClick={onStartAuth}>
              무료로 시작하기
            </Button>
          </div>
        </div>
      </header>

      <main className="lp-hero-glow">
        <div className="mx-auto max-w-6xl space-y-24 px-6 py-16 sm:py-20">
          {/* Hero */}
          <section className="mx-auto max-w-3xl text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-line-strong bg-surface px-3.5 py-1 text-xs text-ink-muted shadow-xs">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
              <span>Edge CDN 가동 중 · React · Next.js · Vite · i18next</span>
            </div>

            <h1 className="mt-6 text-4xl font-bold leading-[1.15] tracking-tight text-ink sm:text-5xl">
              배포 없이 문구를 바꾸고,
              <br />
              <span className="text-brand">화면 깨짐을 막고, 전환율을 실험하세요.</span>
            </h1>

            <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-ink-muted">
              오타 하나 고치려고 빌드·배포하지 마세요. LingoPulse SDK 한 줄로 실시간 OTA 번역 배포,
              변수·한국어 조사·DOM 잘림 자동 QA, 카피 A/B 테스트까지 인원 제한 없이 시작할 수
              있습니다.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Button size="md" className="px-6 py-2.5 shadow-md" onClick={onStartAuth}>
                Google / 이메일로 무료 시작 →
              </Button>
              <a
                href="#quickstart"
                className="inline-flex items-center justify-center rounded-lg border border-line-strong bg-surface px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-elevated"
              >
                5분 설치 코드 보기
              </a>
            </div>
          </section>

          {/* Trust Metrics Strip */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { metric: '0회', label: '런타임 AI 호출 (정적 CDN)' },
              { metric: '1초', label: 'Immutable 포인터 롤백' },
              { metric: '무제한', label: '팀원 시트 과금 $0' },
              { metric: 'Node 18+', label: 'ESM + CJS 듀얼 SDK' },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl border border-line bg-surface px-4 py-4 text-center"
              >
                <div className="font-mono text-xl font-bold tracking-tight text-ink">
                  {stat.metric}
                </div>
                <div className="mt-1 text-xs text-ink-muted">{stat.label}</div>
              </div>
            ))}
          </section>

          {/* Proof-Through-Code Split Playground */}
          <section id="playground" className="grid gap-6 lg:grid-cols-12">
            <Card className="flex flex-col justify-between lg:col-span-6">
              <div>
                <div className="flex items-center justify-between">
                  <Badge tone="brand">LIVE PLAYGROUND</Badge>
                  <span className="font-mono text-[11px] text-ink-faint">
                    @lingopulse/core · 0원 규칙 엔진
                  </span>
                </div>
                <h2 className="mt-3 text-lg font-semibold tracking-tight">
                  한국어 조사 자동 처리 &amp; 실시간 QA 체험
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  단어나 템플릿을 바꿔보세요. 받침·ㄹ받침 예외(`서울로` vs `부산으로`)와 변수
                  누락·고정 조사 실수를 즉시 잡아냅니다.
                </p>

                <div className="mt-4 space-y-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                      동적 변수 (`planName`)
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <Input
                        value={sampleWord}
                        onChange={(e) => setSampleWord(e.target.value)}
                        className="w-36 py-1.5 text-xs"
                      />
                      {['프로', '팀플랜', '서울', '부산'].map((w) => (
                        <Button
                          key={w}
                          size="xs"
                          variant={sampleWord === w ? 'primary' : 'secondary'}
                          onClick={() => setSampleWord(w)}
                        >
                          {w}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                      번역 템플릿 (일부러 `{`{planName}`}`을 지우거나 `으로`를 직접 써보세요)
                    </label>
                    <Input
                      value={sampleTemplate}
                      onChange={(e) => setSampleTemplate(e.target.value)}
                      className="font-mono text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-5 space-y-2 border-t border-line pt-4">
                <div className="rounded-lg border border-line bg-elevated px-4 py-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
                    실제 화면 렌더링 결과
                  </div>
                  <div className="mt-1 text-base font-semibold text-ink">{liveRendered}</div>
                </div>
                {liveQa.length === 0 ? (
                  <div className="text-xs font-medium text-success">
                    ✓ 배포 QA 통과 — 필수 변수 &amp; 한국어 조사 규칙 정상
                  </div>
                ) : (
                  <div className="space-y-1">
                    {liveQa.map((f, idx) => (
                      <div
                        key={idx}
                        className={`text-xs font-medium ${
                          f.severity === 'error' ? 'text-danger' : 'text-warning'
                        }`}
                      >
                        {f.severity === 'error' ? '✕ 배포 차단:' : '⚠ QA 경고:'} {f.message}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>

            <div className="lp-code-surface flex flex-col justify-between rounded-xl p-6 lg:col-span-6">
              <div>
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500/70" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-500/70" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/70" />
                    <span className="ml-2 font-mono text-[11px] text-zinc-400">
                      {sdkTab === 'react' ? 'App.tsx' : 'i18n.ts'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="rounded-md border border-white/15 px-2.5 py-1 text-[11px] text-zinc-300 transition hover:bg-white/10 cursor-pointer"
                  >
                    {copied ? '복사됨 ✓' : '코드 복사'}
                  </button>
                </div>
                <pre className="mt-4 overflow-x-auto font-mono text-xs leading-relaxed text-zinc-200">
                  {activeSnippet}
                </pre>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 text-[11px] text-zinc-400">
                <span>CDN 장애 시에도 로컬 fallback으로 무중단 렌더링</span>
                <span className="font-mono text-indigo-400">22KB · Zero-dep</span>
              </div>
            </div>
          </section>

          {/* A -> B -> C Value Loop */}
          <section id="features" className="space-y-6">
            <div className="max-w-xl">
              <div className="text-xs font-semibold uppercase tracking-wider text-brand">
                One Unified Loop
              </div>
              <h2 className="mt-2 text-2xl font-bold tracking-tight">
                단순 번역 툴을 넘어, 품질과 매출까지 연결합니다
              </h2>
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              <Card>
                <Badge tone="brand">STEP A · 기본기</Badge>
                <h3 className="mt-3 text-base font-semibold">재배포 없는 OTA 배포 &amp; 1초 롤백</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                  Immutable 정적 JSON 번들을 Cloudflare R2 Edge CDN에서 직접 서빙합니다. 실수해도
                  매니페스트 포인터만 되돌려 1초 만에 복구합니다.
                </p>
              </Card>

              <Card>
                <Badge tone="warning">STEP B · 사고 방지</Badge>
                <h3 className="mt-3 text-base font-semibold">자동 QA · 라이브 편집 · AI 번역</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                  변수 누락은 배포 자체를 차단하고, 실제 유저 브라우저의 DOM 잘림(`dom_overflow`)을
                  수집합니다. 화면 위 클릭으로 바로 고치고 용어집 기반으로 AI 번역하세요.
                </p>
              </Card>

              <Card>
                <Badge tone="success">STEP C · 매출 직결</Badge>
                <h3 className="mt-3 text-base font-semibold">카피 A/B 테스트 &amp; 승자 확정</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                  버튼·헤드라인 문구를 50:50 실험하고 Z-test 신뢰도와 최소 표본 가드로 검증한 뒤,
                  이긴 문구를 원클릭으로 정식 번역에 반영합니다.
                </p>
              </Card>
            </div>
          </section>

          {/* 5-Minute Quickstart Toggle */}
          <section id="quickstart">
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">5분 연동 가이드</h2>
                  <p className="mt-1 text-xs text-ink-muted">
                    신규 React 앱은 `@lingopulse/react`, 기존 `i18next` 팀은 코드 수정 0줄로
                    백엔드 어댑터만 연결하세요.
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-line bg-elevated p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setSdkTab('react')}
                    className={`rounded-md px-3 py-1.5 font-medium transition cursor-pointer ${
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
                    className={`rounded-md px-3 py-1.5 font-medium transition cursor-pointer ${
                      sdkTab === 'i18next'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    기존 i18next
                  </button>
                </div>
              </div>
              <pre className="lp-code-surface mt-5 overflow-x-auto rounded-xl p-5 font-mono text-xs leading-relaxed">
                {activeSnippet}
              </pre>
            </Card>
          </section>

          {/* Transparent Pricing */}
          <section id="pricing" className="space-y-8">
            <div className="text-center">
              <div className="text-xs font-semibold uppercase tracking-wider text-brand">
                Transparent Pricing
              </div>
              <h2 className="mt-2 text-2xl font-bold tracking-tight">
                인원 수 제한 없는 투명한 요금제
              </h2>
              <p className="mt-2 text-sm text-ink-muted">
                개발자·PM·마케터·디자이너 몇 명이 들어와도 시트 과금이 없습니다.
              </p>
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              {[
                {
                  name: 'Free',
                  price: '$0',
                  desc: '인디 해커 & 사이드 프로젝트',
                  features: [
                    '프로젝트 1개 · 팀원 인원 무제한',
                    'Edge CDN OTA 배포 & 1초 롤백',
                    '0원 규칙 QA (변수·한국어 조사·용어집)',
                  ],
                },
                {
                  name: 'Pro',
                  price: '$19 / 월',
                  desc: '글로벌 출시 스타트업 주력',
                  highlight: true,
                  features: [
                    '프로젝트 무제한 · 팀원 인원 무제한',
                    '웹 인컨텍스트 라이브 편집 & DOM 잘림 QA',
                    'AI 맥락 일괄 번역 (BYOK 무제한)',
                  ],
                },
                {
                  name: 'Growth',
                  price: '$49 / 월',
                  desc: '전환율 최적화 그로스 팀',
                  features: [
                    'Pro 기능 전체 포함',
                    '카피 A/B 테스트 & Z-test 통계 리포트',
                    '대용량 일별 이벤트 집계 & 우선 지원',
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
                      {plan.highlight && <Badge tone="brand">추천</Badge>}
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
                    {plan.name} 시작하기
                  </Button>
                </Card>
              ))}
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t border-line py-8 text-center text-xs text-ink-faint">
        LingoPulse · Powered by Cloudflare Workers, R2 Edge CDN &amp; Neon PostgreSQL
      </footer>
    </div>
  );
}
