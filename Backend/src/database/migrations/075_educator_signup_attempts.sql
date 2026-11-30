BEGIN;
CREATE TABLE IF NOT EXISTS public.educator_signup_attempts (
    token_hash char(64) PRIMARY KEY,
    email text NOT NULL,
    otp_id uuid NOT NULL UNIQUE,
    email_verified_at timestamptz,
    expires_at timestamptz NOT NULL,
    platform text CHECK (platform IN ('youtube', 'instagram', 'facebook', 'x')),
    reference text,
    challenge_id uuid,
    external_id text,
    lookup_reference text,
    code_hash char(64),
    proof_expires_at timestamptz,
    attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    verified_url text,
    oauth_state_hash char(64),
    facebook_pages jsonb
);
CREATE INDEX IF NOT EXISTS educator_signup_attempts_expiry ON public.educator_signup_attempts (expires_at);
ALTER TABLE public.educator_signup_attempts ENABLE ROW LEVEL SECURITY;
COMMIT;
