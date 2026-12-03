BEGIN;

ALTER TABLE public.educator_note_sources
    DROP CONSTRAINT IF EXISTS educator_note_sources_byte_size_check,
    ADD CONSTRAINT educator_note_sources_byte_size_check CHECK (byte_size BETWEEN 1 AND 62914560);

ALTER TABLE public.educator_note_approved_sources
    DROP CONSTRAINT IF EXISTS educator_note_approved_sources_source_bytes_check,
    ADD CONSTRAINT educator_note_approved_sources_source_bytes_check
        CHECK (octet_length(source_bytes) BETWEEN 1 AND 62914560);

COMMIT;
