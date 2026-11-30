BEGIN;

-- Some installs ran an earlier version of the workspace migration.
CREATE TABLE IF NOT EXISTS public.educator_public_profiles (
    educator_id uuid PRIMARY KEY REFERENCES public.educator_accounts(id) ON DELETE CASCADE,
    public_id uuid NOT NULL UNIQUE,
    bio varchar(480) NOT NULL DEFAULT '',
    visible boolean NOT NULL DEFAULT false,
    published_at timestamptz(3),
    CHECK (NOT visible OR published_at IS NOT NULL)
);
-- Platform sharing requires consent for a specific verified account.
ALTER TABLE public.educator_public_profiles
    ADD COLUMN IF NOT EXISTS public_platform_id uuid
        REFERENCES public.educator_platform_accounts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS educator_public_discovery_order
    ON public.educator_public_profiles (published_at DESC, public_id DESC) WHERE visible;
CREATE INDEX IF NOT EXISTS educator_public_platform
    ON public.educator_public_profiles (public_platform_id) WHERE public_platform_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.educator_profile_daily_visits (
    educator_id uuid NOT NULL REFERENCES public.educator_accounts(id) ON DELETE CASCADE,
    visit_day date NOT NULL,
    visits integer NOT NULL CHECK (visits > 0),
    PRIMARY KEY (educator_id, visit_day)
);

ALTER TABLE public.educator_public_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.educator_profile_daily_visits ENABLE ROW LEVEL SECURITY;

COMMIT;
