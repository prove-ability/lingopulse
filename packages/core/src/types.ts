export type EnvironmentName = 'dev' | 'staging' | 'prod';

export type ApplyMode = 'next-load' | 'immediate';

export type MessageMap = Record<string, string>;

export type FallbackTree = Record<string, Record<string, MessageMap>>;

export interface ManifestBundleRef {
  url: string;
  hash: string;
  bytes: number;
}

export interface ActiveExperimentVariant {
  key: string;
  weight: number;
  /** Locale -> override copy text */
  messages: Record<string, string>;
}

export interface ActiveExperiment {
  id: string;
  namespace: string;
  stringKey: string;
  trafficPercent: number;
  variants: ActiveExperimentVariant[];
}

export interface Manifest {
  schemaVersion: 1;
  project: string;
  env: EnvironmentName;
  releaseVersion: number;
  publishedAt: string;
  defaultLocale: string;
  /** locales[locale][namespace] */
  locales: Record<string, Record<string, ManifestBundleRef>>;
  activeExperiments: ActiveExperiment[];
}

export interface BundlePayload {
  locale: string;
  namespace: string;
  version: number;
  messages: MessageMap;
}

export type TelemetryEvent =
  | {
      type: 'key_seen';
      namespace: string;
      key: string;
      locale: string;
      ts: number;
    }
  | {
      type: 'overflow';
      namespace: string;
      key: string;
      locale: string;
      scrollWidth: number;
      clientWidth: number;
      path?: string;
      ts: number;
    }
  | {
      type: 'experiment_exposure';
      experimentId: string;
      variantKey: string;
      locale: string;
      sessionId: string;
      ts: number;
    }
  | {
      type: 'experiment_conversion';
      experimentId: string;
      variantKey: string;
      locale: string;
      metricKey: string;
      sessionId: string;
      ts: number;
    };

export interface LingoPulseOptions {
  project: string;
  env?: EnvironmentName;
  publishableKey: string;
  locale: string;
  /** Optional fallback locale (e.g. `'en'`) used when regional tags miss a bundle. */
  defaultLocale?: string;
  namespaces?: string[];
  cdnBaseUrl?: string;
  apiBaseUrl?: string;
  /**
   * 'next-load' prevents SSR hydration mismatches and mid-session copy flicker.
   * 'immediate' updates rendered copy right after background bundle fetch.
   */
  applyMode?: ApplyMode;
  fallback?: FallbackTree;
  /** Sample rate (0..1) for Dead Key `lastSeen` telemetry pings. Default: 0.02 */
  seenSampleRate?: number;
  /** Flush interval in ms for telemetry batches. Default: 10000 */
  flushIntervalMs?: number;
  /** Max queued events before auto-flush. Default: 50 */
  maxQueueSize?: number;
  /** Anonymous stable ID for A/B bucketing (no PII). */
  anonId?: string;
  /** Optional custom fetch implementation (useful for SSR or tests). */
  fetchImpl?: typeof fetch;
  /**
   * When true, skips synchronous localStorage hydration during construction so
   * SSR HTML and the initial client render always match `fallback`.
   * Call `client.hydrateCache()` inside a client mount effect (automatic in `<CopyProvider>`).
   * Default: false
   */
  ssrSafe?: boolean;
}

export interface ResolvedTranslation {
  text: string;
  experimentId?: string;
  variantKey?: string;
}
