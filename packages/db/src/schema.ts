import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const organizations = pgTable('organizations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  plan: text('plan').notNull().default('free'),
  aiCreditsUsed: integer('ai_credits_used').notNull().default(0),
  aiCreditsLimit: integer('ai_credits_limit').notNull().default(1000),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const orgMembers = pgTable(
  'org_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    email: text('email').notNull(),
    role: text('role').notNull().default('editor'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.orgId, t.userId)]
);

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    deliveryKey: text('delivery_key').notNull().unique(),
    defaultLocale: text('default_locale').notNull().default('ko'),
    supportedLocales: text('supported_locales').array().notNull().default(['ko', 'en']),
    allowedOrigins: text('allowed_origins').array().notNull().default([]),
    slackWebhookUrl: text('slack_webhook_url'),
    byokProvider: text('byok_provider'),
    byokKeyEncrypted: text('byok_key_encrypted'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique().on(t.orgId, t.slug),
    check('projects_delivery_key_check', sql`${t.deliveryKey} ~ '^[A-Za-z0-9_-]+$'`),
  ]
);

export const environments = pgTable(
  'environments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    activeReleaseId: uuid('active_release_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.projectId, t.name)]
);

export const apiKeyTypes = ['publishable', 'secret', 'cli_read', 'cli_write'] as const;
export type ApiKeyType = (typeof apiKeyTypes)[number];

export const apiKeys = pgTable('api_keys', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  environmentId: uuid('environment_id').references(() => environments.id, {
    onDelete: 'cascade',
  }),
  name: text('name').notNull(),
  keyType: text('key_type', { enum: apiKeyTypes }).notNull(),
  keyPrefix: text('key_prefix').notNull(),
  keyHash: text('key_hash').notNull().unique(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('api_keys_key_type_check', sql`${t.keyType} IN ('publishable', 'secret', 'cli_read', 'cli_write')`),
  check('api_keys_cli_project_scope', sql`${t.keyType} NOT IN ('cli_read', 'cli_write') OR ${t.environmentId} IS NULL`),
]);

export const namespaces = pgTable(
  'namespaces',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.projectId, t.name)]
);

export const stringKeys = pgTable(
  'string_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    namespaceId: uuid('namespace_id')
      .notNull()
      .references(() => namespaces.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    contextNote: text('context_note'),
    maxLength: integer('max_length'),
    placeholders: jsonb('placeholders').$type<string[]>().notNull().default([]),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    isArchived: boolean('is_archived').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.namespaceId, t.key)]
);

export const translations = pgTable(
  'translations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    stringKeyId: uuid('string_key_id')
      .notNull()
      .references(() => stringKeys.id, { onDelete: 'cascade' }),
    locale: text('locale').notNull(),
    value: text('value').notNull(),
    status: text('status').notNull().default('draft'),
    version: integer('version').notNull().default(1),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.stringKeyId, t.locale)]
);

export const releases = pgTable(
  'releases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    environmentId: uuid('environment_id')
      .notNull()
      .references(() => environments.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    manifestJson: jsonb('manifest_json').notNull(),
    bundleHashes: jsonb('bundle_hashes').$type<Record<string, string>>().notNull(),
    notes: text('notes'),
    publishedBy: uuid('published_by'),
    publishedAt: timestamp('published_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.environmentId, t.versionNumber)]
);

export const releaseSnapshots = pgTable(
  'release_snapshots',
  {
    releaseId: uuid('release_id')
      .notNull()
      .references(() => releases.id, { onDelete: 'cascade' }),
    namespaceName: text('namespace_name').notNull(),
    locale: text('locale').notNull(),
    messages: jsonb('messages').$type<Record<string, string>>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.releaseId, t.namespaceName, t.locale] })]
);

export const releaseAuditEvents = pgTable(
  'release_audit_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    environmentId: uuid('environment_id')
      .notNull()
      .references(() => environments.id, { onDelete: 'cascade' }),
    action: text('action', { enum: ['publish', 'rollback'] }).notNull(),
    fromVersion: integer('from_version'),
    toVersion: integer('to_version').notNull(),
    actorType: text('actor_type', { enum: ['user', 'secret', 'admin'] }).notNull(),
    actorId: uuid('actor_id'),
    actorName: text('actor_name'),
    notes: text('notes'),
    status: text('status', { enum: ['pending', 'succeeded', 'failed', 'superseded'] }).notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).default(sql`clock_timestamp()`).notNull(),
  },
  (t) => [
    index('idx_release_audit_history').on(t.environmentId, t.createdAt.desc(), t.id.desc()),
    uniqueIndex('idx_release_audit_publish').on(t.environmentId, t.toVersion).where(sql`${t.action} = 'publish'`),
    check('release_audit_events_action_check', sql`${t.action} IN ('publish', 'rollback')`),
    check('release_audit_events_actor_type_check', sql`${t.actorType} IN ('user', 'secret', 'admin')`),
    check('release_audit_events_notes_check', sql`char_length(${t.notes}) <= 500`),
    check('release_audit_events_status_check', sql`${t.status} IN ('pending', 'succeeded', 'failed', 'superseded')`),
    check('release_audit_actor', sql`
      (${t.actorType} = 'admin') = (${t.actorId} IS NULL) AND (${t.actorType} = 'user' OR ${t.actorName} IS NULL)
    `),
    check('release_audit_versions', sql`
      ${t.toVersion} > 0 AND (${t.fromVersion} IS NULL OR (${t.fromVersion} > 0 AND ${t.fromVersion} <> ${t.toVersion}))
      AND (${t.action} = 'publish' OR ${t.fromVersion} IS NOT NULL)
    `),
  ]
);

export const releaseRequests = pgTable(
  'release_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    environmentId: uuid('environment_id').notNull().references(() => environments.id, { onDelete: 'cascade' }),
    reviewToken: text('review_token').notNull(),
    fromVersion: integer('from_version'),
    requestedBy: uuid('requested_by').notNull(),
    requesterName: text('requester_name'),
    notes: text('notes'),
    requestedAt: timestamp('requested_at', { withTimezone: true }).default(sql`clock_timestamp()`).notNull(),
    decision: text('decision', { enum: ['approve', 'reject', 'superseded'] }),
    decisionId: uuid('decision_id').unique(),
    decidedBy: uuid('decided_by'),
    reviewerName: text('reviewer_name'),
    decisionNotes: text('decision_notes'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    approvedVersion: integer('approved_version'),
    decisionSlackTeamId: text('decision_slack_team_id'),
    decisionSlackUserId: text('decision_slack_user_id'),
  },
  (t) => [
    unique().on(t.environmentId, t.approvedVersion),
    uniqueIndex('idx_release_requests_pending').on(t.environmentId).where(sql`${t.decision} IS NULL`),
    index('idx_release_requests_history').on(t.environmentId, t.requestedAt.desc(), t.id.desc()),
    index('idx_release_decisions_history').on(t.environmentId, t.decidedAt.desc(), t.decisionId.desc())
      .where(sql`${t.decisionId} IS NOT NULL`),
    check('release_requests_review_token_check', sql`${t.reviewToken} ~ '^[a-f0-9]{64}$'`),
    check('release_requests_from_version_check', sql`${t.fromVersion} > 0`),
    check('release_requests_notes_check', sql`char_length(${t.notes}) <= 500`),
    check('release_requests_decision_check', sql`${t.decision} IN ('approve', 'reject', 'superseded')`),
    check('release_requests_decision_notes_check', sql`char_length(${t.decisionNotes}) <= 500`),
    check('release_requests_approved_version_check', sql`${t.approvedVersion} > 0`),
    check('release_request_slack_decision', sql`
      (${t.decisionSlackTeamId} IS NULL) = (${t.decisionSlackUserId} IS NULL)
      AND (${t.decisionSlackTeamId} IS NULL OR (
        ${t.decisionId} IS NOT NULL AND ${t.decisionSlackTeamId} ~ '^T[A-Z0-9]{1,31}$'
        AND ${t.decisionSlackUserId} ~ '^[UW][A-Z0-9]{1,31}$'
      ))
    `),
    check('release_request_decision', sql`
      (${t.decision} IS NULL) = (${t.decidedAt} IS NULL)
      AND COALESCE(${t.decision} IN ('approve', 'reject'), false) = (${t.decidedBy} IS NOT NULL)
      AND (${t.decidedBy} IS NULL) = (${t.decisionId} IS NULL)
      AND COALESCE(${t.decision} = 'approve', false) = (${t.approvedVersion} IS NOT NULL)
      AND (${t.decidedBy} IS NULL OR ${t.decidedBy} <> ${t.requestedBy})
    `),
  ]
);

export const slackApprovalConnections = pgTable('slack_approval_connections', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id').notNull().unique().references(() => projects.id, { onDelete: 'cascade' }),
  appId: text('app_id').notNull(),
  teamId: text('team_id').notNull(),
  webhookHash: text('webhook_hash').notNull(),
}, (t) => [
  check('slack_approval_connections_app_id_check', sql`${t.appId} ~ '^A[A-Z0-9]{1,31}$'`),
  check('slack_approval_connections_team_id_check', sql`${t.teamId} ~ '^T[A-Z0-9]{1,31}$'`),
  check('slack_approval_connections_webhook_hash_check', sql`${t.webhookHash} ~ '^[a-f0-9]{64}$'`),
]);

export const slackApprovalCodes = pgTable('slack_approval_codes', {
  connectionId: uuid('connection_id').notNull().references(() => slackApprovalConnections.id, { onDelete: 'cascade' }),
  slackUserId: text('slack_user_id').notNull(),
  signedAt: timestamp('signed_at', { withTimezone: true }).notNull(),
  codeHash: text('code_hash').unique(),
}, (t) => [
  primaryKey({ columns: [t.connectionId, t.slackUserId] }),
  check('slack_approval_codes_slack_user_id_check', sql`${t.slackUserId} ~ '^[UW][A-Z0-9]{1,31}$'`),
  check('slack_approval_codes_code_hash_check', sql`${t.codeHash} ~ '^[a-f0-9]{64}$'`),
]);

export const slackApprovalLinks = pgTable('slack_approval_links', {
  id: uuid('id').defaultRandom().primaryKey(),
  connectionId: uuid('connection_id').notNull().references(() => slackApprovalConnections.id, { onDelete: 'cascade' }),
  slackUserId: text('slack_user_id').notNull(),
  memberId: uuid('member_id').notNull().references(() => orgMembers.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull(),
  linkedAt: timestamp('linked_at', { withTimezone: true }).default(sql`clock_timestamp()`).notNull(),
}, (t) => [
  unique().on(t.connectionId, t.slackUserId),
  unique().on(t.connectionId, t.memberId),
  check('slack_approval_links_slack_user_id_check', sql`${t.slackUserId} ~ '^[UW][A-Z0-9]{1,31}$'`),
]);

export const glossaryTerms = pgTable('glossary_terms', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  sourceTerm: text('source_term').notNull(),
  targetLocale: text('target_locale'),
  targetTerm: text('target_term'),
  doNotTranslate: boolean('do_not_translate').notNull().default(false),
  toneRule: text('tone_rule'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const qaIssues = pgTable('qa_issues', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  stringKeyId: uuid('string_key_id')
    .notNull()
    .references(() => stringKeys.id, { onDelete: 'cascade' }),
  locale: text('locale').notNull(),
  issueType: text('issue_type').notNull(),
  severity: text('severity').notNull().default('warning'),
  metadata: jsonb('metadata').notNull().default({}),
  status: text('status').notNull().default('open'),
  detectedAt: timestamp('detected_at', { withTimezone: true }).defaultNow().notNull(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
});

export const experiments = pgTable('experiments', {
  id: uuid('id').defaultRandom().primaryKey(),
  environmentId: uuid('environment_id')
    .notNull()
    .references(() => environments.id, { onDelete: 'cascade' }),
  stringKeyId: uuid('string_key_id')
    .notNull()
    .references(() => stringKeys.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  status: text('status').notNull().default('draft'),
  trafficPercent: integer('traffic_percent').notNull().default(100),
  minSamplePerVariant: integer('min_sample_per_variant').notNull().default(500),
  winningVariantKey: text('winning_variant_key'),
  startedAt: timestamp('started_at', { withTimezone: true }),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const experimentVariants = pgTable(
  'experiment_variants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    experimentId: uuid('experiment_id')
      .notNull()
      .references(() => experiments.id, { onDelete: 'cascade' }),
    variantKey: text('variant_key').notNull(),
    weight: integer('weight').notNull().default(50),
    messages: jsonb('messages').$type<Record<string, string>>().notNull().default({}),
    isControl: boolean('is_control').notNull().default(false),
  },
  (t) => [unique().on(t.experimentId, t.variantKey)]
);

export const experimentDailyStats = pgTable(
  'experiment_daily_stats',
  {
    experimentId: uuid('experiment_id')
      .notNull()
      .references(() => experiments.id, { onDelete: 'cascade' }),
    variantKey: text('variant_key').notNull(),
    locale: text('locale').notNull(),
    statDate: date('stat_date').notNull(),
    exposures: integer('exposures').notNull().default(0),
    conversions: integer('conversions').notNull().default(0),
  },
  (t) => [
    primaryKey({
      columns: [t.experimentId, t.variantKey, t.locale, t.statDate],
    }),
  ]
);
