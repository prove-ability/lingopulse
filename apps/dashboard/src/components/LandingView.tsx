import { useState } from 'react';
import { interpolate } from '@lingopulse/core';

interface LandingViewProps {
  onStartAuth: () => void;
}

/**
 * Public product landing page + interactive Korean josa demo + 5-minute quickstart docs + pricing.
 * Shown to logged-out visitors before entering the Sign In / Sign Up screen.
 */
export function LandingView({ onStartAuth }: LandingViewProps) {
  const [sampleWord, setSampleWord] = useState('프로');
  const [sdkTab, setSdkTab] = useState<'react' | 'i18next'>('react');

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2">
          <span className="text-xl font-bold tracking-tight text-indigo-400">LingoPulse</span>
          <span className="rounded bg-indigo-500/15 px-2 py-0.5 text-[10px] font-medium text-indigo-300">
            BETA
          </span>
        </div>
        <nav className="hidden items-center gap-6 text-sm text-slate-300 sm:flex">
          <a href="#features" className="hover:text-white">
            기능 (A·B·C)
          </a>
          <a href="#quickstart" className="hover:text-white">
            5분 연동
          </a>
          <a href="#pricing" className="hover:text-white">
            요금제
          </a>
        </nav>
        <button
          type="button"
          onClick={onStartAuth}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
        >
          무료로 시작하기
        </button>
      </header>

      <main className="mx-auto max-w-6xl space-y-24 px-6 py-16">
        {/* Hero */}
        <section className="mx-auto max-w-3xl text-center">
          <div className="inline-flex items-center rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs text-indigo-300">
            React · Next.js · Vite · i18next · Edge CDN
          </div>
          <h1 className="mt-6 text-4xl font-bold tracking-tight text-white sm:text-5xl">
            배포 없이 문구를 바꾸고,
            <br />
            <span className="text-indigo-400">화면 깨짐을 막고, 전환율을 실험하세요.</span>
          </h1>
          <p className="mt-5 text-base leading-relaxed text-slate-400">
            오타 하나 고치려고 빌드·배포하지 마세요. LingoPulse SDK 한 줄로 실시간 OTA 번역 배포,
            변수·한국어 조사·DOM 잘림 자동 QA, 카피 A/B 테스트까지 한 번에 끝냅니다.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onStartAuth}
              className="rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-lg hover:bg-indigo-500"
            >
              Google / 이메일로 무료 시작 →
            </button>
            <a
              href="#quickstart"
              className="rounded-xl border border-slate-700 px-6 py-3 text-sm font-medium text-slate-200 hover:bg-slate-900"
            >
              5분 설치 가이드 보기
            </a>
          </div>

          {/* Interactive Korean Josa Mini Playground */}
          <div className="mx-auto mt-10 max-w-xl rounded-2xl border border-slate-800 bg-slate-900/70 p-5 text-left">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>실시간 체험: 한국어 조사 자동 처리 (LLM 없이 0원)</span>
              <span className="font-mono text-indigo-300">{`{planName|으로/로}`}</span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                value={sampleWord}
                onChange={(e) => setSampleWord(e.target.value)}
                placeholder="단어 입력 (예: 서울, 부산, 프로)"
                className="w-40 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white"
              />
              {['프로', '팀플랜', '서울', '부산'].map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setSampleWord(w)}
                  className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:border-indigo-500"
                >
                  {w}
                </button>
              ))}
            </div>
            <div className="mt-3 rounded-lg bg-slate-950 px-4 py-2.5 text-sm font-medium text-emerald-300">
              → {interpolate('{planName} {planName|으로/로} 지금 시작하기', { planName: sampleWord })}
            </div>
          </div>
        </section>

        {/* A -> B -> C Features */}
        <section id="features" className="grid gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
            <div className="text-xs font-semibold text-indigo-400">STEP A · 기본기</div>
            <h2 className="mt-2 text-lg font-semibold">재배포 없는 OTA 배포 & 1초 롤백</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Immutable 정적 JSON 번들을 Edge CDN으로 서빙합니다. 서버가 다운돼도 로컬 폴백으로
              무중단 동작하며, 실수해도 포인터 롤백으로 1초 만에 복구합니다.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
            <div className="text-xs font-semibold text-amber-400">STEP B · 사고 방지</div>
            <h2 className="mt-2 text-lg font-semibold">자동 QA · 라이브 편집 · AI 번역</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              필수 변수 누락은 배포를 자동 차단합니다. 용어집 위반, 길이 초과, 실제 브라우저 DOM
              잘림(`dom_overflow`)을 잡아내고 화면 위 클릭으로 바로 수정합니다.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
            <div className="text-xs font-semibold text-emerald-400">STEP C · 매출 직결</div>
            <h2 className="mt-2 text-lg font-semibold">카피 A/B 테스트 & 원클릭 승자 확정</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              버튼·헤드라인 문구 A/B안을 50:50 실험하고 Z-test 신뢰도와 최소 표본 가드로 검증한
              뒤, 이긴 문구를 원클릭으로 정식 번역에 반영합니다.
            </p>
          </div>
        </section>

        {/* 5-Minute Quickstart Docs */}
        <section id="quickstart" className="rounded-2xl border border-slate-800 bg-slate-900/50 p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">5분 빠른 시작</h2>
              <p className="mt-1 text-sm text-slate-400">
                신규 React 앱은 물론, 이미 `i18next`를 쓰는 프로젝트도 기존 코드 수정 없이 바로
                연동됩니다.
              </p>
            </div>
            <div className="flex gap-1 rounded-lg bg-slate-950 p-1 text-xs">
              <button
                type="button"
                onClick={() => setSdkTab('react')}
                className={`rounded px-3 py-1.5 font-medium ${
                  sdkTab === 'react' ? 'bg-indigo-600 text-white' : 'text-slate-400'
                }`}
              >
                React / Next.js
              </button>
              <button
                type="button"
                onClick={() => setSdkTab('i18next')}
                className={`rounded px-3 py-1.5 font-medium ${
                  sdkTab === 'i18next' ? 'bg-indigo-600 text-white' : 'text-slate-400'
                }`}
              >
                기존 i18next
              </button>
            </div>
          </div>

          <pre className="mt-5 overflow-x-auto rounded-xl bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-300">
            {sdkTab === 'react'
              ? `npm install @lingopulse/react

import { CopyProvider, T } from '@lingopulse/react';

export function App() {
  return (
    <CopyProvider
      project="my-saas"
      env="prod"
      publishableKey="pk_live_xxxx"
      locale="ko"
      applyMode="next-load"
      fallback={{ ko: { common: { 'checkout.cta': '{planName} {planName|으로/로} 시작하기' } } }}
    >
      <button>
        <T id="checkout.cta" values={{ planName: '프로' }} trackClick checkOverflow />
      </button>
    </CopyProvider>
  );
}`
              : `npm install @lingopulse/i18next-adapter

import i18next from 'i18next';
import { createLingoPulseBackend } from '@lingopulse/i18next-adapter';

i18next
  .use(createLingoPulseBackend({
    project: 'my-saas',
    env: 'prod',
    publishableKey: 'pk_live_xxxx',
  }))
  .init({ lng: 'ko', fallbackLng: 'ko', ns: ['common'] });`}
          </pre>
        </section>

        {/* Pricing */}
        <section id="pricing" className="space-y-6">
          <div className="text-center">
            <h2 className="text-2xl font-bold">인원 수 제한 없는 투명한 요금제</h2>
            <p className="mt-2 text-sm text-slate-400">
              개발자·PM·마케터 몇 명이 함께 써도 시트 과금이 없습니다.
            </p>
          </div>
          <div className="grid gap-6 md:grid-cols-3">
            {[
              {
                name: 'Free',
                price: '$0',
                desc: '인디 해커 & 사이드 프로젝트',
                features: ['프로젝트 1개 · 인원 무제한', 'OTA 배포 & 1초 롤백', '0원 규칙 QA (변수·조사·용어집)'],
              },
              {
                name: 'Pro',
                price: '$19 / 월',
                desc: '글로벌 출시 스타트업 주력',
                highlight: true,
                features: ['프로젝트 무제한 · 인원 무제한', '웹 인컨텍스트 라이브 편집 & DOM 잘림 QA', 'AI 맥락 번역 (BYOK 무제한)'],
              },
              {
                name: 'Growth',
                price: '$49 / 월',
                desc: '전환율 최적화 그로스 팀',
                features: ['Pro 기능 전체 포함', '카피 A/B 테스트 & Z-test 리포트', '대용량 이벤트 집계 & 우선 지원'],
              },
            ].map((plan) => (
              <div
                key={plan.name}
                className={`rounded-2xl border p-6 ${
                  plan.highlight
                    ? 'border-indigo-500 bg-indigo-950/20'
                    : 'border-slate-800 bg-slate-900/50'
                }`}
              >
                <div className="text-sm font-semibold text-indigo-300">{plan.name}</div>
                <div className="mt-2 text-3xl font-bold text-white">{plan.price}</div>
                <p className="mt-1 text-xs text-slate-400">{plan.desc}</p>
                <ul className="mt-5 space-y-2 text-xs text-slate-300">
                  {plan.features.map((f) => (
                    <li key={f}>✓ {f}</li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={onStartAuth}
                  className={`mt-6 w-full rounded-lg py-2 text-xs font-semibold ${
                    plan.highlight
                      ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                      : 'border border-slate-700 text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  {plan.name} 시작하기
                </button>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-900 py-8 text-center text-xs text-slate-500">
        LingoPulse · Built on Cloudflare Workers, R2 &amp; Neon PostgreSQL
      </footer>
    </div>
  );
}
