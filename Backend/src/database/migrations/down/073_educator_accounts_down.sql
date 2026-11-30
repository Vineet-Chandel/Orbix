-- Destructive. Use only after exporting educator data and retiring this feature.
BEGIN;
DROP TABLE IF EXISTS public.verified_educator_platforms;
DROP TABLE IF EXISTS public.educator_ownership_challenges;
DROP TABLE IF EXISTS public.educator_platform_accounts;
DROP TABLE IF EXISTS public.educator_sessions;
DROP TABLE IF EXISTS public.educator_email_challenges;
DROP TABLE IF EXISTS public.educator_accounts;
COMMIT;
