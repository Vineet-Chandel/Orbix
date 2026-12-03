BEGIN;

ALTER TABLE public.educator_platform_accounts
    ADD COLUMN IF NOT EXISTS show_on_public_profile boolean NOT NULL DEFAULT true;

COMMIT;
