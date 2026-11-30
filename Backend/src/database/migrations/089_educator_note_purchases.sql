BEGIN;

CREATE TABLE IF NOT EXISTS public.educator_note_purchases (
    note_id uuid NOT NULL REFERENCES public.educator_notes(id) ON DELETE RESTRICT,
    buyer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    razorpay_order_id text NOT NULL UNIQUE,
    price_paise integer NOT NULL CHECK (price_paise BETWEEN 100 AND 1000000),
    razorpay_payment_id text UNIQUE,
    captured_at timestamptz,
    refunded_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (buyer_id, note_id),
    CHECK ((razorpay_payment_id IS NULL) = (captured_at IS NULL)),
    CHECK (refunded_at IS NULL OR captured_at IS NOT NULL)
);
ALTER TABLE public.educator_note_purchases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.educator_note_purchases FROM PUBLIC;
DO $$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON public.educator_note_purchases FROM %I', api_role);
    END LOOP;
END;
$$;

COMMIT;
