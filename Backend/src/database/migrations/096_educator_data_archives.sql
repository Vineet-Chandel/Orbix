BEGIN;

ALTER TABLE public.educator_email_challenges DROP CONSTRAINT IF EXISTS educator_email_challenges_purpose_check;
ALTER TABLE public.educator_email_challenges ADD CHECK (
    purpose IN ('signup','reset','signin','enable-otp','disable-otp','archive-export')
);

CREATE TABLE public.educator_data_exports (LIKE public.account_data_exports INCLUDING ALL);
ALTER TABLE public.educator_data_exports
    ADD FOREIGN KEY (user_id) REFERENCES public.educator_accounts(id) ON DELETE CASCADE;
ALTER TABLE public.educator_data_exports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.educator_data_exports FROM PUBLIC;

COMMIT;
