BEGIN;

ALTER TABLE public.educator_note_folders
    ADD COLUMN IF NOT EXISTS price_paise integer CHECK (price_paise IS NULL OR price_paise BETWEEN 100 AND 10000000),
    ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'unlisted' CHECK (status IN ('unlisted', 'published')),
    ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS verification_requested_at timestamptz,
    ADD COLUMN IF NOT EXISTS verification_rejected_at timestamptz,
    ADD COLUMN IF NOT EXISTS first_published_at timestamptz,
    ADD COLUMN IF NOT EXISTS rights_confirmed_at timestamptz,
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.educator_note_folders DROP CONSTRAINT IF EXISTS educator_note_folders_publish_requires_verification;
ALTER TABLE public.educator_note_folders ADD CONSTRAINT educator_note_folders_publish_requires_verification
    CHECK (status <> 'published' OR (verified AND price_paise IS NOT NULL AND is_listed));

ALTER TABLE public.educator_note_folders DROP CONSTRAINT IF EXISTS educator_note_folders_verification_requires_submission;
ALTER TABLE public.educator_note_folders ADD CONSTRAINT educator_note_folders_verification_requires_submission
    CHECK (NOT verified OR verification_requested_at IS NOT NULL);

ALTER TABLE public.educator_note_folders DROP CONSTRAINT IF EXISTS educator_note_folders_rejection_requires_unlisted;
ALTER TABLE public.educator_note_folders ADD CONSTRAINT educator_note_folders_rejection_requires_unlisted
    CHECK (verification_rejected_at IS NULL OR (status = 'unlisted' AND NOT verified AND verification_requested_at IS NULL));

CREATE INDEX IF NOT EXISTS educator_note_folders_verification_queue
    ON public.educator_note_folders (verification_requested_at, id)
    WHERE NOT verified AND verification_requested_at IS NOT NULL AND deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.guard_educator_note_folder_verification() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.verified THEN
            RAISE EXCEPTION 'A folder must be submitted before verification' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    IF ROW(NEW.name, NEW.description) IS DISTINCT FROM ROW(OLD.name, OLD.description) THEN
        NEW.verified := false;
        NEW.verification_requested_at := NULL;
        IF OLD.status = 'published' THEN NEW.status := 'unlisted'; END IF;
    ELSIF NEW.verified AND NOT OLD.verified THEN
        IF OLD.verification_requested_at IS NULL OR NOT EXISTS (
            SELECT 1 FROM public.educator_notes n
            JOIN public.educator_note_sources s ON s.note_id = n.id
            WHERE n.folder_id = OLD.id AND n.deleted_at IS NULL AND n.verified IS TRUE
        ) THEN
            RAISE EXCEPTION 'A folder must have at least one verified note before verification' USING ERRCODE = '23514';
        END IF;
        NEW.verification_requested_at := OLD.verification_requested_at;
        NEW.status := 'unlisted';
    ELSIF NOT NEW.verified AND OLD.verified THEN
        NEW.status := 'unlisted';
        NEW.verification_requested_at := NULL;
    END IF;

    IF NOT NEW.is_listed AND NEW.status = 'published' THEN
        NEW.status := 'unlisted';
    END IF;

    IF ROW(NEW.verified, NEW.verification_requested_at, NEW.status, NEW.is_listed, NEW.price_paise)
        IS DISTINCT FROM ROW(OLD.verified, OLD.verification_requested_at, OLD.status, OLD.is_listed, OLD.price_paise) THEN
        NEW.revision := greatest(NEW.revision, OLD.revision + 1);
        NEW.updated_at := now();
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS educator_note_folder_verification_guard ON public.educator_note_folders;
CREATE TRIGGER educator_note_folder_verification_guard BEFORE INSERT OR UPDATE ON public.educator_note_folders
    FOR EACH ROW EXECUTE FUNCTION public.guard_educator_note_folder_verification();

ALTER TABLE public.educator_note_purchases
    ADD COLUMN IF NOT EXISTS folder_id uuid REFERENCES public.educator_note_folders(id) ON DELETE RESTRICT;

UPDATE public.educator_note_purchases p
SET folder_id = n.folder_id
FROM public.educator_notes n
WHERE n.id = p.note_id AND p.folder_id IS NULL;

CREATE TABLE IF NOT EXISTS public.educator_note_folder_purchases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    folder_id uuid NOT NULL REFERENCES public.educator_note_folders(id) ON DELETE RESTRICT,
    buyer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    razorpay_order_id text NOT NULL UNIQUE,
    price_paise integer NOT NULL CHECK (price_paise BETWEEN 100 AND 10000000),
    razorpay_payment_id text UNIQUE,
    captured_at timestamptz,
    refunded_at timestamptz,
    folder_name_snapshot text NOT NULL,
    creator_name_snapshot text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (buyer_id, folder_id),
    CHECK ((razorpay_payment_id IS NULL) = (captured_at IS NULL)),
    CHECK (refunded_at IS NULL OR captured_at IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.educator_note_folder_purchase_items (
    folder_purchase_id uuid NOT NULL REFERENCES public.educator_note_folder_purchases(id) ON DELETE CASCADE,
    note_id uuid NOT NULL REFERENCES public.educator_notes(id) ON DELETE RESTRICT,
    PRIMARY KEY (folder_purchase_id, note_id)
);

CREATE INDEX IF NOT EXISTS educator_note_folder_purchases_buyer ON public.educator_note_folder_purchases (buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS educator_note_folder_purchase_items_note ON public.educator_note_folder_purchase_items (note_id);

ALTER TABLE public.educator_note_folder_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.educator_note_folder_purchase_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.educator_note_folder_purchases, public.educator_note_folder_purchase_items FROM PUBLIC;

DO $$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON public.educator_note_folder_purchases, public.educator_note_folder_purchase_items FROM %I', api_role);
    END LOOP;
END;
$$;

COMMIT;
