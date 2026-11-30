BEGIN;

DO $$
DECLARE
    legacy_check name;
BEGIN
    SELECT conname INTO legacy_check
    FROM pg_constraint
    WHERE conrelid = 'public.educator_notes'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%status = ''draft''%first_published_at IS NULL%';
    IF FOUND THEN
        EXECUTE format('ALTER TABLE public.educator_notes DROP CONSTRAINT %I', legacy_check);
    END IF;
END;
$$;

ALTER TABLE public.educator_notes ALTER COLUMN status SET DEFAULT 'unlisted';
UPDATE public.educator_notes SET status = 'unlisted' WHERE status = 'draft';

ALTER TABLE public.educator_notes DROP CONSTRAINT IF EXISTS educator_notes_publication_history;
ALTER TABLE public.educator_notes ADD CONSTRAINT educator_notes_publication_history
    CHECK (status <> 'published' OR first_published_at IS NOT NULL);

COMMIT;
