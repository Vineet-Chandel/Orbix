BEGIN;

CREATE TABLE IF NOT EXISTS public.educator_accounts (
    id uuid PRIMARY KEY,
    email text NOT NULL UNIQUE CHECK (email = lower(email)),
    password_hash text NOT NULL,
    first_name varchar(50) NOT NULL,
    last_name varchar(50) NOT NULL,
    creator_name varchar(100) NOT NULL,
    category varchar(40) NOT NULL DEFAULT '',
    email_verified_at timestamptz NOT NULL,
    consent_version text NOT NULL,
    consent_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.educator_email_challenges (
    id uuid PRIMARY KEY,
    email text NOT NULL,
    purpose text NOT NULL CHECK (purpose IN ('signup', 'reset')),
    code_hash char(64) NOT NULL,
    attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS educator_email_challenges_expiry ON public.educator_email_challenges (expires_at);

CREATE TABLE IF NOT EXISTS public.educator_sessions (
    token_hash char(64) PRIMARY KEY,
    educator_id uuid NOT NULL REFERENCES public.educator_accounts(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS educator_sessions_account ON public.educator_sessions (educator_id);
CREATE INDEX IF NOT EXISTS educator_sessions_expiry ON public.educator_sessions (expires_at);

CREATE TABLE IF NOT EXISTS public.educator_platform_accounts (
    id uuid PRIMARY KEY,
    educator_id uuid NOT NULL UNIQUE REFERENCES public.educator_accounts(id) ON DELETE CASCADE,
    platform text NOT NULL CHECK (platform IN ('youtube', 'instagram', 'linkedin', 'x', 'facebook',
        'tiktok', 'twitch', 'substack', 'medium', 'website', 'other')),
    reference text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, platform)
);

CREATE TABLE IF NOT EXISTS public.educator_ownership_challenges (
    id uuid PRIMARY KEY,
    platform_account_id uuid NOT NULL UNIQUE REFERENCES public.educator_platform_accounts(id) ON DELETE CASCADE,
    external_id text NOT NULL,
    lookup_reference text NOT NULL,
    token_hash char(64) NOT NULL,
    attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS public.verified_educator_platforms (
    platform_account_id uuid PRIMARY KEY,
    platform text NOT NULL,
    external_id text NOT NULL,
    verified_at timestamptz NOT NULL DEFAULT now(),
    canonical_url text NOT NULL,
    lookup_reference text NOT NULL,
    UNIQUE (platform, external_id),
    FOREIGN KEY (platform_account_id, platform)
        REFERENCES public.educator_platform_accounts(id, platform) ON DELETE CASCADE
);

-- The API uses a trusted direct PostgreSQL connection. These are not Data API tables.
ALTER TABLE public.educator_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.educator_email_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.educator_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.educator_platform_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.educator_ownership_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verified_educator_platforms ENABLE ROW LEVEL SECURITY;

COMMIT;
