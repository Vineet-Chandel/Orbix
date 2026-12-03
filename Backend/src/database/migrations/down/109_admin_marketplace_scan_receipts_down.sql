BEGIN;

DROP INDEX IF EXISTS public.educator_note_folder_purchases_captured_admin;
DROP INDEX IF EXISTS public.educator_note_purchases_captured_admin;
DROP INDEX IF EXISTS public.educator_note_folder_purchases_folder_lookup;
DROP INDEX IF EXISTS public.educator_note_purchases_note_lookup;

DROP TRIGGER IF EXISTS educator_note_source_review_receipt_guard ON public.educator_note_sources;
DROP FUNCTION IF EXISTS public.clear_stale_educator_note_review_receipt();

ALTER TABLE public.educator_note_sources
    DROP CONSTRAINT IF EXISTS educator_note_sources_review_receipt_matches_source,
    DROP COLUMN IF EXISTS review_source_sha256;

COMMIT;
