import { resolveBestLocale } from './locale.js';
import type {
  ActiveExperiment, BundlePayload, EnvironmentName, Manifest, MessageMap,
} from './types.js';

interface CachedBundle extends BundlePayload {
  hash: string;
}

// Only CDN data belongs here. App defaults and live editor overrides are per render.
export interface Snapshot {
  releaseVersion: number;
  defaultLocale: string;
  activeExperiments: ActiveExperiment[];
  bundles: CachedBundle[];
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function messages(value: unknown): value is MessageMap {
  return record(value) && Object.values(value).every(entry => typeof entry === 'string');
}

function metadata(value: unknown): value is Omit<Snapshot, 'bundles'> {
  return record(value) && Number.isSafeInteger(value.releaseVersion) && Number(value.releaseVersion) > 0 &&
    text(value.defaultLocale) && Array.isArray(value.activeExperiments) &&
    value.activeExperiments.every(exp => record(exp) && text(exp.id) && text(exp.namespace) &&
      text(exp.stringKey) && Number.isFinite(exp.trafficPercent) && Array.isArray(exp.variants) &&
      exp.variants.every(v => record(v) && text(v.key) && Number.isFinite(v.weight) && messages(v.messages)));
}

export function parseSnapshot(raw: string): Snapshot | undefined {
  let value: Snapshot;
  try {
    value = JSON.parse(raw) as Snapshot;
  } catch {
    return;
  }
  if (!metadata(value) || !Array.isArray(value.bundles)) return;
  if (value.bundles.every(b => record(b) && b.version === value.releaseVersion && text(b.hash) &&
    text(b.locale) && text(b.namespace) && messages(b.messages))) return value;
}

export function validManifest(value: Manifest, project: string, env: EnvironmentName): boolean {
  return metadata(value) && value.schemaVersion === 1 && value.project === project && value.env === env &&
    record(value.locales) && Object.values(value.locales).every(entry =>
      record(entry) && Object.values(entry).every(ref => record(ref) && text(ref.hash) && text(ref.url)));
}

function reusable(snapshot: Snapshot | undefined, manifest: Manifest) {
  const { locales, releaseVersion } = manifest;
  if (snapshot?.releaseVersion !== releaseVersion) return [];
  return snapshot.bundles.filter(({ locale, namespace, hash }) => {
    const entry = Object.hasOwn(locales, locale) && locales[locale];
    return entry && Object.hasOwn(entry, namespace) && entry[namespace]?.hash === hash;
  });
}

// Independent providers can populate different locales of the same release.
// Share only bundles still referenced by the manifest being committed.
export function mergeCachedBundles(next: Snapshot, cached: Snapshot, manifest: Manifest): void {
  const id = (b: CachedBundle) => b.locale + ':' + b.namespace;
  const present = new Set(next.bundles.map(id));
  for (const bundle of reusable(cached, manifest)) {
    if (!present.has(id(bundle))) next.bundles.push(bundle);
  }
}

// Build in isolation. A missing reference is a deletion, a failed referenced
// download aborts the whole refresh. A rollback may legitimately lower the version.
export async function fetchSnapshot(
  manifest: Manifest, previous: Snapshot | undefined, target: string, defaultLocale: string | undefined,
  namespaces: string[], fetchImpl: typeof fetch
): Promise<Snapshot> {
  const { releaseVersion, locales, activeExperiments } = manifest;
  const locale = resolveBestLocale(target, Object.keys(locales), defaultLocale ?? manifest.defaultLocale);
  const bundles = reusable(previous, manifest);

  if (locale) {
    const entry = locales[locale]!;
    const cached = new Set(bundles.filter(b => b.locale === locale).map(b => b.namespace));
    const pending = namespaces.filter(ns => Object.hasOwn(entry, ns) && !cached.has(ns));
    const downloaded = await Promise.all(pending.map(async namespace => {
      const { url, hash } = entry[namespace]!;
      const response = await fetchImpl(url, { cache: 'force-cache' });
      if (!response.ok) throw new Error('Bundle unavailable');
      const payload: unknown = await response.json();
      if (!record(payload) || payload.version !== releaseVersion || payload.locale !== locale ||
        payload.namespace !== namespace || !messages(payload.messages)) {
        throw new Error('Bundle does not match manifest');
      }
      return { locale, namespace, version: releaseVersion, hash, messages: payload.messages };
    }));
    bundles.push(...downloaded);
  }
  return { releaseVersion, defaultLocale: manifest.defaultLocale, activeExperiments, bundles };
}
