-- Apply after migration 003 and before the new API. Existing audit events are unchanged.
DO $migration$
BEGIN
  SET LOCAL lock_timeout = '5s';
  -- Preserve each reviewed revision and the two independent identities.
  CREATE TABLE IF NOT EXISTS public.release_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    environment_id UUID NOT NULL REFERENCES public.environments(id) ON DELETE CASCADE,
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
    CONSTRAINT release_request_decision CHECK (
      (decision IS NULL) = (decided_at IS NULL)
      AND (COALESCE(decision IN ('approve', 'reject'), false)) = (decided_by IS NOT NULL)
      AND (decided_by IS NULL) = (decision_id IS NULL)
      AND (COALESCE(decision = 'approve', false)) = (approved_version IS NOT NULL)
      AND (decided_by IS NULL OR decided_by <> requested_by)
    ),
    UNIQUE (environment_id, approved_version)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_release_requests_pending
    ON public.release_requests (environment_id) WHERE decision IS NULL;
  CREATE INDEX IF NOT EXISTS idx_release_requests_history
    ON public.release_requests (environment_id, requested_at DESC, id DESC);
  CREATE INDEX IF NOT EXISTS idx_release_decisions_history
    ON public.release_requests (environment_id, decided_at DESC, decision_id DESC) WHERE decision_id IS NOT NULL;
END
$migration$;
