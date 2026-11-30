BEGIN;
ALTER TABLE public.educator_accounts
    ADD COLUMN IF NOT EXISTS anonymous_telemetry boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS deactivated_at timestamptz;
COMMIT;
