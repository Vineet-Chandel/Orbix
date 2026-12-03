BEGIN;
ALTER TABLE public.educator_accounts ADD COLUMN IF NOT EXISTS primary_platform_id uuid;
ALTER TABLE public.educator_accounts DROP CONSTRAINT IF EXISTS educator_accounts_status_check;
ALTER TABLE public.educator_accounts ADD CHECK (status IN ('active','verification_required','suspended'));
UPDATE public.educator_accounts e SET primary_platform_id = p.id
FROM public.educator_platform_accounts p JOIN public.verified_educator_platforms v ON v.platform_account_id = p.id
WHERE e.id = p.educator_id AND e.primary_platform_id IS NULL;
UPDATE public.educator_accounts SET status = 'verification_required' WHERE primary_platform_id IS NULL AND status = 'active';
-- Existing deployments may have run this file directly before ledger tracking.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.educator_platform_accounts'::regclass
          AND conname = 'educator_platform_accounts_educator_id_id_key') THEN
        ALTER TABLE public.educator_platform_accounts ADD UNIQUE (educator_id, id);
    END IF;
END;
$$;
ALTER TABLE public.educator_accounts
    DROP CONSTRAINT IF EXISTS educator_accounts_id_primary_platform_id_fkey,
    DROP CONSTRAINT IF EXISTS educator_accounts_primary_platform_id_fkey,
    DROP CONSTRAINT IF EXISTS educator_accounts_active_primary_check;
ALTER TABLE public.educator_accounts
    ADD CONSTRAINT educator_accounts_active_primary_check CHECK (status <> 'active' OR primary_platform_id IS NOT NULL),
    ADD FOREIGN KEY (id, primary_platform_id) REFERENCES public.educator_platform_accounts (educator_id, id) DEFERRABLE INITIALLY DEFERRED,
    ADD FOREIGN KEY (primary_platform_id) REFERENCES public.verified_educator_platforms (platform_account_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE public.educator_signup_attempts ADD COLUMN IF NOT EXISTS replacement_session char(64) UNIQUE
    REFERENCES public.educator_sessions(token_hash) ON DELETE CASCADE;
CREATE TABLE IF NOT EXISTS public.educator_email_changes (
    session_hash char(64) PRIMARY KEY REFERENCES public.educator_sessions(token_hash) ON DELETE CASCADE,
    id uuid NOT NULL,
    old_email text NOT NULL,
    new_email text NOT NULL,
    old_hash char(64) NOT NULL,
    new_hash char(64) NOT NULL,
    attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    expires_at timestamptz NOT NULL
);
ALTER TABLE public.educator_email_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.educator_accounts ADD COLUMN IF NOT EXISTS login_otp boolean NOT NULL DEFAULT false;
ALTER TABLE public.educator_email_challenges DROP CONSTRAINT IF EXISTS educator_email_challenges_purpose_check;
ALTER TABLE public.educator_email_challenges ADD CHECK (purpose IN ('signup','reset','signin','enable-otp','disable-otp'));
COMMIT;
