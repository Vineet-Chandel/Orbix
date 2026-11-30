BEGIN;
ALTER TABLE public.educator_platform_accounts DROP CONSTRAINT IF EXISTS educator_platform_accounts_educator_id_key;
ALTER TABLE public.educator_signup_attempts
    ADD COLUMN IF NOT EXISTS platform_intent text NOT NULL DEFAULT 'replace' CHECK (platform_intent IN ('replace', 'add')),
    ADD COLUMN IF NOT EXISTS verified_profile jsonb;
COMMIT;
