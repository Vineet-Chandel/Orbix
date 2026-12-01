BEGIN;

ALTER TABLE public.educator_accounts
    ADD COLUMN username varchar(20),
    ADD COLUMN username_updated_at timestamptz,
    ADD COLUMN username_changes timestamptz[] NOT NULL DEFAULT '{}';

WITH legacy AS (
    SELECT id, email, row_number() OVER (ORDER BY id) AS sequence
    FROM public.educator_accounts
)
UPDATE public.educator_accounts e
SET username = CASE WHEN lower(legacy.email) = 'vineetsinghbitu@gmail.com'
    THEN 'vineetsinghbitu' ELSE 'creator-' || legacy.sequence END
FROM legacy WHERE legacy.id=e.id;

ALTER TABLE public.educator_accounts
    ALTER COLUMN username SET NOT NULL,
    ADD CONSTRAINT educator_accounts_username_key UNIQUE (username),
    ADD CONSTRAINT educator_accounts_username_format CHECK (
        char_length(username) BETWEEN 3 AND 20 AND username ~ '^[a-z0-9]+([._-][a-z0-9]+)*$'
    ),
    DROP COLUMN creator_name,
    DROP COLUMN category;

COMMIT;
