BEGIN;

ALTER TABLE public.educator_note_sources
    DROP CONSTRAINT IF EXISTS educator_note_sources_byte_size_check,
    ADD CONSTRAINT educator_note_sources_byte_size_check
        CHECK (byte_size BETWEEN 1 AND CASE WHEN format = 'pdf' THEN 62914560 ELSE 10485760 END);

ALTER TABLE public.educator_note_approved_sources
    DROP CONSTRAINT IF EXISTS educator_note_approved_sources_source_bytes_check,
    ADD CONSTRAINT educator_note_approved_sources_source_bytes_check
        CHECK (octet_length(source_bytes) BETWEEN 1 AND CASE WHEN format = 'pdf' THEN 62914560 ELSE 10485760 END);

COMMIT;
