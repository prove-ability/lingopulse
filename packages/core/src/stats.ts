/**
 * Zero-dependency two-proportion Z-test & minimum-sample guardrail for copy A/B experiments.
 *
 * NOTE for maintainers/agents:
 * - Never auto-promote a variant silently. `recommendedWinnerKey` is only populated when
 *   BOTH `isSampleSufficient === true` AND two-tailed confidence >= 95% with positive lift.
 */

export interface VariantStatInput {
  variantKey: string;
  isControl: boolean;
  exposures: number;
  conversions: number;
}

export interface EvaluatedVariantStat extends VariantStatInput {
  conversionRate: number;
  /** Relative lift vs control in percentage points (e.g. +18.5 means +18.5% relative lift). */
  relativeLiftPercent: number | null;
  /** Two-tailed p-value compared against the control variant (null for control or zero exposures). */
  pValue: number | null;
  /** Statistical confidence percentage `(1 - pValue) * 100`. */
  confidencePercent: number | null;
  isSignificant: boolean;
}

export interface ExperimentEvaluation {
  minSamplePerVariant: number;
  isSampleSufficient: boolean;
  recommendedWinnerKey: string | null;
  variants: EvaluatedVariantStat[];
}

/**
 * Standard normal CDF approximation (Abramowitz & Stegun 7.1.26, max error < 1.5e-7).
 */
function normalCdf(z: number): number {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

/**
 * Computes two-tailed p-value for a two-proportion Z-test.
 */
export function twoProportionPValue(
  convA: number,
  nA: number,
  convB: number,
  nB: number
): number | null {
  if (nA <= 0 || nB <= 0) return null;
  const pA = convA / nA;
  const pB = convB / nB;
  if (pA === pB) return 1;
  const pooled = (convA + convB) / (nA + nB);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / nA + 1 / nB));
  if (se === 0) return 1;
  const z = Math.abs(pB - pA) / se;
  return Math.max(0, Math.min(1, 2 * (1 - normalCdf(z))));
}

export function evaluateExperimentStats(
  variants: VariantStatInput[],
  minSamplePerVariant = 500
): ExperimentEvaluation {
  const control = variants.find((v) => v.isControl) ?? variants[0];
  const controlRate =
    control && control.exposures > 0 ? control.conversions / control.exposures : 0;

  const isSampleSufficient =
    variants.length >= 2 &&
    variants.every((v) => v.exposures >= minSamplePerVariant);

  const evaluated: EvaluatedVariantStat[] = variants.map((v) => {
    const rate = v.exposures > 0 ? v.conversions / v.exposures : 0;
    const isRef = control ? v.variantKey === control.variantKey : false;

    if (isRef || !control) {
      return {
        ...v,
        conversionRate: rate,
        relativeLiftPercent: null,
        pValue: null,
        confidencePercent: null,
        isSignificant: false,
      };
    }

    const relativeLiftPercent =
      controlRate > 0 ? ((rate - controlRate) / controlRate) * 100 : null;
    const pValue = twoProportionPValue(
      control.conversions,
      control.exposures,
      v.conversions,
      v.exposures
    );
    const confidencePercent = pValue !== null ? (1 - pValue) * 100 : null;
    const isSignificant = confidencePercent !== null && confidencePercent >= 95;

    return {
      ...v,
      conversionRate: rate,
      relativeLiftPercent,
      pValue,
      confidencePercent,
      isSignificant,
    };
  });

  let recommendedWinnerKey: string | null = null;
  if (isSampleSufficient) {
    const winningTreatments = evaluated
      .filter((v) => !v.isControl && v.isSignificant && v.conversionRate > controlRate)
      .sort((a, b) => b.conversionRate - a.conversionRate);
    recommendedWinnerKey = winningTreatments[0]?.variantKey ?? null;
  }

  return {
    minSamplePerVariant,
    isSampleSufficient,
    recommendedWinnerKey,
    variants: evaluated,
  };
}
