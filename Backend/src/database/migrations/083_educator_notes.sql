BEGIN;

CREATE TABLE IF NOT EXISTS public.educator_notes (
    id uuid PRIMARY KEY,
    educator_id uuid NOT NULL REFERENCES public.educator_accounts(id) ON DELETE CASCADE,
    title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
    subject text NOT NULL CHECK (char_length(subject) BETWEEN 2 AND 80),
    description text NOT NULL CHECK (char_length(description) BETWEEN 20 AND 2000),
    sample text NOT NULL CHECK (char_length(sample) <= 1200),
    price_paise integer NOT NULL CHECK (price_paise BETWEEN 100 AND 1000000),
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'unlisted')),
    first_published_at timestamptz,
    rights_confirmed_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((status = 'draft') = (first_published_at IS NULL)),
    CHECK ((first_published_at IS NULL) = (rights_confirmed_at IS NULL)),
    CHECK (status <> 'published' OR char_length(sample) >= 30)
);
CREATE INDEX IF NOT EXISTS educator_notes_owner ON public.educator_notes (educator_id, updated_at DESC, id);

CREATE TABLE IF NOT EXISTS public.educator_note_sources (
    note_id uuid PRIMARY KEY REFERENCES public.educator_notes(id) ON DELETE CASCADE,
    format text NOT NULL CHECK (format IN ('pdf', 'doc', 'docx')),
    byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
    source_bytes bytea NOT NULL CHECK (octet_length(source_bytes) = byte_size),
    scanned_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.educator_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.educator_note_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.educator_notes, public.educator_note_sources FROM PUBLIC;

DO $$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON public.educator_notes, public.educator_note_sources FROM %I', api_role);
    END LOOP;
END;
$$;

COMMIT;
