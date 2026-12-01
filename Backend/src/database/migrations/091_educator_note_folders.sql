BEGIN;

CREATE TABLE public.educator_note_folders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    educator_id uuid NOT NULL REFERENCES public.educator_accounts(id) ON DELETE CASCADE,
    folder_key text NOT NULL,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 300),
    is_listed boolean NOT NULL DEFAULT true,
    share_count integer NOT NULL DEFAULT 0 CHECK (share_count >= 0),
    deleted_at timestamptz,
    UNIQUE (educator_id, id)
);
CREATE UNIQUE INDEX educator_note_folders_active_name ON public.educator_note_folders (educator_id, folder_key) WHERE deleted_at IS NULL;

INSERT INTO public.educator_note_folders (educator_id, folder_key, name)
SELECT id, 'others', 'Others' FROM public.educator_accounts;

INSERT INTO public.educator_note_folders (educator_id, folder_key, name)
SELECT DISTINCT ON (educator_id, folder_key) educator_id, folder_key, name FROM (
    SELECT educator_id, lower(normalize(name)) AS folder_key, name
    FROM (SELECT educator_id, normalize(trim(regexp_replace(subject, '[[:space:]]+', ' ', 'g'))) AS name
          FROM public.educator_notes) subjects
    WHERE name <> ''
) normalized
ORDER BY educator_id, folder_key, name
ON CONFLICT (educator_id, folder_key) WHERE deleted_at IS NULL DO NOTHING;

ALTER TABLE public.educator_notes ADD COLUMN folder_id uuid;
UPDATE public.educator_notes n SET folder_id = f.id
FROM public.educator_note_folders f
WHERE f.educator_id = n.educator_id AND f.folder_key =
    CASE WHEN trim(regexp_replace(n.subject, '[[:space:]]+', ' ', 'g')) = '' THEN 'others'
    ELSE lower(normalize(trim(regexp_replace(n.subject, '[[:space:]]+', ' ', 'g')))) END;
ALTER TABLE public.educator_notes ALTER COLUMN folder_id SET NOT NULL;
ALTER TABLE public.educator_notes ADD CONSTRAINT educator_notes_folder_owner_fk
    FOREIGN KEY (educator_id, folder_id) REFERENCES public.educator_note_folders(educator_id, id);
CREATE INDEX educator_notes_folder ON public.educator_notes(folder_id, id);

CREATE TABLE public.educator_note_folder_likes (
    folder_id uuid NOT NULL REFERENCES public.educator_note_folders(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    PRIMARY KEY (folder_id, user_id)
);
CREATE INDEX educator_note_folder_likes_user ON public.educator_note_folder_likes(user_id);
CREATE TABLE public.educator_note_folder_shares (
    folder_id uuid NOT NULL REFERENCES public.educator_note_folders(id) ON DELETE CASCADE,
    request_id uuid NOT NULL,
    PRIMARY KEY (folder_id, request_id)
);
ALTER TABLE public.educator_note_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.educator_note_folder_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.educator_note_folder_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.educator_note_folders, public.educator_note_folder_likes, public.educator_note_folder_shares FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
        EXECUTE format('REVOKE ALL ON public.educator_note_folders, public.educator_note_folder_likes, public.educator_note_folder_shares FROM %I', api_role);
    END LOOP;
END;
$$;
COMMIT;
