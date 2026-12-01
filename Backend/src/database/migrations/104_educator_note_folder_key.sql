BEGIN;

-- The original folder migration defines folder_key. Normalize deployments that used key instead.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = 'public.educator_note_folders'::regclass AND attname = 'key' AND NOT attisdropped
    ) AND NOT EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = 'public.educator_note_folders'::regclass AND attname = 'folder_key' AND NOT attisdropped
    ) THEN
        ALTER TABLE public.educator_note_folders RENAME COLUMN key TO folder_key;
    END IF;
END;
$$;

COMMIT;
