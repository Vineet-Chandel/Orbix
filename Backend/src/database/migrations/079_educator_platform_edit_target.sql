BEGIN;
ALTER TABLE public.educator_signup_attempts
    ADD COLUMN IF NOT EXISTS target_platform_id uuid REFERENCES public.educator_platform_accounts(id) ON DELETE CASCADE,
    DROP CONSTRAINT IF EXISTS educator_signup_attempts_edit_target_check,
    ADD CONSTRAINT educator_signup_attempts_edit_target_check CHECK (target_platform_id IS NULL OR (replacement_session IS NOT NULL AND platform_intent = 'replace'));
CREATE INDEX IF NOT EXISTS educator_signup_attempts_target_platform ON public.educator_signup_attempts (target_platform_id)
    WHERE target_platform_id IS NOT NULL;
COMMIT;
