BEGIN;

-- Only uploads that complete the validation, malware scan and renderer pipeline
-- receive a receipt. Leave earlier sources unreceipted for fail-closed review.
ALTER TABLE public.educator_note_sources
    ADD COLUMN IF NOT EXISTS review_source_sha256 bytea;

ALTER TABLE public.educator_note_sources
    ADD CONSTRAINT educator_note_sources_review_receipt_matches_source CHECK (
        review_source_sha256 IS NULL OR (
            octet_length(review_source_sha256) = 32
            AND review_source_sha256 = sha256(source_bytes)
            AND page_count IS NOT NULL
        )
    );

-- An older service instance can still replace a file during a rolling deploy.
-- Its write leaves the earlier receipt untouched, so clear that receipt on replacement.
CREATE FUNCTION public.clear_stale_educator_note_review_receipt() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
    IF NEW.review_source_sha256 IS NOT NULL
        AND NEW.review_source_sha256 IS NOT DISTINCT FROM OLD.review_source_sha256
        AND (NEW.format, NEW.source_bytes) IS DISTINCT FROM (OLD.format, OLD.source_bytes)
    THEN
        NEW.review_source_sha256 := NULL;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER educator_note_source_review_receipt_guard
    BEFORE UPDATE OF format, source_bytes ON public.educator_note_sources
    FOR EACH ROW EXECUTE FUNCTION public.clear_stale_educator_note_review_receipt();

-- Per-listing diagnostics and time-window aggregations use these keys.
CREATE INDEX IF NOT EXISTS educator_note_purchases_note_lookup
    ON public.educator_note_purchases (note_id, created_at DESC);
CREATE INDEX IF NOT EXISTS educator_note_folder_purchases_folder_lookup
    ON public.educator_note_folder_purchases (folder_id, created_at DESC);
CREATE INDEX IF NOT EXISTS educator_note_purchases_captured_admin
    ON public.educator_note_purchases (captured_at) WHERE captured_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS educator_note_folder_purchases_captured_admin
    ON public.educator_note_folder_purchases (captured_at) WHERE captured_at IS NOT NULL;

COMMIT;
