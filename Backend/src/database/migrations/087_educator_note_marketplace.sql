BEGIN;

ALTER TABLE public.educator_notes
    ADD COLUMN IF NOT EXISTS course text NOT NULL DEFAULT '' CHECK (char_length(course) <= 120);
ALTER TABLE public.educator_note_sources
    ADD COLUMN IF NOT EXISTS preview_page_count smallint CHECK (preview_page_count BETWEEN 0 AND 4);
-- Publication now accepts rendered pages or a text excerpt. The publication
-- transaction checks the sample against the corresponding locked source.
DO $$
DECLARE
    sample_check name;
BEGIN
    SELECT conname INTO sample_check FROM pg_constraint
    WHERE conrelid = 'public.educator_notes'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%char_length(sample) >= 30%';
    IF FOUND THEN
        EXECUTE format('ALTER TABLE public.educator_notes DROP CONSTRAINT %I', sample_check);
    END IF;
END;
$$;
CREATE INDEX IF NOT EXISTS educator_notes_marketplace_order
    ON public.educator_notes (first_published_at DESC, id DESC) WHERE status = 'published';

CREATE TABLE IF NOT EXISTS public.educator_note_preview_pages (
    note_id uuid NOT NULL REFERENCES public.educator_note_sources(note_id) ON DELETE CASCADE,
    page_number smallint NOT NULL CHECK (page_number BETWEEN 1 AND 4),
    jpeg_bytes bytea NOT NULL CHECK (octet_length(jpeg_bytes) BETWEEN 1 AND 524288),
    PRIMARY KEY (note_id, page_number)
);

CREATE TABLE IF NOT EXISTS public.educator_note_likes (
    note_id uuid NOT NULL REFERENCES public.educator_notes(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    PRIMARY KEY (note_id, user_id)
);
CREATE INDEX IF NOT EXISTS educator_note_likes_user_idx ON public.educator_note_likes (user_id);

ALTER TABLE public.educator_note_preview_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.educator_note_likes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.educator_note_preview_pages, public.educator_note_likes FROM PUBLIC;

DO $$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON public.educator_note_preview_pages, public.educator_note_likes FROM %I', api_role);
    END LOOP;
END;
$$;

COMMIT;
