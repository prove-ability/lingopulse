-- Apply before deploying the API. No edits to existing releases or fabricated history.
-- Snapshot identities even if an account or API key is later removed.
DO $migration$
BEGIN
  SET LOCAL lock_timeout = '5s';
  CREATE TABLE IF NOT EXISTS public.release_audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    environment_id UUID NOT NULL REFERENCES public.environments(id) ON DELETE CASCADE,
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

  CREATE INDEX IF NOT EXISTS idx_release_audit_history
    ON public.release_audit_events (environment_id, created_at DESC, id DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_release_audit_publish
    ON public.release_audit_events (environment_id, to_version) WHERE action = 'publish';
END
$migration$;
