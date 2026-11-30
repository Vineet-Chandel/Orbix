-- Roll back only with educator signup disabled. Do not re-enable the old OTP-only route.
DROP TABLE IF EXISTS public.educator_signup_attempts;
