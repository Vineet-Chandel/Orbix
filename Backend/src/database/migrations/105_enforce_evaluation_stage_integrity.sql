BEGIN;

-- Enforce same-stage relationship between club_event_evaluations and club_event_stage_submissions
DO $$
BEGIN
    IF to_regclass('public.club_event_stage_submissions') IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_constraint
            WHERE conname = 'uq_stage_submissions_id_stage'
              AND conrelid = 'public.club_event_stage_submissions'::regclass
        ) THEN
            ALTER TABLE public.club_event_stage_submissions
                ADD CONSTRAINT uq_stage_submissions_id_stage UNIQUE (id, stage_id);
        END IF;
    END IF;

    IF to_regclass('public.club_event_evaluations') IS NOT NULL
       AND to_regclass('public.club_event_stage_submissions') IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_constraint
            WHERE conname = 'fk_evaluations_submission_same_stage'
              AND conrelid = 'public.club_event_evaluations'::regclass
        ) THEN
            ALTER TABLE public.club_event_evaluations
                ADD CONSTRAINT fk_evaluations_submission_same_stage
                FOREIGN KEY (submission_id, stage_id)
                REFERENCES public.club_event_stage_submissions(id, stage_id)
                ON DELETE CASCADE
                NOT VALID;
        END IF;

        BEGIN
            ALTER TABLE public.club_event_evaluations
                VALIDATE CONSTRAINT fk_evaluations_submission_same_stage;
        EXCEPTION WHEN foreign_key_violation THEN
            NULL;
        END;
    END IF;
END;
$$;

COMMIT;
