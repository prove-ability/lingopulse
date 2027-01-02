-- Apply after 004. Projects stay notification-only until the owner opts in.
DO $migration$
BEGIN
  SET LOCAL lock_timeout = '5s';
  ALTER TABLE public.release_requests
    ADD COLUMN IF NOT EXISTS decision_slack_team_id TEXT,
    ADD COLUMN IF NOT EXISTS decision_slack_user_id TEXT;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.release_requests'::regclass AND conname = 'release_request_slack_decision'
  ) THEN
    ALTER TABLE public.release_requests ADD CONSTRAINT release_request_slack_decision CHECK (
      (decision_slack_team_id IS NULL) = (decision_slack_user_id IS NULL)
      AND (decision_slack_team_id IS NULL OR (
        decision_id IS NOT NULL AND decision_slack_team_id ~ '^T[A-Z0-9]{1,31}$'
        AND decision_slack_user_id ~ '^[UW][A-Z0-9]{1,31}$'
      ))
    );
  END IF;

  -- A connection is a single project opt-in, scoped to its exact webhook and Slack app.
  CREATE TABLE IF NOT EXISTS public.slack_approval_connections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL UNIQUE REFERENCES public.projects(id) ON DELETE CASCADE,
    app_id TEXT NOT NULL CHECK (app_id ~ '^A[A-Z0-9]{1,31}$'),
    team_id TEXT NOT NULL CHECK (team_id ~ '^T[A-Z0-9]{1,31}$'),
    webhook_hash TEXT NOT NULL CHECK (webhook_hash ~ '^[a-f0-9]{64}$')
  );

  -- Keep only the most recent signed issue time after a one-time code is consumed.
  CREATE TABLE IF NOT EXISTS public.slack_approval_codes (
    connection_id UUID NOT NULL REFERENCES public.slack_approval_connections(id) ON DELETE CASCADE,
    slack_user_id TEXT NOT NULL CHECK (slack_user_id ~ '^[UW][A-Z0-9]{1,31}$'),
    signed_at TIMESTAMPTZ NOT NULL,
    code_hash TEXT UNIQUE CHECK (code_hash ~ '^[a-f0-9]{64}$'),
    PRIMARY KEY (connection_id, slack_user_id)
  );

  CREATE TABLE IF NOT EXISTS public.slack_approval_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    connection_id UUID NOT NULL REFERENCES public.slack_approval_connections(id) ON DELETE CASCADE,
    slack_user_id TEXT NOT NULL CHECK (slack_user_id ~ '^[UW][A-Z0-9]{1,31}$'),
    member_id UUID NOT NULL REFERENCES public.org_members(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    linked_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (connection_id, slack_user_id),
    UNIQUE (connection_id, member_id)
  );
END
$migration$;
