import { getLocaleDirection } from '@lingopulse/core';
import type { ReleaseReview } from '../lib/api';
import { useDashboardCopy } from '../lib/dashboardMessages';
import { Banner } from './ui';

export function VariantMessages({ messages }: { messages: Record<string, string> }) {
  return (
    <dl className="min-w-36 space-y-1 text-xs">
      {Object.entries(messages).map(([locale, text]) => (
        <div key={locale} className="flex items-baseline gap-2">
          <dt className="shrink-0 font-mono text-ink-muted">{locale}</dt>
          <dd lang={locale} dir={getLocaleDirection(locale)} className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

// Always present the configuration bound to the review token, not a separately
// fetched list which might include drafts or later changes.
export function ExperimentReview({ review, id }: { review: ReleaseReview; id: string }) {
  const { t } = useDashboardCopy();
  if (!review.experimentsChanged && !review.experimentCount) return null;
  return (
    <div className="space-y-2">
      {review.experimentsChanged && <Banner kind="warn">{t('approval.experiments')}</Banner>}
      {review.experiments?.length ? (
        <details id={id} open={review.experimentsChanged}>
          <summary className="cursor-pointer text-sm font-medium text-brand">{t('exp.release')}</summary>
          {review.experiments.map(exp => (
            <section key={exp.id} className="mt-2 space-y-2 rounded-lg border border-line bg-canvas p-3 text-sm [overflow-wrap:anywhere]">
              <p className="font-medium">
                <bdi>{exp.namespace}:{exp.stringKey}</bdi> · {t('exp.audience', { traffic: exp.trafficPercent })}
              </p>
              {exp.variants.map(variant => (
                <div key={variant.key} className="grid gap-2 border-t border-line pt-2 sm:grid-cols-[7rem_1fr]">
                  <code className="text-xs text-brand"><bdi>{variant.key}</bdi></code>
                  <VariantMessages messages={variant.messages} />
                </div>
              ))}
            </section>
          ))}
        </details>
      ) : review.experimentCount === 0 && <p className="text-sm">{t('exp.none')}</p>}
    </div>
  );
}
