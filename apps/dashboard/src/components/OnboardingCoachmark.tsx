import { useState } from 'react';
import { Badge, Button, Card } from './ui';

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
 * Interactive 4-step onboarding checklist & coachmark banner built on semantic theme tokens.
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
        '기존 i18next JSON을 붙여넣거나 새 키(예: checkout.cta)를 추가하세요. 변수({planName})는 자동 추출됩니다.',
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
    <Card tone="brand" className="mb-6 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Badge tone="brand">
            시작 가이드 {completedCount}/{steps.length}
          </Badge>
          <span className="text-sm font-medium text-ink">
            처음 오셨나요? 4단계만 따라하면 실서비스에 바로 적용할 수 있어요.
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs text-ink-muted hover:text-ink cursor-pointer"
        >
          닫기 ✕
        </button>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-4">
        {steps.map((step, idx) => (
          <button
            key={step.id}
            type="button"
            onClick={() => setActiveIdx(idx)}
            className={`rounded-lg border px-3 py-2 text-left text-xs transition cursor-pointer ${
              activeIdx === idx
                ? 'border-brand bg-surface text-ink shadow-xs'
                : 'border-line bg-canvas/70 text-ink-muted hover:border-line-strong hover:text-ink'
            }`}
          >
            <div className="flex items-center justify-between font-medium">
              <span className={step.done ? 'text-success' : undefined}>
                {step.done ? '✓ 완료' : `Step ${idx + 1}`}
              </span>
            </div>
            <div className="mt-1 truncate text-[11px]">{step.title.replace(/^\d+\.\s*/, '')}</div>
          </button>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-xs">
        <div>
          <div className="font-semibold text-brand">{activeStep.title}</div>
          <p className="mt-1 text-ink-muted">{activeStep.description}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="xs" onClick={() => onNavigate(activeStep.targetTab)}>
            {activeStep.actionLabel}
          </Button>
          {activeIdx < steps.length - 1 && (
            <Button
              size="xs"
              variant="secondary"
              onClick={() => setActiveIdx((i) => Math.min(steps.length - 1, i + 1))}
            >
              다음
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
