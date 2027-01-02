-- LingoPulse PostgreSQL Schema (Phase 1 Core + Phase 2~4 Extensions)
-- Designed for multi-tenant isolation, immutable CDN releases, and low-cost telemetry aggregation.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 0. Users (Email + PBKDF2-SHA256 password hash)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1. Organizations & Members (Unlimited seats per pricing strategy)
CREATE TABLE organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro', 'growth')),
  ai_credits_used INT NOT NULL DEFAULT 0,
  ai_credits_limit INT NOT NULL DEFAULT 1000,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE org_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('owner', 'admin', 'editor', 'viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id)
);

-- 2. Projects & Environments
CREATE TABLE projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  delivery_key TEXT NOT NULL UNIQUE CHECK (delivery_key ~ '^[A-Za-z0-9_-]+$'),
  default_locale TEXT NOT NULL DEFAULT 'ko',
  supported_locales TEXT[] NOT NULL DEFAULT ARRAY['ko', 'en'],
  allowed_origins TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  slack_webhook_url TEXT,
  byok_provider TEXT,
  byok_key_encrypted TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, slug)
);

CREATE TABLE environments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (name IN ('dev', 'staging', 'prod')),
  active_release_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, name)
);

-- 3. API keys (SDK, full project, CLI read and checked write)
CREATE TABLE api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  environment_id UUID REFERENCES environments(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_type TEXT NOT NULL CHECK (key_type IN ('publishable', 'secret', 'cli_read', 'cli_write')),
  CONSTRAINT api_keys_cli_project_scope CHECK (key_type NOT IN ('cli_read', 'cli_write') OR environment_id IS NULL),
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_api_keys_project ON api_keys(project_id) WHERE revoked_at IS NULL;

-- 4. Namespaces, String Keys, and Translations
CREATE TABLE namespaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, name)
);

CREATE TABLE string_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  namespace_id UUID NOT NULL REFERENCES namespaces(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  context_note TEXT,
  max_length INT,
  placeholders JSONB NOT NULL DEFAULT '[]'::JSONB,
  last_seen_at TIMESTAMPTZ,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (namespace_id, key)
);

CREATE INDEX idx_string_keys_project ON string_keys(project_id) WHERE is_archived = false;
CREATE INDEX idx_string_keys_last_seen ON string_keys(project_id, last_seen_at);

CREATE TABLE translations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  string_key_id UUID NOT NULL REFERENCES string_keys(id) ON DELETE CASCADE,
  locale TEXT NOT NULL,
  value TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'reviewed', 'approved')),
  version INT NOT NULL DEFAULT 1,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (string_key_id, locale)
);

CREATE INDEX idx_translations_key_locale ON translations(string_key_id, locale);

-- 5. Immutable Releases & Instant Pointer Rollback
CREATE TABLE releases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment_id UUID NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  version_number INT NOT NULL,
  manifest_json JSONB NOT NULL,
  bundle_hashes JSONB NOT NULL,
  notes TEXT,
  published_by UUID,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (environment_id, version_number)
);

ALTER TABLE environments
  ADD CONSTRAINT fk_environments_active_release
  FOREIGN KEY (active_release_id) REFERENCES releases(id) ON DELETE SET NULL;

-- Snapshot per release so DB can reproduce or diff any historical release
CREATE TABLE release_snapshots (
  release_id UUID NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  namespace_name TEXT NOT NULL,
  locale TEXT NOT NULL,
  messages JSONB NOT NULL,
  PRIMARY KEY (release_id, namespace_name, locale)
);

-- Snapshot identities so revoking keys or removing members preserves the audit trail.
CREATE TABLE release_audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment_id UUID NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('publish', 'rollback')),
  from_version INTEGER,
  to_version INTEGER NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'secret', 'admin')),
  actor_id UUID,
  actor_name TEXT,
  notes TEXT CHECK (char_length(notes) <= 500),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed', 'superseded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT release_audit_actor CHECK (
    (actor_type = 'admin') = (actor_id IS NULL) AND (actor_type = 'user' OR actor_name IS NULL)
  ),
  CONSTRAINT release_audit_versions CHECK (
    to_version > 0 AND (from_version IS NULL OR (from_version > 0 AND from_version <> to_version))
    AND (action = 'publish' OR from_version IS NOT NULL)
  )
);

CREATE INDEX idx_release_audit_history
  ON release_audit_events (environment_id, created_at DESC, id DESC);
CREATE UNIQUE INDEX idx_release_audit_publish
  ON release_audit_events (environment_id, to_version) WHERE action = 'publish';

-- Preserve each reviewed revision and the two independent identities.
CREATE TABLE release_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment_id UUID NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  review_token TEXT NOT NULL CHECK (review_token ~ '^[a-f0-9]{64}$'),
  from_version INTEGER CHECK (from_version > 0),
  requested_by UUID NOT NULL,
  requester_name TEXT,
  notes TEXT CHECK (char_length(notes) <= 500),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  decision TEXT CHECK (decision IN ('approve', 'reject', 'superseded')),
  decision_id UUID UNIQUE,
  decided_by UUID,
  reviewer_name TEXT,
  decision_notes TEXT CHECK (char_length(decision_notes) <= 500),
  decided_at TIMESTAMPTZ,
  approved_version INTEGER CHECK (approved_version > 0),
  decision_slack_team_id TEXT,
  decision_slack_user_id TEXT,
  CONSTRAINT release_request_slack_decision CHECK (
    (decision_slack_team_id IS NULL) = (decision_slack_user_id IS NULL)
    AND (decision_slack_team_id IS NULL OR (
      decision_id IS NOT NULL AND decision_slack_team_id ~ '^T[A-Z0-9]{1,31}$'
      AND decision_slack_user_id ~ '^[UW][A-Z0-9]{1,31}$'
    ))
  ),
  CONSTRAINT release_request_decision CHECK (
    (decision IS NULL) = (decided_at IS NULL)
    AND (COALESCE(decision IN ('approve', 'reject'), false)) = (decided_by IS NOT NULL)
    AND (decided_by IS NULL) = (decision_id IS NULL)
    AND (COALESCE(decision = 'approve', false)) = (approved_version IS NOT NULL)
    AND (decided_by IS NULL OR decided_by <> requested_by)
  ),
  UNIQUE (environment_id, approved_version)
);
CREATE UNIQUE INDEX idx_release_requests_pending
  ON release_requests (environment_id) WHERE decision IS NULL;
CREATE INDEX idx_release_requests_history
  ON release_requests (environment_id, requested_at DESC, id DESC);
CREATE INDEX idx_release_decisions_history
  ON release_requests (environment_id, decided_at DESC, decision_id DESC) WHERE decision_id IS NOT NULL;

-- A connection is a single project opt-in, scoped to its exact webhook and Slack app.
CREATE TABLE slack_approval_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  app_id TEXT NOT NULL CHECK (app_id ~ '^A[A-Z0-9]{1,31}$'),
  team_id TEXT NOT NULL CHECK (team_id ~ '^T[A-Z0-9]{1,31}$'),
  webhook_hash TEXT NOT NULL CHECK (webhook_hash ~ '^[a-f0-9]{64}$')
);

-- Keep only the most recent signed issue time after a one-time code is consumed.
CREATE TABLE slack_approval_codes (
  connection_id UUID NOT NULL REFERENCES slack_approval_connections(id) ON DELETE CASCADE,
  slack_user_id TEXT NOT NULL CHECK (slack_user_id ~ '^[UW][A-Z0-9]{1,31}$'),
  signed_at TIMESTAMPTZ NOT NULL,
  code_hash TEXT UNIQUE CHECK (code_hash ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (connection_id, slack_user_id)
);

CREATE TABLE slack_approval_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id UUID NOT NULL REFERENCES slack_approval_connections(id) ON DELETE CASCADE,
  slack_user_id TEXT NOT NULL CHECK (slack_user_id ~ '^[UW][A-Z0-9]{1,31}$'),
  member_id UUID NOT NULL REFERENCES org_members(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (connection_id, slack_user_id),
  UNIQUE (connection_id, member_id)
);

-- 6. Phase 2: Glossary & Tone Rules
CREATE TABLE glossary_terms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_term TEXT NOT NULL,
  target_locale TEXT,
  target_term TEXT,
  do_not_translate BOOLEAN NOT NULL DEFAULT false,
  tone_rule TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Phase 2~3: Automated & Visual QA Issues
CREATE TABLE qa_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  string_key_id UUID NOT NULL REFERENCES string_keys(id) ON DELETE CASCADE,
  locale TEXT NOT NULL,
  issue_type TEXT NOT NULL CHECK (
    issue_type IN (
      'missing_translation',
      'placeholder_mismatch',
      'korean_josa',
      'glossary_violation',
      'length_overflow',
      'dom_overflow',
      'dead_key',
      'tone_mismatch'
    )
  ),
  severity TEXT NOT NULL DEFAULT 'warning' CHECK (severity IN ('info', 'warning', 'error')),
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'ignored', 'resolved')),
  detected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX idx_qa_issues_open ON qa_issues(project_id, status) WHERE status = 'open';

-- 8. Phase 4: Copy A/B Experiments & Daily Aggregated Stats
CREATE TABLE experiments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment_id UUID NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  string_key_id UUID NOT NULL REFERENCES string_keys(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'running', 'paused', 'completed')),
  traffic_percent INT NOT NULL DEFAULT 100 CHECK (traffic_percent BETWEEN 1 AND 100),
  min_sample_per_variant INT NOT NULL DEFAULT 500,
  winning_variant_key TEXT,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE experiment_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  experiment_id UUID NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
  variant_key TEXT NOT NULL,
  weight INT NOT NULL DEFAULT 50 CHECK (weight > 0),
  messages JSONB NOT NULL DEFAULT '{}'::JSONB,
  is_control BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (experiment_id, variant_key)
);

-- Daily rollup avoids storing massive raw impression logs in Postgres
CREATE TABLE experiment_daily_stats (
  experiment_id UUID NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
  variant_key TEXT NOT NULL,
  locale TEXT NOT NULL,
  stat_date DATE NOT NULL,
  exposures INT NOT NULL DEFAULT 0,
  conversions INT NOT NULL DEFAULT 0,
  PRIMARY KEY (experiment_id, variant_key, locale, stat_date)
);
