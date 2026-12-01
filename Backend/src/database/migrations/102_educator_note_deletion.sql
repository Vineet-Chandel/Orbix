BEGIN;

ALTER TABLE public.educator_notes
    ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

COMMIT;
