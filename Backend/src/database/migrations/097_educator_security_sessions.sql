BEGIN;

ALTER TABLE public.educator_sessions
    ADD COLUMN session_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    ADD COLUMN device_details jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.educator_email_challenges
    ADD COLUMN session_hash char(64) REFERENCES public.educator_sessions(token_hash) ON DELETE CASCADE,
    DROP CONSTRAINT IF EXISTS educator_email_challenges_purpose_check;

ALTER TABLE public.educator_email_challenges
    ADD CONSTRAINT educator_email_challenges_purpose_check CHECK (
        (purpose IN ('signup','reset','signin','enable-otp','disable-otp','archive-export') AND session_hash IS NULL)
        OR (purpose IN ('settings-reset','settings-reset-proof','settings-enable-otp') AND session_hash IS NOT NULL)
    );

CREATE INDEX educator_email_challenges_session ON public.educator_email_challenges (session_hash)
    WHERE session_hash IS NOT NULL;

COMMIT;
