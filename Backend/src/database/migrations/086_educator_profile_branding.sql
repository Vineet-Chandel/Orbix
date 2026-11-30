BEGIN;

ALTER TABLE public.educator_public_profiles
    ALTER COLUMN bio TYPE varchar(6500),
    ADD COLUMN IF NOT EXISTS banner_id uuid;

COMMIT;
