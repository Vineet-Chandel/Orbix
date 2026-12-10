-- Ensure unique constraints/indexes exist for ON CONFLICT upserts in club & workspace membership tables.

UPDATE public.club_team_members ctm
SET club_membership_id = dups.keep_id
FROM (
    SELECT id AS drop_id, keep_id
    FROM (
        SELECT
            id,
            FIRST_VALUE(id) OVER (
                PARTITION BY club_id, user_id
                ORDER BY (status = 'active') DESC, updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
            ) AS keep_id,
            ROW_NUMBER() OVER (
                PARTITION BY club_id, user_id
                ORDER BY (status = 'active') DESC, updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
            ) AS rn
        FROM public.club_memberships
    ) ranked
    WHERE rn > 1
) dups
WHERE ctm.club_membership_id = dups.drop_id;

UPDATE public.workspace_members wm
SET club_membership_id = dups.keep_id
FROM (
    SELECT id AS drop_id, keep_id
    FROM (
        SELECT
            id,
            FIRST_VALUE(id) OVER (
                PARTITION BY club_id, user_id
                ORDER BY (status = 'active') DESC, updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
            ) AS keep_id,
            ROW_NUMBER() OVER (
                PARTITION BY club_id, user_id
                ORDER BY (status = 'active') DESC, updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
            ) AS rn
        FROM public.club_memberships
    ) ranked
    WHERE rn > 1
) dups
WHERE wm.club_membership_id = dups.drop_id;

DELETE FROM public.club_memberships cm
USING (
    SELECT id
    FROM (
        SELECT
            id,
            ROW_NUMBER() OVER (
                PARTITION BY club_id, user_id
                ORDER BY (status = 'active') DESC, updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
            ) AS rn
        FROM public.club_memberships
    ) ranked
    WHERE rn > 1
) dups
WHERE cm.id = dups.id;

DELETE FROM public.club_team_members ctm
USING (
    SELECT id
    FROM (
        SELECT
            id,
            ROW_NUMBER() OVER (
                PARTITION BY team_id, user_id
                ORDER BY (status = 'active') DESC, updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
            ) AS rn
        FROM public.club_team_members
    ) ranked_team
    WHERE rn > 1
) dup_team
WHERE ctm.id = dup_team.id;

CREATE UNIQUE INDEX IF NOT EXISTS uq_club_memberships_club_user
    ON public.club_memberships (club_id, user_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_club_team_members_team_user
    ON public.club_team_members (team_id, user_id);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        JOIN pg_class tbl ON tbl.oid = ix.indrelid
        JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
        WHERE ns.nspname = 'public'
          AND tbl.relname = 'workspace_members'
          AND ix.indisunique
          AND array_to_string(
              ARRAY(
                  SELECT a.attname
                  FROM unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
                  JOIN pg_attribute a ON a.attrelid = tbl.oid AND a.attnum = k.attnum
                  ORDER BY k.ord
              ),
              ','
          ) = 'workspace_id,user_id'
    ) THEN
        CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_member_user_idx
            ON public.workspace_members (workspace_id, user_id);
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        JOIN pg_class tbl ON tbl.oid = ix.indrelid
        JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
        WHERE ns.nspname = 'public'
          AND tbl.relname = 'workspace_department_members'
          AND ix.indisunique
          AND array_to_string(
              ARRAY(
                  SELECT a.attname
                  FROM unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
                  JOIN pg_attribute a ON a.attrelid = tbl.oid AND a.attnum = k.attnum
                  ORDER BY k.ord
              ),
              ','
          ) = 'department_id,member_id'
    ) THEN
        CREATE UNIQUE INDEX IF NOT EXISTS uq_dept_member_idx
            ON public.workspace_department_members (department_id, member_id);
    END IF;
END $$;
