BEGIN;

ALTER TABLE public.educator_note_sources
    ADD COLUMN IF NOT EXISTS page_count smallint CHECK (page_count BETWEEN 1 AND 300);

COMMIT;
