BEGIN;
ALTER TABLE public.educator_signup_attempts
    DROP CONSTRAINT IF EXISTS educator_signup_attempts_platform_check,
    ADD CONSTRAINT educator_signup_attempts_platform_check
        CHECK (platform IN ('youtube', 'instagram', 'facebook', 'x', 'twitch'));
COMMIT;
