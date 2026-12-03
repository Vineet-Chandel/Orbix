BEGIN;

ALTER TABLE public.help_tickets
    ADD COLUMN IF NOT EXISTS source_account_type text CHECK (source_account_type IN ('personal', 'club', 'educator')),
    ADD COLUMN IF NOT EXISTS source_account_id uuid,
    ADD COLUMN IF NOT EXISTS source_account_email text;

UPDATE public.help_tickets AS t
SET source_account_type = CASE WHEN u.account_type = 'club' THEN 'club' ELSE 'personal' END,
    source_account_id = u.id,
    source_account_email = u.email
FROM public.users AS u
WHERE t.user_id = u.id AND t.source_account_type IS NULL;

ALTER TABLE public.help_tickets DROP CONSTRAINT IF EXISTS help_tickets_source_identity_check;
ALTER TABLE public.help_tickets ADD CONSTRAINT help_tickets_source_identity_check
    CHECK ((source_account_id IS NULL AND source_account_email IS NULL)
        OR (source_account_type IS NOT NULL AND source_account_id IS NOT NULL AND source_account_email IS NOT NULL));

CREATE INDEX IF NOT EXISTS idx_help_tickets_source_account ON public.help_tickets
    (source_account_type, source_account_id, created_at DESC);

COMMIT;
