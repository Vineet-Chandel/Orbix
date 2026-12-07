-- Public Certificate Verification Portal: high-entropy verification identifiers & optional expiry support

ALTER TABLE public.club_certificates
    ADD COLUMN IF NOT EXISTS public_verification_id VARCHAR(128),
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_club_certificates_public_verification_id
    ON public.club_certificates (public_verification_id)
    WHERE public_verification_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_club_certificates_expires_at
    ON public.club_certificates (expires_at)
    WHERE expires_at IS NOT NULL;
