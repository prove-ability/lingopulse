import { describe, expect, it } from 'vitest';
import { evaluateExperimentStats, twoProportionPValue } from '../stats.js';

describe('experiment statistical significance (Z-test & guardrails)', () => {
  it('identifies a statistically significant winning treatment when sample size is sufficient', () => {
    const result = evaluateExperimentStats(
      [
        { variantKey: 'control', isControl: true, exposures: 1000, conversions: 100 }, // 10%
        { variantKey: 'treatment', isControl: false, exposures: 1000, conversions: 150 }, // 15%
      ],
      500
    );

    expect(result.isSampleSufficient).toBe(true);
    expect(result.recommendedWinnerKey).toBe('treatment');

    const treatment = result.variants.find((v) => v.variantKey === 'treatment')!;
    expect(treatment.conversionRate).toBeCloseTo(0.15, 4);
    expect(treatment.relativeLiftPercent).toBeCloseTo(50, 1);
    expect(treatment.confidencePercent).toBeGreaterThan(99);
    expect(treatment.isSignificant).toBe(true);
  });

  it('withholds recommendedWinnerKey when sample size is below minSamplePerVariant', () => {
    const result = evaluateExperimentStats(
      [
        { variantKey: 'control', isControl: true, exposures: 50, conversions: 2 },
        { variantKey: 'treatment', isControl: false, exposures: 50, conversions: 20 },
      ],
      500
    );

    expect(result.isSampleSufficient).toBe(false);
    expect(result.recommendedWinnerKey).toBeNull();
  });

  it('does not recommend a worse-performing treatment even when statistically significant', () => {
    const result = evaluateExperimentStats(
      [
        { variantKey: 'control', isControl: true, exposures: 1000, conversions: 150 },
        { variantKey: 'treatment', isControl: false, exposures: 1000, conversions: 80 },
      ],
      500
    );

    expect(result.isSampleSufficient).toBe(true);
    expect(result.recommendedWinnerKey).toBeNull();
  });

  it('handles zero exposures and identical proportions without NaN', () => {
    expect(twoProportionPValue(0, 0, 0, 0)).toBeNull();
    expect(twoProportionPValue(10, 100, 10, 100)).toBe(1);

    const empty = evaluateExperimentStats(
      [
        { variantKey: 'control', isControl: true, exposures: 0, conversions: 0 },
        { variantKey: 'treatment', isControl: false, exposures: 0, conversions: 0 },
      ],
      500
    );
    expect(empty.isSampleSufficient).toBe(false);
    expect(empty.recommendedWinnerKey).toBeNull();
    expect(empty.variants[0]?.conversionRate).toBe(0);
  });
});
