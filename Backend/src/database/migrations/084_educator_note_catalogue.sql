BEGIN;

ALTER TABLE public.educator_accounts
    ADD COLUMN IF NOT EXISTS note_folder_sort text NOT NULL DEFAULT 'name-asc'
        CHECK (note_folder_sort IN ('name-asc', 'name-desc', 'newest', 'most-notes', 'manual')),
    ADD COLUMN IF NOT EXISTS note_folder_order text[] NOT NULL DEFAULT '{}'
        CHECK (cardinality(note_folder_order) <= 101);

ALTER TABLE public.educator_notes DROP CONSTRAINT IF EXISTS educator_notes_subject_check;
ALTER TABLE public.educator_notes ADD CONSTRAINT educator_notes_subject_check
    CHECK (char_length(subject) BETWEEN 1 AND 80);

COMMIT;
