import { useState } from 'react';

export type GuideTabTarget = 'strings' | 'qa' | 'experiments' | 'glossary' | 'settings';

interface OnboardingCoachmarkProps {
  hasStrings: boolean;
  hasReleases: boolean;
  hasGlossary: boolean;
  hasExperiments: boolean;
  onNavigate: (tab: GuideTabTarget) => void;
  onDismiss: () => void;
}

interface GuideStep {
  id: string;
  title: string;
  description: string;
  actionLabel: string;
  targetTab: GuideTabTarget;
  done: boolean;
}

/**
 * Interactive 4-step onboarding checklist & coachmark spotlight for first-time users.
 * Automatically reflects live project state from Neon DB.
 */
export function OnboardingCoachmark({
  hasStrings,
  hasReleases,
  hasGlossary,
  hasExperiments,
  onNavigate,
  onDismiss,
}: OnboardingCoachmarkProps) {
  const steps: GuideStep[] = [
    {
      id: 'strings',
      title: '1. 첫 문구 추가 또는 JSON 임포트',
      description:
        '기존 i18next JSON을 붙여넣거나 새 키(예: checkout.cta)를 추가하세요. 변수({planName})는 자동으로 추출됩니다.',
      actionLabel: '문구 탭으로 이동 →',
      targetTab: 'strings',
      done: hasStrings,
    },
    {
      id: 'release',
      title: '2. 첫 OTA 릴리스 배포',
      description:
        '우측 상단 "배포" 버튼을 누르면 변수 검증 후 Cloudflare R2 Edge CDN에 정적 번들이 즉시 게시됩니다.',
      actionLabel: '릴리스·SDK 스니펫 보기 →',
      targetTab: 'settings',
      done: hasReleases,
    },
    {
      id: 'glossary',
      title: '3. 용어집 규칙 & AI 맥락 번역 체험',
      description:
        '브랜드 고유명사(번역 금지)와 말투를 등록하고, 미번역 언어를 AI로 한 번에 초안 생성해 보세요.',
      actionLabel: '용어집 & AI 탭 열기 →',
      targetTab: 'glossary',
      done: hasGlossary,
    },
    {
      id: 'experiment',
      title: '4. 첫 카피 A/B 실험 만들기',
      description:
        '버튼 문구 A/B안을 비교하고 통계 유의성(95%+) 확인 후 승자 문구를 원클릭으로 반영하세요.',
      actionLabel: '실험실 열기 →',
      targetTab: 'experiments',
      done: hasExperiments,
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const firstPendingIdx = steps.findIndex((s) => !s.done);
  const [activeIdx, setActiveIdx] = useState(firstPendingIdx >= 0 ? firstPendingIdx : 0);
  const activeStep = steps[activeIdx] ?? steps[0]!;

  return (
    <div className="mb-6 rounded-xl border border-indigo-500/40 bg-indigo-950/25 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-indigo-500/20 px-2.5 py-0.5 text-xs font-semibold text-indigo-300">
            시작 가이드 ({completedCount}/{steps.length})
          </span>
          <span className="text-sm font-medium text-slate-100">
            처음 오셨나요? 4단계만 따라하면 바로 실서비스에 적용할 수 있어요.
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs text-slate-400 hover:text-slate-200"
        >
          가이드 닫기 ✕
        </button>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-4">
        {steps.map((step, idx) => (
          <button
            key={step.id}
            type="button"
            onClick={() => setActiveIdx(idx)}
            className={`rounded-lg border px-3 py-2 text-left text-xs transition ${
              activeIdx === idx
                ? 'border-indigo-400 bg-indigo-500/15 text-white'
                : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-medium">{step.done ? '✓ 완료' : `Step ${idx + 1}`}</span>
            </div>
            <div className="mt-1 truncate text-[11px]">{step.title.replace(/^\d+\.\s*/, '')}</div>
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-950/70 px-4 py-3 text-xs">
        <div>
          <div className="font-semibold text-indigo-300">{activeStep.title}</div>
          <p className="mt-1 text-slate-300">{activeStep.description}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate(activeStep.targetTab)}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-500"
          >
            {activeStep.actionLabel}
          </button>
          {activeIdx < steps.length - 1 && (
            <button
              type="button"
              onClick={() => setActiveIdx((i) => Math.min(steps.length - 1, i + 1))}
              className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-slate-300 hover:bg-slate-800"
            >
              다음
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
