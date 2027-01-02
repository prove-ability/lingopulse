import type {
  ActiveExperiment,
  EnvironmentName,
  EvaluatedVariantStat,
  Manifest,
  QaFinding,
} from '@lingopulse/core';

/**
 * Typed error raised when the LingoPulse API returns a non-2xx response.
 * `details` carries structured diagnostics such as 422 placeholder mismatches.
 */
export class LingoPulseApiError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'LingoPulseApiError';
    this.status = status;
    this.details = details;
  }
}

export function deliveryUnconfirmed(error: unknown): boolean {
  return error instanceof LingoPulseApiError && error.status === 409 &&
    (error.details as { code?: string } | null)?.code === 'DELIVERY_UNCONFIRMED';
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface AuthResponse {
  ok: true;
  user: AuthUser;
  token: string;
  expiresAt: string;
}

export interface ProjectSummary {
  id: string;
  orgId: string;
  name: string;
  slug: string;
  /** Public SDK project identifier. Older API responses only include slug. */
  deliveryKey?: string;
  defaultLocale: string;
  supportedLocales: string[];
  slackWebhookMasked?: string | null;
  createdAt: string;
}

export interface TranslationEntry {
  value: string;
  status: string;
  version: number;
}

export interface StringItem {
  id: string;
  namespace: string;
  key: string;
  contextNote: string | null;
  maxLength: number | null;
  placeholders: string[];
  lastSeenAt: string | null;
  updatedAt: string;
  translations: Record<string, TranslationEntry>;
  qa: {
    missingPlaceholders: Record<string, string[]>;
    findings?: Record<string, QaFinding[]>;
  };
}

export interface GlossaryTermRecord {
  id: string;
  projectId: string;
  sourceTerm: string;
  targetLocale: string | null;
  targetTerm: string | null;
  doNotTranslate: boolean;
  toneRule: string | null;
  createdAt: string;
}

export interface AiTranslateResponse {
  ok: true;
  provider?: 'gemini' | 'openai';
  model?: string;
  usedByok?: boolean;
  dryRun?: boolean;
  translatedCount: number;
  message?: string;
  results: Array<{
    keyId: string;
    key: string;
    translated: string;
    qaFindings: QaFinding[];
  }>;
}

export interface QaIssueRecord {
  id: string;
  stringKeyId: string;
  namespace: string;
  key: string;
  locale: string;
  issueType: string;
  severity: string;
  metadata: Record<string, unknown>;
  status: 'open' | 'resolved' | 'ignored';
  detectedAt: string;
  resolvedAt: string | null;
}

export interface ExperimentRecord {
  id: string;
  environmentId: string;
  environmentName: EnvironmentName;
  stringKeyId: string;
  namespace: string;
  stringKey: string;
  name: string;
  status: 'draft' | 'running' | 'paused' | 'completed';
  trafficPercent: number;
  minSamplePerVariant: number;
  winningVariantKey: string | null;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  variants: Array<{
    id: string;
    variantKey: string;
    weight: number;
    messages: Record<string, string>;
    isControl: boolean;
    stats: EvaluatedVariantStat | null;
  }>;
  evaluation: {
    minSamplePerVariant: number;
    isSampleSufficient: boolean;
    recommendedWinnerKey: string | null;
  };
}

export type ReleaseActor = {
  type: 'user' | 'secret' | 'admin';
  id: string | null;
  name: string | null;
};

export type DeliveryStatus = 'pending' | 'succeeded' | 'failed' | 'superseded';

export interface ReleaseEvent {
  id: string;
  action: 'publish' | 'rollback' | 'request' | 'approve' | 'reject';
  requestId?: string | null;
  slack?: { teamId: string; userId: string } | null;
  fromVersion: number | null;
  toVersion: number | null;
  createdAt: string;
  actor: ReleaseActor;
  notes: string | null;
  status: DeliveryStatus;
}

export interface SlackApprovals {
  available: boolean;
  enabled: boolean;
  appId: string | null;
  teamId: string | null;
  slackUserId: string | null;
}

function validSlackId(id: unknown, kind: 'A' | 'T' | 'user') {
  return typeof id === 'string' && /^[A-Z0-9]{2,32}$/.test(id) &&
    (kind === 'user' ? /^[UW]/.test(id) : id.startsWith(kind));
}

interface AuditPage {
  requestId?: string | null;
  env: EnvironmentName;
  events: ReleaseEvent[];
  nextCursor: string | null;
}

function validActor(actor: ReleaseActor) {
  return actor && ['user', 'secret', 'admin'].includes(actor.type) &&
    (actor.type === 'admin' ? actor.id === null : typeof actor.id === 'string' && !!actor.id) &&
    (actor.name === null || typeof actor.name === 'string');
}

function validEvent(event: ReleaseEvent) {
  if (!event || !validActor(event.actor)) return false;
  const { action, actor, fromVersion, toVersion, notes, requestId, status } = event;
  if (event.slack != null && ((action !== 'approve' && action !== 'reject') ||
      !validSlackId(event.slack.teamId, 'T') || !validSlackId(event.slack.userId, 'user'))) return false;
  const decision = action === 'request' || action === 'approve' || action === 'reject';
  const linked = typeof requestId === 'string' && !!requestId;
  return typeof event.id === 'string' && !!event.id && (action === 'publish' || action === 'rollback' || decision) &&
    (decision ? linked && actor.type === 'user' && (status === 'succeeded' || action === 'request' && status === 'superseded')
              : (requestId == null || action === 'publish' && linked) && ['pending', 'succeeded', 'failed', 'superseded'].includes(status)) &&
    (fromVersion === null ? action !== 'rollback' : Number.isSafeInteger(fromVersion) && fromVersion > 0 && fromVersion !== toVersion) &&
    (action === 'request' || action === 'reject' ? toVersion === null :
      toVersion !== null && Number.isSafeInteger(toVersion) && toVersion > 0) &&
    (notes === null || typeof notes === 'string') &&
    typeof event.createdAt === 'string' && Number.isFinite(Date.parse(event.createdAt));
}

export interface PendingRequest {
  id: string;
  requestedBy: ReleaseActor & { type: 'user'; id: string };
  notes: string | null;
  createdAt: string;
  stale: boolean;
}

function validRequest(request: PendingRequest) {
  return request && typeof request.id === 'string' && !!request.id &&
    validActor(request.requestedBy) && request.requestedBy.type === 'user' &&
    typeof request.stale === 'boolean' && typeof request.createdAt === 'string' &&
    Number.isFinite(Date.parse(request.createdAt)) && (request.notes === null || typeof request.notes === 'string');
}

export interface ReleaseRecord {
  publisher?: ReleaseActor | null;
  publishStatus?: DeliveryStatus | null;
  id: string;
  environmentId: string;
  environmentName: EnvironmentName;
  versionNumber: number;
  notes: string | null;
  bundleHashes: Record<string, string>;
  publishedAt: string;
  isActive: boolean;
}

export interface TranslationChange {
  namespace: string;
  key: string;
  locale: string;
  kind: 'added' | 'changed' | 'removed';
  // null means the locale/key is absent. An empty string is a saved value.
  before: string | null;
  after: string | null;
}

export interface ReleaseDiff {
  env: EnvironmentName;
  activeVersion: number | null;
  changes: TranslationChange[];
  reviewToken?: string;
}

interface ReleaseVersion {
  id: string;
  versionNumber: number;
  defaultLocale: string;
  experimentCount: number;
}

export interface VersionComparison {
  env: EnvironmentName;
  from: ReleaseVersion;
  to: ReleaseVersion;
  changes: TranslationChange[];
  experimentsChanged: boolean;
}

export type RollbackReview = VersionComparison & { reviewToken: string };

function validVersion(version: ReleaseVersion) {
  return version && typeof version.id === 'string' && !!version.id &&
    Number.isSafeInteger(version.versionNumber) && version.versionNumber > 0 &&
    typeof version.defaultLocale === 'string' && !!version.defaultLocale &&
    Number.isSafeInteger(version.experimentCount) && version.experimentCount >= 0;
}

export type ReleaseReview = ReleaseDiff & {
  reviewToken: string;
  pendingRequest: PendingRequest | null;
  defaultLocale: string;
  activeDefaultLocale: string | null;
  experimentCount: number;
  experimentsChanged: boolean;
  experiments?: ActiveExperiment[];
};

function validExperiment(exp: ActiveExperiment) {
  return exp && typeof exp.id === 'string' && typeof exp.namespace === 'string' &&
    typeof exp.stringKey === 'string' && Number.isFinite(exp.trafficPercent) && Array.isArray(exp.variants) &&
    exp.variants.every(v => v && typeof v.key === 'string' && v.messages &&
      typeof v.messages === 'object' && !Array.isArray(v.messages) &&
      Object.values(v.messages).every(message => typeof message === 'string'));
}
export type PublishInput =
  | { env: EnvironmentName; reviewToken: string; requestId: string; notes?: never }
  | { env: 'prod'; reviewToken: string; notes?: string; requestId?: never }
  | { env: 'staging' | 'dev'; reviewToken?: never; notes?: string; requestId?: never };

function validChange(c: TranslationChange) {
  if (!c || typeof c.namespace !== 'string' || typeof c.key !== 'string' || typeof c.locale !== 'string') return false;
  if (c.kind === 'added') return c.before === null && typeof c.after === 'string';
  if (c.kind === 'removed') return typeof c.before === 'string' && c.after === null;
  return c.kind === 'changed' && typeof c.before === 'string' && typeof c.after === 'string';
}

export type ApiKeyType = 'publishable' | 'secret' | 'cli_read' | 'cli_write';

export interface ApiKeyRecord {
  id: string;
  name: string;
  keyType: ApiKeyType;
  keyPrefix: string;
  environmentId: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export type CreateKeyInput = { name: string } & (
  | { keyType: 'publishable' | 'secret'; envTag?: 'live' | 'stg' | 'dev' }
  | { keyType: 'cli_read' | 'cli_write'; envTag?: never }
);

export interface CreateKeyResponse {
  ok: true;
  key: Pick<ApiKeyRecord, 'id' | 'name' | 'keyType' | 'keyPrefix' | 'createdAt'>;
  rawKey: string;
}

export interface OrgMemberRecord {
  id: string;
  userId: string;
  email: string;
  role: 'owner' | 'admin' | 'editor' | 'viewer';
  createdAt: string;
}

export interface BootstrapResponse {
  ok: true;
  project: ProjectSummary;
  keys: {
    publishableKey: string;
    secretKey: string;
    warning: string;
  };
}

export interface PublishResponse {
  ok: true;
  release: {
    id: string;
    versionNumber: number;
    publishedAt: string;
  };
  manifest: Manifest;
}

export interface BrowserSession {
  user: AuthUser;
  expiresAt: string;
}

export interface ApiClientConfig {
  /** Leave empty in Vite dev to use the `/api` -> `127.0.0.1:8787` proxy. */
  baseUrl?: string;
  token: string;
  fetchImpl?: typeof fetch;
  /** Pin each cookie-authenticated request to the account that opened the editor. */
  sessionUserId?: string;
  onSessionExpired?: () => void;
  onProjectAccessLost?: (projectId: string) => void;
}

/**
 * Strict TypeScript client for the LingoPulse Hono Workers API.
 *
 * NOTE for maintainers/agents:
 * - Dashboard sessions and admin tokens are distinct from project API keys.
 * - Only keep newly issued keys in the settings view until the user dismisses them.
 */
export class LingoPulseApiClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;
  private readonly sessionUserId?: string;
  private readonly onSessionExpired?: () => void;
  private readonly onProjectAccessLost?: ApiClientConfig['onProjectAccessLost'];

  constructor(config: ApiClientConfig) {
    this.baseUrl = (config.baseUrl ?? '').replace(/\/$/, '');
    this.token = config.token.trim();
    this.sessionUserId = config.sessionUserId;
    this.onSessionExpired = config.onSessionExpired;
    this.onProjectAccessLost = config.onProjectAccessLost;
    if (this.token && this.sessionUserId) throw new Error('Ambiguous authentication');
    // Wrap globalThis.fetch to avoid "Failed to execute 'fetch' on 'Window': Illegal invocation"
    // when invoked as a method (`this.fetchImpl(...)`) in browsers.
    this.fetchImpl =
      config.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
    signal?: AbortSignal
  ): Promise<T> {
    const headers: Record<string, string> = {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...extraHeaders,
    };
    if (this.sessionUserId) headers['X-LingoPulse-Session'] = this.sessionUserId;
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers,
      credentials: headers['X-LingoPulse-Session'] ? 'include' : 'omit',
      redirect: 'error',
      signal,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }

    if (!res.ok) {
      if (res.status === 401 && this.sessionUserId) this.onSessionExpired?.();
      // Viewer restrictions are also 403s. Only evict the project named by this request.
      if (res.status === 403) {
        const details = parsed?.details as { code?: unknown; projectId?: unknown } | undefined;
        const target = /^\/api\/v1\/projects\/([^/?]+)/.exec(path)?.[1];
        if (details?.code === 'PROJECT_MEMBERSHIP_REQUIRED' && typeof details.projectId === 'string' &&
            target === encodeURIComponent(details.projectId)) {
          this.onProjectAccessLost?.(details.projectId);
        }
      }
      const msg =
        (typeof parsed?.error === 'string' && parsed.error) ||
        `HTTP ${res.status} error`;
      throw new LingoPulseApiError(msg, res.status, parsed?.details);
    }

    return parsed as T;
  }

  async getAuthProviders(): Promise<{ email: boolean; google: boolean }> {
    return this.request<{ ok: true; email: boolean; google: boolean }>(
      'GET',
      '/api/v1/auth/providers'
    );
  }

  async signup(input: {
    email: string;
    password: string;
    name?: string;
  }): Promise<AuthResponse> {
    return this.request<AuthResponse>('POST', '/api/v1/auth/signup', input);
  }

  async login(input: { email: string; password: string }): Promise<AuthResponse> {
    return this.request<AuthResponse>('POST', '/api/v1/auth/login', input);
  }

  startBrowserSession(): Promise<BrowserSession> {
    return this.request('POST', '/api/v1/auth/browser-session', undefined, { 'X-LingoPulse-Session': 'start' });
  }

  async restoreBrowserSession(): Promise<BrowserSession | null> {
    const session = await this.request<BrowserSession | { user: null }>(
      'POST', '/api/v1/auth/browser-session/restore', undefined, { 'X-LingoPulse-Session': 'restore' }
    );
    return session.user === null ? null : session;
  }

  endBrowserSession(): Promise<void> {
    return this.request('DELETE', '/api/v1/auth/browser-session');
  }

  async me(): Promise<AuthUser> {
    const res = await this.request<{ ok: true; user: AuthUser }>('GET', '/api/v1/auth/me');
    return res.user;
  }

  async listProjects(signal?: AbortSignal): Promise<ProjectSummary[]> {
    const res = await this.request<{ ok: true; projects: ProjectSummary[] }>(
      'GET',
      '/api/v1/admin/projects', undefined, undefined, signal
    );
    return res.projects;
  }

  async bootstrapProject(input: {
    orgSlug: string;
    orgName?: string;
    projectSlug: string;
    projectName?: string;
    defaultLocale?: string;
    supportedLocales?: string[];
  }): Promise<BootstrapResponse> {
    return this.request<BootstrapResponse>('POST', '/api/v1/admin/bootstrap', input);
  }

  async updateProject(
    projectId: string,
    input: {
      name?: string;
      defaultLocale?: string;
      supportedLocales?: string[];
      allowedOrigins?: string[];
      slackWebhookUrl?: string | null;
    }
  ): Promise<ProjectSummary> {
    const res = await this.request<{ ok: true; project: ProjectSummary }>(
      'PATCH',
      `/api/v1/projects/${projectId}`,
      input
    );
    return res.project;
  }

  async testSlackWebhook(projectId: string): Promise<{ sent: boolean }> {
    return this.request<{ ok: true; sent: boolean }>(
      'POST',
      `/api/v1/projects/${projectId}/webhooks/slack/test`
    );
  }

  async seedSampleStrings(projectId: string): Promise<{ seededCount: number }> {
    return this.request<{ ok: true; seededCount: number }>(
      'POST',
      `/api/v1/projects/${projectId}/seed-sample`
    );
  }

  async getStrings(projectId: string, namespace?: string): Promise<StringItem[]> {
    const query = namespace ? `?namespace=${encodeURIComponent(namespace)}` : '';
    const res = await this.request<{ ok: true; items: StringItem[] }>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectId)}/strings${query}`
    );
    return res.items;
  }

  async upsertString(
    projectId: string,
    input: {
      namespace?: string;
      key: string;
      contextNote?: string;
      translations: Record<string, string>;
    }
  ): Promise<{ ok: true; id: string; namespace: string; key: string }> {
    return this.request(
      'PUT',
      `/api/v1/projects/${encodeURIComponent(projectId)}/strings`,
      input
    );
  }

  async archiveString(projectId: string, keyId: string): Promise<void> {
    await this.request(
      'DELETE',
      `/api/v1/projects/${encodeURIComponent(projectId)}/strings/${encodeURIComponent(keyId)}`
    );
  }

  async importJson(
    projectId: string,
    input: { locale: string; namespace: string; messages: Record<string, unknown> }
  ): Promise<{ ok: true; imported: number }> {
    return this.request(
      'POST',
      `/api/v1/projects/${encodeURIComponent(projectId)}/import`,
      input
    );
  }

  async getReleases(projectId: string, env?: EnvironmentName): Promise<ReleaseRecord[]> {
    const query = env ? `?env=${encodeURIComponent(env)}` : '';
    const res = await this.request<{ ok: true; releases: ReleaseRecord[] }>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectId)}/releases${query}`
    );
    return res.releases;
  }

  async getReleaseAudit(projectId: string, env: EnvironmentName, cursor?: string, requestId?: string): Promise<AuditPage> {
    const query = new URLSearchParams({ env });
    if (cursor) query.set('cursor', cursor);
    if (requestId) query.set('requestId', requestId);
    const page = await this.request<AuditPage & { ok: true }>(
      'GET', `/api/v1/projects/${encodeURIComponent(projectId)}/releases/audit?${query}`
    );
    if (!page?.ok || page.env !== env || !Array.isArray(page.events) || !page.events.every(validEvent) ||
        (requestId && (page.requestId !== requestId || page.events.some(event => event.requestId !== requestId))) ||
        (page.nextCursor !== null && (typeof page.nextCursor !== 'string' || !page.nextCursor ||
          !page.events.length || page.nextCursor === cursor))) {
      throw new Error('Invalid release audit page');
    }
    return page;
  }

  get slackInteractionUrl() {
    const origin = this.baseUrl || (typeof window === 'undefined' ? '' : window.location.origin);
    return origin + '/api/v1/slack/interactions';
  }

  async slackApprovals(
    projectId: string, action?: { enabled: boolean } | { code: string } | { unlink: true }
  ): Promise<SlackApprovals> {
    const path = `/api/v1/projects/${encodeURIComponent(projectId)}/slack/approvals`;
    const method = !action ? 'GET' : 'enabled' in action ? 'PUT' : 'code' in action ? 'POST' : 'DELETE';
    const linking = method === 'POST' || method === 'DELETE';
    const result = await this.request<SlackApprovals & { ok: true }>(
      method, linking ? path + '/link' : path, method === 'DELETE' ? {} : action
    );
    if (!result?.ok || typeof result.available !== 'boolean' || typeof result.enabled !== 'boolean' ||
        (result.appId !== null && !validSlackId(result.appId, 'A')) ||
        (result.teamId !== null && !validSlackId(result.teamId, 'T')) ||
        (result.slackUserId !== null && !validSlackId(result.slackUserId, 'user'))) {
      throw new Error('Invalid Slack approval settings');
    }
    return result;
  }

  async getPendingRequest(projectId: string, env: EnvironmentName) {
    const res = await this.request<{ ok: true; env: EnvironmentName; request: PendingRequest | null }>(
      'GET', `/api/v1/projects/${encodeURIComponent(projectId)}/releases/requests?env=${env}`
    );
    if (!res?.ok || res.env !== env || (res.request !== null && !validRequest(res.request))) {
      throw new Error('Invalid pending release request');
    }
    return res.request;
  }

  async requestRelease(projectId: string, env: EnvironmentName, reviewToken: string, notes?: string) {
    const res = await this.request<{ ok: true; request: PendingRequest }>(
      'POST', `/api/v1/projects/${encodeURIComponent(projectId)}/releases/requests`,
      { env, reviewToken, notes: notes?.trim() || undefined }
    );
    if (!res?.ok || !validRequest(res.request)) throw new Error('Invalid release request');
    return res.request;
  }

  async rejectRelease(projectId: string, requestId: string, notes?: string) {
    return this.request<{ ok: true }>(
      'POST', `/api/v1/projects/${encodeURIComponent(projectId)}/releases/requests/${encodeURIComponent(requestId)}/reject`,
      { notes: notes?.trim() || undefined }
    );
  }

  async getReleaseDiff(projectId: string, env: EnvironmentName): Promise<ReleaseReview> {
    const result = await this.request<ReleaseReview & { ok: true }>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectId)}/releases/diff?env=${encodeURIComponent(env)}`
    );
    if (!result?.ok || result.env !== env || !Array.isArray(result.changes) || !result.changes.every(validChange) ||
        typeof result.reviewToken !== 'string' || !/^[0-9a-f]{64}$/.test(result.reviewToken) ||
        !result.defaultLocale || typeof result.defaultLocale !== 'string' ||
        (result.activeDefaultLocale !== null && typeof result.activeDefaultLocale !== 'string') ||
        !Number.isSafeInteger(result.experimentCount) || result.experimentCount < 0 ||
        typeof result.experimentsChanged !== 'boolean' ||
        ((result.experimentCount > 0 || result.experiments !== undefined) &&
          (!Array.isArray(result.experiments) || result.experiments.length !== result.experimentCount ||
            !result.experiments.every(validExperiment))) ||
        (result.pendingRequest !== null && !validRequest(result.pendingRequest)) ||
        (result.activeVersion !== null && !Number.isInteger(result.activeVersion))) {
      throw new Error('Invalid release comparison');
    }
    return result;
  }

  async publishRelease(projectId: string, input: PublishInput): Promise<PublishResponse> {
    return this.request<PublishResponse>(
      'POST',
      `/api/v1/projects/${encodeURIComponent(projectId)}/releases`,
      input
    );
  }

  compareReleases(projectId: string, env: EnvironmentName, from: 'active', to: string): Promise<RollbackReview>;
  compareReleases(projectId: string, env: EnvironmentName, from: string, to: string): Promise<VersionComparison>;
  async compareReleases(projectId: string, env: EnvironmentName, from: string, to: string): Promise<VersionComparison> {
    const query = new URLSearchParams({ env, from, to });
    const result = await this.request<VersionComparison & { ok: true; reviewToken?: string }>(
      'GET', `/api/v1/projects/${encodeURIComponent(projectId)}/releases/compare?${query}`
    );
    if (!result?.ok || result.env !== env || !validVersion(result.from) || !validVersion(result.to) ||
        result.to.id !== to || result.from.id === to || result.from.versionNumber === result.to.versionNumber ||
        typeof result.experimentsChanged !== 'boolean' || !Array.isArray(result.changes) || !result.changes.every(validChange) ||
        (from === 'active' ? typeof result.reviewToken !== 'string' || !/^[0-9a-f]{64}$/.test(result.reviewToken)
                           : result.from.id !== from)) {
      throw new Error('Invalid version comparison');
    }
    return result;
  }

  async rollbackRelease(
    projectId: string,
    releaseId: string,
    reviewToken: string,
    notes?: string
  ): Promise<{ ok: true; rolledBackTo: number }> {
    return this.request(
      'POST',
      `/api/v1/projects/${encodeURIComponent(projectId)}/releases/${encodeURIComponent(releaseId)}/rollback`,
      { reviewToken, notes: notes?.trim() || undefined }
    );
  }

  async listKeys(projectId: string): Promise<ApiKeyRecord[]> {
    const res = await this.request<{ ok: true; keys: ApiKeyRecord[] }>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectId)}/keys`
    );
    return res.keys;
  }

  async createKey(
    projectId: string,
    input: CreateKeyInput
  ): Promise<CreateKeyResponse> {
    return this.request(
      'POST',
      `/api/v1/projects/${encodeURIComponent(projectId)}/keys`,
      input
    );
  }

  async revokeKey(projectId: string, keyId: string): Promise<void> {
    await this.request(
      'DELETE',
      `/api/v1/projects/${encodeURIComponent(projectId)}/keys/${encodeURIComponent(keyId)}`
    );
  }

  async listGlossary(projectId: string): Promise<GlossaryTermRecord[]> {
    const res = await this.request<{ ok: true; terms: GlossaryTermRecord[] }>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectId)}/glossary`
    );
    return res.terms;
  }

  async createGlossaryTerm(
    projectId: string,
    input: {
      sourceTerm: string;
      targetLocale?: string | null;
      targetTerm?: string | null;
      doNotTranslate?: boolean;
      toneRule?: string | null;
    }
  ): Promise<GlossaryTermRecord> {
    const res = await this.request<{ ok: true; term: GlossaryTermRecord }>(
      'POST',
      `/api/v1/projects/${encodeURIComponent(projectId)}/glossary`,
      input
    );
    return res.term;
  }

  async deleteGlossaryTerm(projectId: string, termId: string): Promise<void> {
    await this.request(
      'DELETE',
      `/api/v1/projects/${encodeURIComponent(projectId)}/glossary/${encodeURIComponent(termId)}`
    );
  }

  async aiTranslate(
    projectId: string,
    input: {
      targetLocale: string;
      provider: 'gemini' | 'openai';
      toneRule?: string;
      dryRun?: boolean;
      byokKey?: string;
    }
  ): Promise<AiTranslateResponse> {
    const extraHeaders: Record<string, string> = {};
    if (input.byokKey?.trim()) {
      extraHeaders['x-lp-ai-key'] = input.byokKey.trim();
    }
    return this.request<AiTranslateResponse>(
      'POST',
      `/api/v1/projects/${encodeURIComponent(projectId)}/ai/translate`,
      {
        targetLocale: input.targetLocale,
        provider: input.provider,
        toneRule: input.toneRule,
        dryRun: input.dryRun,
      },
      extraHeaders
    );
  }

  async createEditSession(
    projectId: string,
    input: { allowedOrigin?: string; ttlSeconds?: number } = {}
  ): Promise<{ ok: true; token: string; expiresAt: string }> {
    return this.request(
      'POST',
      `/api/v1/projects/${encodeURIComponent(projectId)}/edit-sessions`,
      input
    );
  }

  async listQaIssues(
    projectId: string,
    status: 'open' | 'resolved' | 'ignored' | 'all' = 'open'
  ): Promise<QaIssueRecord[]> {
    const res = await this.request<{ ok: true; issues: QaIssueRecord[] }>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectId)}/qa/issues?status=${encodeURIComponent(status)}`
    );
    return res.issues;
  }

  async updateQaIssueStatus(
    projectId: string,
    issueId: string,
    status: 'open' | 'resolved' | 'ignored'
  ): Promise<void> {
    await this.request(
      'PATCH',
      `/api/v1/projects/${encodeURIComponent(projectId)}/qa/issues/${encodeURIComponent(issueId)}`,
      { status }
    );
  }

  async listExperiments(
    projectId: string,
    env?: EnvironmentName
  ): Promise<ExperimentRecord[]> {
    const query = env ? `?env=${encodeURIComponent(env)}` : '';
    const res = await this.request<{ ok: true; experiments: ExperimentRecord[] }>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectId)}/experiments${query}`
    );
    return res.experiments;
  }

  async createExperiment(
    projectId: string,
    input: {
      env: EnvironmentName;
      stringKeyId: string;
      name: string;
      trafficPercent: number;
      minSamplePerVariant: number;
      variants: Array<{
        variantKey: string;
        weight: number;
        messages: Record<string, string>;
        isControl: boolean;
      }>;
    }
  ): Promise<void> {
    await this.request(
      'POST',
      `/api/v1/projects/${encodeURIComponent(projectId)}/experiments`,
      input
    );
  }

  async updateExperimentStatus(
    projectId: string,
    expId: string,
    status: 'draft' | 'running' | 'paused' | 'completed'
  ): Promise<void> {
    await this.request(
      'PATCH',
      `/api/v1/projects/${encodeURIComponent(projectId)}/experiments/${encodeURIComponent(expId)}/status`,
      { status }
    );
  }

  async promoteExperimentWinner(
    projectId: string,
    expId: string,
    variantKey: string
  ): Promise<void> {
    await this.request(
      'POST',
      `/api/v1/projects/${encodeURIComponent(projectId)}/experiments/${encodeURIComponent(expId)}/promote`,
      { variantKey }
    );
  }

  async listMembers(projectId: string): Promise<OrgMemberRecord[]> {
    const res = await this.request<{ ok: true; members: OrgMemberRecord[] }>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectId)}/members`
    );
    return res.members;
  }

  async inviteMember(
    projectId: string,
    input: { email: string; role: 'admin' | 'editor' | 'viewer' }
  ): Promise<{ ok: true; member: OrgMemberRecord; pendingSignup: boolean }> {
    return this.request(
      'POST',
      `/api/v1/projects/${encodeURIComponent(projectId)}/members`,
      input
    );
  }

  async updateMemberRole(
    projectId: string,
    memberId: string,
    role: 'admin' | 'editor' | 'viewer'
  ): Promise<void> {
    await this.request(
      'PATCH',
      `/api/v1/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(memberId)}`,
      { role }
    );
  }

  async removeMember(projectId: string, memberId: string): Promise<void> {
    await this.request(
      'DELETE',
      `/api/v1/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(memberId)}`
    );
  }
}
