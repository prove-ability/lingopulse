import { useState } from 'react';
import { useDashboardCopy } from '../lib/dashboardMessages';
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
  const { t } = useDashboardCopy();
  const steps: GuideStep[] = [
    {
      id: 'strings',
      title: t('guide.strings'),
      description: t('guide.stringsHelp'),
      actionLabel: t('guide.stringsLink'),
      targetTab: 'strings',
      done: hasStrings,
    },
    {
      id: 'release',
      title: t('guide.publish'),
      description: t('guide.publishHelp'),
      actionLabel: t('guide.publishLink'),
      targetTab: 'settings',
      done: hasReleases,
    },
    {
      id: 'glossary',
      title: t('guide.glossary'),
      description: t('guide.glossaryHelp'),
      actionLabel: t('guide.glossaryLink'),
      targetTab: 'glossary',
      done: hasGlossary,
    },
    {
      id: 'experiment',
      title: t('guide.experiments'),
      description: t('guide.experimentsHelp'),
      actionLabel: t('guide.experimentsLink'),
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
            {t('guide.title')} {completedCount}/{steps.length}
          </Badge>
          <span className="text-sm font-medium text-ink">
            {t('guide.subtitle')}
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs text-ink-muted hover:text-ink cursor-pointer"
        >
          {t('guide.close')}
        </button>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-4">
        {steps.map((step, idx) => (
          <button
            key={step.id}
            type="button"
            aria-current={activeIdx === idx ? 'step' : undefined}
            onClick={() => setActiveIdx(idx)}
            className={`rounded-lg border px-3 py-2 text-left text-xs transition cursor-pointer ${
              activeIdx === idx
                ? 'border-brand bg-surface text-ink shadow-xs'
                : 'border-line bg-canvas/70 text-ink-muted hover:border-line-strong hover:text-ink'
            }`}
          >
            <div className="flex items-center justify-between font-medium">
              <span className={step.done ? 'text-success' : undefined}>
                {step.done ? t('guide.done') : t('guide.step', { number: idx + 1 })}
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
              {t('guide.next')}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
