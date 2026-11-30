BEGIN;

ALTER TABLE public.educator_notes
    ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS verification_requested_at timestamptz;

UPDATE public.educator_notes
SET status = 'unlisted', revision = revision + 1, updated_at = now()
WHERE status = 'published' AND NOT verified;

ALTER TABLE public.educator_notes DROP CONSTRAINT IF EXISTS educator_notes_publish_requires_verification;
ALTER TABLE public.educator_notes ADD CONSTRAINT educator_notes_publish_requires_verification
    CHECK (status <> 'published' OR verified);
ALTER TABLE public.educator_notes DROP CONSTRAINT IF EXISTS educator_notes_verification_requires_submission;
ALTER TABLE public.educator_notes ADD CONSTRAINT educator_notes_verification_requires_submission
    CHECK (NOT verified OR verification_requested_at IS NOT NULL);

CREATE INDEX IF NOT EXISTS educator_notes_verification_queue
    ON public.educator_notes (verification_requested_at, id)
    WHERE NOT verified AND verification_requested_at IS NOT NULL;

-- Keep the last approved original available to buyers while a replacement is reviewed.
CREATE TABLE IF NOT EXISTS public.educator_note_approved_sources (
    note_id uuid PRIMARY KEY REFERENCES public.educator_notes(id) ON DELETE CASCADE,
    format text NOT NULL CHECK (format IN ('pdf', 'doc', 'docx')),
    source_bytes bytea NOT NULL CHECK (octet_length(source_bytes) BETWEEN 1 AND 10485760)
);
ALTER TABLE public.educator_note_approved_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.educator_note_approved_sources FROM PUBLIC;
DO $$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON public.educator_note_approved_sources FROM %I', api_role);
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_educator_note_verification() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.verified THEN
            RAISE EXCEPTION 'A note must be submitted before verification' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    IF ROW(NEW.title, NEW.subject, NEW.course, NEW.description, NEW.sample)
        IS DISTINCT FROM ROW(OLD.title, OLD.subject, OLD.course, OLD.description, OLD.sample) THEN
        NEW.verified := false;
        NEW.verification_requested_at := NULL;
        IF OLD.status = 'published' THEN NEW.status := 'unlisted'; END IF;
    ELSIF NEW.verified AND NOT OLD.verified THEN
        IF OLD.verification_requested_at IS NULL OR NOT EXISTS (
            SELECT 1 FROM public.educator_note_sources WHERE note_id = OLD.id
        ) THEN
            RAISE EXCEPTION 'A note must be submitted with a document before verification' USING ERRCODE = '23514';
        END IF;
        NEW.verification_requested_at := OLD.verification_requested_at;
        NEW.status := 'unlisted';
        DELETE FROM public.educator_note_approved_sources WHERE note_id = OLD.id;
    ELSIF NOT NEW.verified AND OLD.verified THEN
        NEW.status := 'unlisted';
        NEW.verification_requested_at := NULL;
    END IF;

    IF ROW(NEW.verified, NEW.verification_requested_at)
        IS DISTINCT FROM ROW(OLD.verified, OLD.verification_requested_at) THEN
        NEW.revision := greatest(NEW.revision, OLD.revision + 1);
        NEW.updated_at := now();
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS educator_note_verification_guard ON public.educator_notes;
CREATE TRIGGER educator_note_verification_guard BEFORE INSERT OR UPDATE ON public.educator_notes
    FOR EACH ROW EXECUTE FUNCTION public.guard_educator_note_verification();

CREATE OR REPLACE FUNCTION public.invalidate_educator_note_source_verification() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
    was_published timestamptz;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.format IS NOT DISTINCT FROM OLD.format AND NEW.source_bytes IS NOT DISTINCT FROM OLD.source_bytes THEN
            RETURN NEW;
        END IF;
    END IF;

    SELECT first_published_at INTO was_published FROM public.educator_notes WHERE id = OLD.note_id FOR UPDATE;
    IF was_published IS NOT NULL THEN
        INSERT INTO public.educator_note_approved_sources (note_id, format, source_bytes)
        VALUES (OLD.note_id, OLD.format, OLD.source_bytes) ON CONFLICT (note_id) DO NOTHING;
    END IF;
    UPDATE public.educator_notes SET verified = false, verification_requested_at = NULL,
        status = 'unlisted', revision = revision + 1, updated_at = now() WHERE id = OLD.note_id;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS educator_note_source_verification_guard ON public.educator_note_sources;
CREATE TRIGGER educator_note_source_verification_guard
    BEFORE UPDATE OF format, source_bytes OR DELETE ON public.educator_note_sources
    FOR EACH ROW EXECUTE FUNCTION public.invalidate_educator_note_source_verification();

COMMIT;
