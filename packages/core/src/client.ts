import { pickExperimentVariant } from './bucket.js';
import { interpolate } from './interpolate.js';
import { missingPlaceholders } from './qa.js';
import {
  getLocaleDirection,
  getLocaleFallbackChain,
  normalizeLocale,
  resolveBestLocale,
  type TextDirection,
} from './locale.js';
import { fetchSnapshot, parseSnapshot, validManifest, type Snapshot } from './snapshot.js';
import { beginRefresh } from './snapshotCache.js';
import type {
  ActiveExperiment,
  ApplyMode,
  EnvironmentName,
  FallbackTree,
  LingoPulseOptions,
  Manifest,
  ResolvedTranslation,
  TelemetryEvent,
} from './types.js';

const DEFAULT_CDN_BASE = 'https://lingopulse-cdn.proveailab.dev';
const DEFAULT_API_BASE = 'https://lingopulse-api.proveailab.dev';
const LEGACY_PREFIX = 'lp_cache_v1';

type Listener = () => void;

// Eligibility must be the same for every bucket. Never use the project's
// default language to enroll a visitor, even if ordinary strings fall back to it.
function experimentCopy(exp: ActiveExperiment, locale: string, source: string, anonId: string) {
  for (const candidate of getLocaleFallbackChain(locale)) {
    const templates = exp.variants.map(({ messages }) => {
      const tag = Object.keys(messages).find(key => normalizeLocale(key) === candidate);
      return tag && messages[tag];
    });
    if (templates.every(template => template === undefined)) continue;
    // Protect users of already published manifests from incomplete variants.
    if (templates.some(template => !template?.trim() || missingPlaceholders(source, template).length)) return;
    const variant = pickExperimentVariant(exp, anonId);
    if (variant) return { template: templates[exp.variants.indexOf(variant)]!, variantKey: variant.key };
    return;
  }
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
  private readonly fallback: FallbackTree;
  private readonly configuredDefault?: string;
  private messages: FallbackTree;
  // May be newer than the visible render in next-load mode.
  private latest?: Snapshot;
  private loadGeneration = 0;
  private experiments: ActiveExperiment[] = [];
  private experimentAssignments = new Map<string, { template: string; variantKey: string }>();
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
    this.configuredDefault = options.defaultLocale ? normalizeLocale(options.defaultLocale) : undefined;
    this.defaultLocale = this.configuredDefault;
    this.namespaces = Array.from(new Set(options.namespaces ?? ['common']));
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

    this.fallback = this.cloneFallback(options.fallback);
    this.messages = this.cloneFallback(this.fallback);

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
    return `lp_cache_v2:${encodeURIComponent(this.cdnBaseUrl)}:${this.project}:${this.env}`;
  }

  private cloneFallback(fallback?: FallbackTree): FallbackTree {
    const copy: FallbackTree = Object.create(null);
    if (!fallback) return copy;
    for (const [loc, nsMap] of Object.entries(fallback)) {
      copy[loc] = Object.create(null);
      for (const [ns, msgMap] of Object.entries(nsMap)) {
        copy[loc]![ns] = { ...msgMap };
      }
    }
    return copy;
  }

  private getOrCreateAnonId(): string {
    if (typeof window === 'undefined') return randomId('anon');
    try {
      const storageKey = `${LEGACY_PREFIX}:anon_id`;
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
    if (typeof window === 'undefined') return false;
    this.cacheHydrated = true;
    try {
      // v0.2.0 merged fallback, overrides and obsolete keys. Its hashes cannot
      // prove ownership, so never render or reuse those entries, even offline.
      const raw = window.localStorage.getItem(this.cacheKey);
      const snapshot = raw && parseSnapshot(raw);
      if (!snapshot) return false;
      this.latest = snapshot;
      this.activate(snapshot);
      return true;
    } catch {
      return false;
    }
  }

  private activate(snapshot: Snapshot): void {
    const tree = this.cloneFallback(this.fallback);
    for (const { locale, namespace, messages } of snapshot.bundles) {
      const entry = tree[locale] ??= Object.create(null);
      entry[namespace] = { ...entry[namespace], ...messages };
    }
    this.messages = tree;
    this.defaultLocale = this.configuredDefault ?? normalizeLocale(snapshot.defaultLocale);
    this.experiments = snapshot.activeExperiments;
    this.experimentAssignments.clear();
    this.releaseVersion = snapshot.releaseVersion;
  }

  private handlePageHide = (): void => {
    void this.flush(true);
  };

  setLocale(locale: string): void {
    const normalized = normalizeLocale(locale) || locale;
    if (this.locale === normalized) return;
    this.locale = normalized;
    this.experimentAssignments.clear();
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
      const values = matched ? this.messages[matched]?.[namespace] : undefined;
      if (values && Object.hasOwn(values, key)) return values[key]!;
    }
    return key;
  }

  /**
   * Applies an immediate in-memory copy update (used by Phase 3 In-Context Live Editor)
   * and notifies React subscribers so the edited copy reflects on-screen immediately.
   */
  setLocalOverride(namespace: string, key: string, value: string, locale = this.locale): void {
    const entry = this.messages[locale] ??= Object.create(null);
    entry[namespace] = { ...entry[namespace], [key]: value };
    for (const exp of this.experiments) {
      if (exp.namespace === namespace && exp.stringKey === key) this.experimentAssignments.delete(exp.id);
    }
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
   * Only the most recent load may commit. Compare request order, never version
   * numbers: a later request for a lower release is a valid rollback.
   */
  async load(targetLocale = this.locale): Promise<void> {
    const generation = ++this.loadGeneration;
    const refresh = beginRefresh(this.cacheKey);
    try {
      const manifestUrl = `${this.cdnBaseUrl}/v1/${encodeURIComponent(this.project)}/${encodeURIComponent(this.env)}/manifest.json`;
      const res = await this.fetchImpl(manifestUrl, { cache: 'default' });
      if (!res.ok) return;
      const manifest = (await res.json()) as Manifest;
      if (generation !== this.loadGeneration || !validManifest(manifest, this.project, this.env)) return;

      const previous = this.latest;
      const next = await fetchSnapshot(
        manifest, previous, targetLocale, this.configuredDefault, this.namespaces, this.fetchImpl
      );
      if (generation !== this.loadGeneration) return;
      if (!refresh.commit(next, manifest, `${LEGACY_PREFIX}:${this.project}:${this.env}`)) return;
      this.cacheHydrated = true;
      this.latest = next;

      // Keep the current render, default locale and experiments together.
      if (this.applyMode === 'next-load') return;
      if (previous?.releaseVersion === next.releaseVersion &&
          previous.bundles.length === next.bundles.length &&
          previous.bundles.every((bundle, index) => bundle === next.bundles[index])) return;
      this.activate(next);
      this.notify();
    } catch {
      // No partial bundle set has been committed. Keep the last working snapshot.
    } finally {
      refresh.finish();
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
    const template = this.getRawTemplate(key, namespace);
    for (const exp of this.experiments) {
      if (exp.namespace !== namespace || exp.stringKey !== key) continue;
      const copy = this.experimentAssignments.get(exp.id) ??
        experimentCopy(exp, this.locale, template, this.anonId);
      if (!copy) continue;
      this.experimentAssignments.set(exp.id, copy);
      this.enqueueExposure(exp.id, copy.variantKey);
      return {
        text: interpolate(copy.template, values, this.locale),
        experimentId: exp.id,
        variantKey: copy.variantKey,
      };
    }

    this.enqueueKeySeen(namespace, key);

    return { text: interpolate(template, values, this.locale) };
  }

  t(
    key: string,
    values?: Record<string, string | number>,
    namespace = this.namespaces[0] ?? 'common'
  ): string {
    return this.resolve(key, values, namespace).text;
  }

  trackConversion(experimentId: string, metricKey = 'click'): void {
    const variantKey = this.experimentAssignments.get(experimentId)?.variantKey;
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
    const dedupeKey = `${this.sessionId}:${experimentId}:${variantKey}:${this.locale}`;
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
    ++this.loadGeneration;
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
