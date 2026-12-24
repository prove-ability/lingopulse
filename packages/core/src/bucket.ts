import type { ActiveExperiment, ActiveExperimentVariant } from './types.js';

/**
 * Deterministic 32-bit FNV-1a hash (zero dependencies, fast across runtimes).
 */
export function hashFNV1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Deterministically assigns an anonymous ID into an active copy experiment variant.
 * Returns null when trafficPercent excludes this visitor.
 */
export function pickExperimentVariant(
  experiment: ActiveExperiment,
  anonId: string
): ActiveExperimentVariant | null {
  if (experiment.variants.length === 0 || experiment.trafficPercent <= 0) {
    return null;
  }

  const gate = hashFNV1a(`${experiment.id}:gate:${anonId}`) % 100;
  if (gate >= Math.min(100, experiment.trafficPercent)) {
    return null;
  }

  const totalWeight = experiment.variants.reduce(
    (sum, variant) => sum + Math.max(0, variant.weight),
    0
  );
  if (totalWeight <= 0) return null;

  const bucket = hashFNV1a(`${experiment.id}:variant:${anonId}`) % totalWeight;
  let cumulative = 0;
  for (const variant of experiment.variants) {
    cumulative += Math.max(0, variant.weight);
    if (bucket < cumulative) {
      return variant;
    }
  }

  return experiment.variants[experiment.variants.length - 1] ?? null;
}
