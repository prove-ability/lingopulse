import { pickExperimentVariant } from './bucket.js';
import { interpolate } from './interpolate.js';
import {
  getLocaleDirection,
  getLocaleFallbackChain,
  normalizeLocale,
  resolveBestLocale,
  type TextDirection,
} from './locale.js';
import type {
  ActiveExperiment,
  ApplyMode,
  BundlePayload,
  EnvironmentName,
  FallbackTree,
  LingoPulseOptions,
  Manifest,
  MessageMap,
  ResolvedTranslation,
  TelemetryEvent,
} from './types.js';

const DEFAULT_CDN_BASE = 'https://lingopulse-cdn.proveailab.dev';
const DEFAULT_API_BASE = 'https://lingopulse-api.proveailab.dev';
const CACHE_PREFIX = 'lp_cache_v1';

interface CachedSnapshot {
  releaseVersion: number;
  hashes: Record<string, string>;
  messages: FallbackTree;
  activeExperiments: ActiveExperiment[];
}

type Listener = () => void;

function hasBrowserStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function randomId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export class LingoPulseClient {
  private readonly project: string;
  private readonly env: EnvironmentName;
  private readonly publishableKey: string;
  private readonly cdnBaseUrl: string;
  private readonly apiBaseUrl: string;
  private readonly applyMode: ApplyMode;
  private readonly namespaces: string[];
  private readonly seenSampleRate: number;
  private readonly flushIntervalMs: number;
  private readonly maxQueueSize: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sessionId: string;
  private readonly anonId: string;

  private locale: string;
  private defaultLocale: string | undefined;
  private messages: FallbackTree;
  private hashes: Record<string, string> = {};
  private experiments: ActiveExperiment[] = [];
  private experimentAssignments = new Map<string, string>();
  private reportedExposures = new Set<string>();
  private reportedKeys = new Set<string>();
  private queue: TelemetryEvent[] = [];
  private listeners = new Set<Listener>();
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private releaseVersion = 0;
  private cacheHydrated = false;

  constructor(options: LingoPulseOptions) {
    this.project = options.project;
    this.env = options.env ?? 'prod';
    this.publishableKey = options.publishableKey;
    this.locale = normalizeLocale(options.locale) || options.locale;
    this.defaultLocale = options.defaultLocale
      ? normalizeLocale(options.defaultLocale)
      : undefined;
    this.namespaces = options.namespaces ?? ['common'];
    this.cdnBaseUrl = (options.cdnBaseUrl ?? DEFAULT_CDN_BASE).replace(/\/$/, '');
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_API_BASE).replace(/\/$/, '');
    this.applyMode = options.applyMode ?? 'next-load';
    this.seenSampleRate = options.seenSampleRate ?? 0.02;
    this.flushIntervalMs = options.flushIntervalMs ?? 10_000;
    this.maxQueueSize = options.maxQueueSize ?? 50;
    // Wrap globalThis.fetch to prevent browser "Illegal invocation" when called via `this.fetchImpl(...)`.
    this.fetchImpl =
      options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    this.sessionId = randomId('sess');
    this.anonId = options.anonId ?? this.getOrCreateAnonId();

    this.messages = this.cloneFallback(options.fallback);

    // Apply previously cached OTA snapshot immediately unless `ssrSafe` defers it to mount
    if (!options.ssrSafe) {
      this.hydrateFromStorage();
    }
    this.start();
  }

  /**
   * Hydrates the last persisted OTA snapshot from localStorage (idempotent).
   * Used by SSR-safe wrappers like `<CopyProvider>` inside a mount `useEffect`
   * so server HTML and first client render never diverge.
   */
  hydrateCache(): boolean {
    if (this.cacheHydrated) return false;
    const loaded = this.hydrateFromStorage();
    if (loaded) {
      this.notify();
    }
    return loaded;
  }

  /**
   * Starts telemetry flush timer and pagehide listener (idempotent for React StrictMode).
   */
  start(): void {
    if (typeof window === 'undefined' || this.flushTimer !== null) return;
    this.flushTimer = setInterval(() => {
      void this.flush();
    }, this.flushIntervalMs);
    window.addEventListener('pagehide', this.handlePageHide);
  }

  private get cacheKey(): string {
    return `${CACHE_PREFIX}:${this.project}:${this.env}`;
  }

  private cloneFallback(fallback?: FallbackTree): FallbackTree {
    const copy: FallbackTree = {};
    if (!fallback) return copy;
    for (const [loc, nsMap] of Object.entries(fallback)) {
      copy[loc] = {};
      for (const [ns, msgMap] of Object.entries(nsMap)) {
        copy[loc]![ns] = { ...msgMap };
      }
    }
    return copy;
  }

  private getOrCreateAnonId(): string {
    if (!hasBrowserStorage()) return randomId('anon');
    try {
      const storageKey = `${CACHE_PREFIX}:anon_id`;
      const existing = window.localStorage.getItem(storageKey);
      if (existing) return existing;
      const created = randomId('anon');
      window.localStorage.setItem(storageKey, created);
      return created;
    } catch {
      return randomId('anon');
    }
  }

  private hydrateFromStorage(): boolean {
    if (!hasBrowserStorage()) return false;
    this.cacheHydrated = true;
    try {
      const raw = window.localStorage.getItem(this.cacheKey);
      if (!raw) return false;
      const snapshot = JSON.parse(raw) as CachedSnapshot;
      this.releaseVersion = snapshot.releaseVersion ?? 0;
      this.hashes = snapshot.hashes ?? {};
      this.experiments = snapshot.activeExperiments ?? [];

      for (const [loc, nsMap] of Object.entries(snapshot.messages ?? {})) {
        if (!this.messages[loc]) this.messages[loc] = {};
        for (const [ns, msgMap] of Object.entries(nsMap)) {
          this.messages[loc]![ns] = {
            ...(this.messages[loc]![ns] ?? {}),
            ...msgMap,
          };
        }
      }
      return true;
    } catch {
      // Never break customer app on corrupt cache
      return false;
    }
  }

  private persistSnapshot(snapshot: CachedSnapshot): void {
    if (!hasBrowserStorage()) return;
    try {
      window.localStorage.setItem(this.cacheKey, JSON.stringify(snapshot));
    } catch {
      // Ignore quota or privacy mode errors
    }
  }

  private handlePageHide = (): void => {
    void this.flush(true);
  };

  setLocale(locale: string): void {
    const normalized = normalizeLocale(locale) || locale;
    if (this.locale === normalized) return;
    this.locale = normalized;
    this.notify();
  }

  getLocale(): string {
    return this.locale;
  }

  /**
   * Returns text direction (`'ltr'` or `'rtl'`) for the active locale (e.g. Arabic/Hebrew -> `'rtl'`).
   */
  getDirection(): TextDirection {
    return getLocaleDirection(this.locale);
  }

  getReleaseVersion(): number {
    return this.releaseVersion;
  }

  getApiBaseUrl(): string {
    return this.apiBaseUrl;
  }

  /**
   * Returns the raw (uninterpolated) template for in-context editing.
   */
  getRawTemplate(key: string, namespace = this.namespaces[0] ?? 'common'): string {
    const chain = getLocaleFallbackChain(this.locale, this.defaultLocale);
    for (const candidate of chain) {
      const matched = resolveBestLocale(candidate, Object.keys(this.messages));
      const val = matched ? this.messages[matched]?.[namespace]?.[key] : undefined;
      if (val !== undefined) return val;
    }
    return key;
  }

  /**
   * Applies an immediate in-memory copy update (used by Phase 3 In-Context Live Editor)
   * and notifies React subscribers so the edited copy reflects on-screen immediately.
   */
  setLocalOverride(namespace: string, key: string, value: string, locale = this.locale): void {
    if (!this.messages[locale]) this.messages[locale] = {};
    if (!this.messages[locale]![namespace]) this.messages[locale]![namespace] = {};
    this.messages[locale]![namespace]![key] = value;
    this.notify();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * Fetches latest pointer manifest and only downloads immutable bundles whose hashes changed.
   */
  async load(targetLocale = this.locale): Promise<void> {
    try {
      const manifestUrl = `${this.cdnBaseUrl}/v1/${encodeURIComponent(this.project)}/${encodeURIComponent(this.env)}/manifest.json`;
      const res = await this.fetchImpl(manifestUrl, { cache: 'default' });
      if (!res.ok) return;

      const manifest = (await res.json()) as Manifest;
      if (!this.defaultLocale && manifest.defaultLocale) {
        this.defaultLocale = normalizeLocale(manifest.defaultLocale);
      }

      const availableLocales = Object.keys(manifest.locales);
      const matchedLocale = resolveBestLocale(
        targetLocale,
        availableLocales,
        this.defaultLocale ?? manifest.defaultLocale
      );
      if (!matchedLocale) return;

      const localeEntry = manifest.locales[matchedLocale];
      if (!localeEntry) return;

      const nextMessages: FallbackTree = this.cloneFallback(this.messages);
      const nextHashes: Record<string, string> = { ...this.hashes };
      let changed = false;

      await Promise.all(
        this.namespaces.map(async (ns) => {
          const ref = localeEntry[ns];
          if (!ref) return;
          const hashKey = `${matchedLocale}:${ns}`;
          if (this.hashes[hashKey] === ref.hash) return;

          const bundleRes = await this.fetchImpl(ref.url, { cache: 'force-cache' });
          if (!bundleRes.ok) return;
          const payload = (await bundleRes.json()) as BundlePayload;

          if (!nextMessages[matchedLocale]) nextMessages[matchedLocale] = {};
          nextMessages[matchedLocale]![ns] = {
            ...(nextMessages[matchedLocale]![ns] ?? {}),
            ...payload.messages,
          };
          nextHashes[hashKey] = ref.hash;
          changed = true;
        })
      );

      const nextSnapshot: CachedSnapshot = {
        releaseVersion: manifest.releaseVersion,
        hashes: nextHashes,
        messages: nextMessages,
        activeExperiments: manifest.activeExperiments ?? [],
      };

      this.persistSnapshot(nextSnapshot);

      // Update active in-memory state only if immediate mode, or if nothing changed except metadata
      if (this.applyMode === 'immediate' && (changed || manifest.releaseVersion !== this.releaseVersion)) {
        this.messages = nextMessages;
        this.hashes = nextHashes;
        this.experiments = nextSnapshot.activeExperiments;
        this.releaseVersion = manifest.releaseVersion;
        this.notify();
      } else if (this.experiments.length === 0 && nextSnapshot.activeExperiments.length > 0) {
        this.experiments = nextSnapshot.activeExperiments;
      }
    } catch {
      // Silent fallback: never crash host app when CDN is unreachable
    }
  }

  /**
   * Resolves a localized string plus active A/B variant metadata (if enrolled).
   */
  resolve(
    key: string,
    values?: Record<string, string | number>,
    namespace = this.namespaces[0] ?? 'common'
  ): ResolvedTranslation {
    const activeExp = this.experiments.find(
      (exp) => exp.namespace === namespace && exp.stringKey === key
    );

    if (activeExp) {
      const variant = pickExperimentVariant(activeExp, this.anonId);
      const variantKeys = variant ? Object.keys(variant.messages) : [];
      const matchedVariantLocale = variant
        ? resolveBestLocale(this.locale, variantKeys, this.defaultLocale)
        : null;
      const overrideTemplate = matchedVariantLocale
        ? variant?.messages[matchedVariantLocale]
        : undefined;
      if (variant && overrideTemplate !== undefined) {
        this.experimentAssignments.set(activeExp.id, variant.key);
        this.enqueueExposure(activeExp.id, variant.key);
        return {
          text: interpolate(overrideTemplate, values, this.locale),
          experimentId: activeExp.id,
          variantKey: variant.key,
        };
      }
    }

    // Walk BCP 47 regional fallback chain (e.g. `zh-Hant-TW` -> `zh-Hant` -> `zh` -> `defaultLocale`)
    let template: string | undefined;
    const availableMsgLocales = Object.keys(this.messages);
    const fallbackChain = getLocaleFallbackChain(this.locale, this.defaultLocale);
    for (const candidate of fallbackChain) {
      const matchedKey = resolveBestLocale(candidate, availableMsgLocales);
      const nsMap: MessageMap | undefined = matchedKey
        ? this.messages[matchedKey]?.[namespace]
        : undefined;
      if (nsMap && Object.prototype.hasOwnProperty.call(nsMap, key)) {
        template = nsMap[key];
        break;
      }
    }

    this.enqueueKeySeen(namespace, key);

    return { text: interpolate(template ?? key, values, this.locale) };
  }

  t(
    key: string,
    values?: Record<string, string | number>,
    namespace = this.namespaces[0] ?? 'common'
  ): string {
    return this.resolve(key, values, namespace).text;
  }

  trackConversion(experimentId: string, metricKey = 'click'): void {
    const variantKey = this.experimentAssignments.get(experimentId);
    if (!variantKey) return;
    this.enqueue({
      type: 'experiment_conversion',
      experimentId,
      variantKey,
      locale: this.locale,
      metricKey,
      sessionId: this.sessionId,
      ts: Date.now(),
    });
  }

  reportOverflow(
    namespace: string,
    key: string,
    scrollWidth: number,
    clientWidth: number,
    path?: string
  ): void {
    this.enqueue({
      type: 'overflow',
      namespace,
      key,
      locale: this.locale,
      scrollWidth,
      clientWidth,
      path,
      ts: Date.now(),
    });
  }

  private enqueueExposure(experimentId: string, variantKey: string): void {
    const dedupeKey = `${this.sessionId}:${experimentId}:${variantKey}`;
    if (this.reportedExposures.has(dedupeKey)) return;
    this.reportedExposures.add(dedupeKey);

    this.enqueue({
      type: 'experiment_exposure',
      experimentId,
      variantKey,
      locale: this.locale,
      sessionId: this.sessionId,
      ts: Date.now(),
    });
  }

  private enqueueKeySeen(namespace: string, key: string): void {
    if (this.seenSampleRate <= 0) return;
    const dedupeKey = `${this.locale}:${namespace}:${key}`;
    if (this.reportedKeys.has(dedupeKey)) return;
    if (Math.random() > this.seenSampleRate) return;
    this.reportedKeys.add(dedupeKey);

    this.enqueue({
      type: 'key_seen',
      namespace,
      key,
      locale: this.locale,
      ts: Date.now(),
    });
  }

  private enqueue(event: TelemetryEvent): void {
    this.queue.push(event);
    if (this.queue.length >= this.maxQueueSize) {
      void this.flush();
    }
  }

  async flush(useBeacon = false): Promise<void> {
    if (this.queue.length === 0) return;
    const batch = this.queue.splice(0, this.queue.length);
    const url = `${this.apiBaseUrl}/api/v1/sdk/telemetry`;
    const body = JSON.stringify({
      project: this.project,
      env: this.env,
      publishableKey: this.publishableKey,
      events: batch,
    });

    try {
      if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([body], { type: 'application/json' });
        navigator.sendBeacon(url, blob);
        return;
      }

      await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-lp-key': this.publishableKey,
        },
        body,
        keepalive: true,
      });
    } catch {
      // Drop silently to protect host app performance and avoid unbounded memory growth
    }
  }

  destroy(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.handlePageHide);
    }
    this.listeners.clear();
  }
}
