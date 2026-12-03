BEGIN;

ALTER TABLE public.educator_public_profiles
    ADD COLUMN subscriber_count bigint NOT NULL DEFAULT 0 CHECK (subscriber_count >= 0);

CREATE TABLE public.educator_subscriptions (
    subscriber_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    educator_id uuid NOT NULL REFERENCES public.educator_public_profiles(educator_id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (subscriber_id, educator_id)
);
CREATE INDEX educator_subscriptions_creator ON public.educator_subscriptions (educator_id);
ALTER TABLE public.educator_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.educator_subscriptions FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON public.educator_subscriptions FROM %I', api_role);
    END LOOP;
END;
$$;

CREATE FUNCTION public.update_educator_subscriber_count() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE public.educator_public_profiles SET subscriber_count = subscriber_count + 1
        WHERE educator_id = NEW.educator_id;
    ELSE
        UPDATE public.educator_public_profiles SET subscriber_count = subscriber_count - 1
        WHERE educator_id = OLD.educator_id;
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER educator_subscriber_count
AFTER INSERT OR DELETE ON public.educator_subscriptions
FOR EACH ROW EXECUTE FUNCTION public.update_educator_subscriber_count();

COMMIT;
