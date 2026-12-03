-- Complete the persisted fields used by the canonical certificate verifier.
-- Nullable fields preserve legacy credentials, with is_revoked remaining authoritative.
ALTER TABLE public.club_certificates
    ADD COLUMN IF NOT EXISTS status VARCHAR(30),
    ADD COLUMN IF NOT EXISTS version INT,
    ADD COLUMN IF NOT EXISTS superseded_by_id UUID REFERENCES public.club_certificates(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reissued_from_id UUID REFERENCES public.club_certificates(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS kms_key_id TEXT,
    ADD COLUMN IF NOT EXISTS kms_signature TEXT,
    ADD COLUMN IF NOT EXISTS digital_signature_algorithm TEXT;

CREATE INDEX IF NOT EXISTS idx_club_certificates_code_lower
    ON public.club_certificates (LOWER(credential_code));
