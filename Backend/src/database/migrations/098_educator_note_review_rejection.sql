BEGIN;

ALTER TABLE public.educator_notes
    ADD COLUMN IF NOT EXISTS verification_rejected_at timestamptz;

ALTER TABLE public.educator_notes DROP CONSTRAINT IF EXISTS educator_notes_rejection_requires_unlisted;
ALTER TABLE public.educator_notes ADD CONSTRAINT educator_notes_rejection_requires_unlisted
    CHECK (verification_rejected_at IS NULL OR
        (status = 'unlisted' AND NOT verified AND verification_requested_at IS NULL));

COMMIT;
