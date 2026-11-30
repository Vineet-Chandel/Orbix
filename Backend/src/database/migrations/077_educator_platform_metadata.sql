BEGIN;
ALTER TABLE public.verified_educator_platforms
    ADD COLUMN IF NOT EXISTS profile_metadata jsonb,
    ADD COLUMN IF NOT EXISTS metadata_refresh_after timestamptz;
COMMIT;
