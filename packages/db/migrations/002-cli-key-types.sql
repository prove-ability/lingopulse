-- Extend the allowed types atomically. No key material or existing grants change.
-- Older API workers only accept 'secret' for management, so CLI keys fail closed.
DO $migration$
BEGIN
  SET LOCAL lock_timeout = '5s';
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.api_keys'::regclass AND conname = 'api_keys_cli_project_scope'
  ) THEN
    RETURN;
  END IF;

  ALTER TABLE public.api_keys
    DROP CONSTRAINT api_keys_key_type_check,
    ADD CONSTRAINT api_keys_key_type_check
      CHECK (key_type IN ('publishable', 'secret', 'cli_read', 'cli_write')),
    ADD CONSTRAINT api_keys_cli_project_scope
      CHECK (key_type NOT IN ('cli_read', 'cli_write') OR environment_id IS NULL);
END
$migration$;
