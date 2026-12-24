import { describe, expect, it } from 'vitest';
import { hashFNV1a, pickExperimentVariant } from '../bucket.js';
import type { ActiveExperiment } from '../types.js';

function makeExperiment(overrides: Partial<ActiveExperiment> = {}): ActiveExperiment {
  return {
    id: 'exp_checkout_cta',
    namespace: 'common',
    stringKey: 'checkout.cta',
    trafficPercent: 100,
    variants: [
      { key: 'control', weight: 50, messages: { ko: '시작하기' } },
      { key: 'treatment', weight: 50, messages: { ko: '7일 무료 체험하기' } },
    ],
    ...overrides,
  };
}

describe('hashFNV1a', () => {
  it('produces deterministic unsigned 32-bit integers', () => {
    const first = hashFNV1a('exp_1:anon_123');
    const second = hashFNV1a('exp_1:anon_123');
    expect(first).toBe(second);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThanOrEqual(0xffffffff);
  });

  it('produces distinct hashes for nearby inputs', () => {
    expect(hashFNV1a('anon_1')).not.toBe(hashFNV1a('anon_2'));
  });
});

describe('pickExperimentVariant', () => {
  it('assigns the same visitor deterministically across repeated calls', () => {
    const exp = makeExperiment();
    const first = pickExperimentVariant(exp, 'anon_stable_user');
    for (let i = 0; i < 20; i += 1) {
      expect(pickExperimentVariant(exp, 'anon_stable_user')?.key).toBe(first?.key);
    }
  });

  it('returns null when trafficPercent is 0 or variants are empty/zero-weight', () => {
    expect(pickExperimentVariant(makeExperiment({ trafficPercent: 0 }), 'u1')).toBeNull();
    expect(pickExperimentVariant(makeExperiment({ variants: [] }), 'u1')).toBeNull();
    expect(
      pickExperimentVariant(
        makeExperiment({
          variants: [
            { key: 'a', weight: 0, messages: {} },
            { key: 'b', weight: 0, messages: {} },
          ],
        }),
        'u1'
      )
    ).toBeNull();
  });

  it('clamps trafficPercent > 100 safely without dropping users', () => {
    const exp = makeExperiment({ trafficPercent: 150 });
    for (let i = 0; i < 100; i += 1) {
      expect(pickExperimentVariant(exp, `anon_${i}`)).not.toBeNull();
    }
  });

  it('respects 50% traffic gate within reasonable statistical bounds', () => {
    const exp = makeExperiment({ trafficPercent: 50 });
    let enrolled = 0;
    const total = 2000;
    for (let i = 0; i < total; i += 1) {
      if (pickExperimentVariant(exp, `visitor_${i}`) !== null) enrolled += 1;
    }
    const ratio = enrolled / total;
    expect(ratio).toBeGreaterThan(0.45);
    expect(ratio).toBeLessThan(0.55);
  });

  it('respects 80/20 weighted variant splits within reasonable statistical bounds', () => {
    const exp = makeExperiment({
      trafficPercent: 100,
      variants: [
        { key: 'control', weight: 80, messages: { ko: 'A' } },
        { key: 'treatment', weight: 20, messages: { ko: 'B' } },
      ],
    });

    let controlCount = 0;
    const total = 2000;
    for (let i = 0; i < total; i += 1) {
      if (pickExperimentVariant(exp, `weighted_user_${i}`)?.key === 'control') {
        controlCount += 1;
      }
    }
    const controlRatio = controlCount / total;
    expect(controlRatio).toBeGreaterThan(0.75);
    expect(controlRatio).toBeLessThan(0.85);
  });
});
