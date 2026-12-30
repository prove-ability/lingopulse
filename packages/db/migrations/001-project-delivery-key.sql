-- Run once immediately before deploying the delivery-key-aware API.
-- A single statement keeps validation, backfill and constraints atomic.
DO $migration$
BEGIN
  SET LOCAL lock_timeout = '5s';
  LOCK TABLE public.projects IN ACCESS EXCLUSIVE MODE;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'delivery_key'
  ) THEN
    -- A rerun must never move projects created after the rollout to their slugs.
    RETURN;
  END IF;

  IF EXISTS (SELECT slug FROM public.projects GROUP BY slug HAVING count(*) > 1)
     OR EXISTS (SELECT 1 FROM public.projects WHERE slug !~ '^[A-Za-z0-9_-]+$') THEN
    RAISE EXCEPTION 'Resolve duplicate or unsafe legacy CDN paths before migration';
  END IF;

  ALTER TABLE public.projects ADD COLUMN delivery_key TEXT;
  UPDATE public.projects SET delivery_key = slug;
  -- No implicit slug default. An old API cannot allocate a colliding path.
  ALTER TABLE public.projects
    ALTER COLUMN delivery_key SET NOT NULL,
    ADD CONSTRAINT projects_delivery_key_key UNIQUE (delivery_key),
    ADD CONSTRAINT projects_delivery_key_check CHECK (delivery_key ~ '^[A-Za-z0-9_-]+$');
END
$migration$;
