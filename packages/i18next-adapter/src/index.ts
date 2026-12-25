import {
  unflattenMessages,
  type BundlePayload,
  type EnvironmentName,
  type Manifest,
} from '@lingopulse/core';

export interface LingoPulseBackendOptions {
  project: string;
  env?: EnvironmentName;
  publishableKey: string;
  cdnBaseUrl?: string;
  /** When true, flat dot-keys are unflattened into nested objects for i18next. Default: true */
  unflatten?: boolean;
  /** Cache TTL for pointer manifest in memory (ms). Default: 15000 */
  manifestTtlMs?: number;
  fetchImpl?: typeof fetch;
}

type ReadCallback = (
  error: Error | null,
  data?: Record<string, unknown> | false
) => void;

export interface I18nextBackendModule {
  type: 'backend';
  init(services: unknown, backendOptions: unknown): void;
  read(language: string, namespace: string, callback: ReadCallback): void;
}

const DEFAULT_CDN_BASE = 'https://lingopulse-cdn.proveailab.dev';

/**
 * Drop-in i18next backend plugin.
 * Usage: i18next.use(createLingoPulseBackend({ project, env, publishableKey })).init(...)
 */
export function createLingoPulseBackend(
  options: LingoPulseBackendOptions
): I18nextBackendModule {
  const env = options.env ?? 'prod';
  const cdnBaseUrl = (options.cdnBaseUrl ?? DEFAULT_CDN_BASE).replace(/\/$/, '');
  const unflatten = options.unflatten ?? true;
  const manifestTtlMs = options.manifestTtlMs ?? 15_000;
  const fetchImpl: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  let cachedManifest: Manifest | null = null;
  let manifestExpiresAt = 0;

  async function getManifest(): Promise<Manifest | null> {
    if (cachedManifest && Date.now() < manifestExpiresAt) {
      return cachedManifest;
    }

    const url = `${cdnBaseUrl}/v1/${encodeURIComponent(options.project)}/${encodeURIComponent(env)}/manifest.json`;
    const res = await fetchImpl(url, { cache: 'default' });
    if (!res.ok) return null;

    cachedManifest = (await res.json()) as Manifest;
    manifestExpiresAt = Date.now() + manifestTtlMs;
    return cachedManifest;
  }

  return {
    type: 'backend',

    init() {
      // No-op: configured directly via factory options
    },

    read(language, namespace, callback) {
      void (async () => {
        try {
          const manifest = await getManifest();
          const ref = manifest?.locales[language]?.[namespace];
          if (!ref) {
            callback(null, false);
            return;
          }

          const res = await fetchImpl(ref.url, { cache: 'force-cache' });
          if (!res.ok) {
            callback(new Error(`Failed to fetch bundle: ${res.status}`));
            return;
          }

          const payload = (await res.json()) as BundlePayload;
          const data = unflatten
            ? unflattenMessages(payload.messages)
            : (payload.messages as Record<string, unknown>);

          callback(null, data);
        } catch (err) {
          callback(err instanceof Error ? err : new Error(String(err)));
        }
      })();
    },
  };
}
