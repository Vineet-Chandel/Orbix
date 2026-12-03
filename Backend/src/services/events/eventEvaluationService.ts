import { pool, query } from "../../database/client.js";
import { EventNotificationService } from "./eventNotificationService.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createServiceError(message: string, statusCode: number, code?: string) {
    const err: any = new Error(message);
    err.statusCode = statusCode;
    if (code) err.code = code;
    return err;
}

export class EventEvaluationService {
    /**
     * Get judging criteria for a stage (scoped by eventId when provided)
     */
    static async getJudgingCriteria(stageId: string, eventId?: string): Promise<any[]> {
        const res = eventId
            ? await query(
                `SELECT * FROM club_event_judging_criteria
                 WHERE stage_id = $1::uuid AND event_id = $2::uuid
                 ORDER BY sort_order ASC;`,
                [stageId, eventId]
            )
            : await query(
                `SELECT * FROM club_event_judging_criteria WHERE stage_id = $1::uuid ORDER BY sort_order ASC;`,
                [stageId]
            );
        return res.rows;
    }

    /**
     * Save judging criteria (rubric) for a stage inside a single atomic transaction
     */
    static async saveJudgingCriteria(
        stageId: string,
        eventId: string,
        criteriaList: Array<{
            id?: string;
            title: string;
            description?: string;
            maxScore: number;
            weightPercent: number;
            sortOrder?: number;
        }>
    ): Promise<any[]> {
        if (!Array.isArray(criteriaList)) {
            throw createServiceError("criteria must be an array.", 400);
        }

        const client = await pool.connect();
        try {
            await client.query("BEGIN;");

            const stageRes = await client.query(
                `SELECT id FROM club_event_stages WHERE id = $1::uuid AND event_id = $2::uuid LIMIT 1;`,
                [stageId, eventId]
            );
            if (!stageRes.rows[0]) {
                throw createServiceError("Stage not found for this event.", 404);
            }

            await client.query(
                `DELETE FROM club_event_judging_criteria WHERE stage_id = $1::uuid AND event_id = $2::uuid;`,
                [stageId, eventId]
            );

            const saved: any[] = [];
            let i = 0;
            for (const c of criteriaList) {
                i++;
                if (!c || typeof c.title !== "string" || !c.title.trim()) {
                    throw createServiceError("Each rubric criterion must have a non-empty title.", 400);
                }
                const maxScore = c.maxScore === undefined ? 10 : Number(c.maxScore);
                const weightPercent =
                    c.weightPercent === undefined ? 100 / (criteriaList.length || 1) : Number(c.weightPercent);

                if (!Number.isFinite(maxScore) || maxScore <= 0) {
                    throw createServiceError("Criterion maxScore must be a positive number.", 400);
                }
                if (!Number.isFinite(weightPercent) || weightPercent < 0 || weightPercent > 100) {
                    throw createServiceError("Criterion weightPercent must be between 0 and 100.", 400);
                }

                const res = await client.query(
                    `INSERT INTO club_event_judging_criteria (
                        stage_id, event_id, title, description, max_score, weight_percent, sort_order
                     ) VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7)
                     RETURNING *;`,
                    [
                        stageId,
                        eventId,
                        c.title.trim(),
                        c.description || null,
                        maxScore,
                        weightPercent,
                        c.sortOrder ?? i,
                    ]
                );
                saved.push(res.rows[0]);
            }

            await client.query("COMMIT;");
            return saved;
        } catch (err) {
            await client.query("ROLLBACK;").catch(() => {});
            throw err;
        } finally {
            client.release();
        }
    }

    /**
     * Assign judges to an event stage belonging to the specified event
     */
    static async assignJudges(
        stageId: string,
        eventId: string,
        judges: Array<{ userId: string; name?: string; email?: string; role?: string }>
    ): Promise<any[]> {
        if (!Array.isArray(judges)) {
            throw createServiceError("judges must be an array.", 400);
        }

        const client = await pool.connect();
        try {
            await client.query("BEGIN;");

            const stageRes = await client.query(
                `SELECT id FROM club_event_stages WHERE id = $1::uuid AND event_id = $2::uuid LIMIT 1;`,
                [stageId, eventId]
            );
            if (!stageRes.rows[0]) {
                throw createServiceError("Stage not found for this event.", 404);
            }

            const results: any[] = [];
            for (const j of judges) {
                if (!j || typeof j.userId !== "string" || !UUID_REGEX.test(j.userId.trim())) {
                    throw createServiceError("Each judge entry requires a valid userId UUID.", 400);
                }
                const judgeUserId = j.userId.trim();
                const res = await client.query(
                    `INSERT INTO club_event_judges (event_id, stage_id, user_id, name, email, role)
                     VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6)
                     ON CONFLICT (stage_id, user_id) DO UPDATE SET
                        event_id = EXCLUDED.event_id,
                        name = EXCLUDED.name,
                        email = EXCLUDED.email,
                        role = EXCLUDED.role
                     RETURNING *;`,
                    [eventId, stageId, judgeUserId, j.name || null, j.email || null, j.role || "judge"]
                );
                results.push(res.rows[0]);
            }

            await client.query("COMMIT;");
            return results;
        } catch (err) {
            await client.query("ROLLBACK;").catch(() => {});
            throw err;
        } finally {
            client.release();
        }
    }

    /**
     * Get assigned judges for a stage with role-based contact projection
     */
    static async getAssignedJudges(
        stageId: string,
        eventId?: string,
        options: { includeContact?: boolean } = {}
    ): Promise<any[]> {
        const includeContact = options.includeContact === true;
        const contactCols = includeContact
            ? `j.email, u.email AS user_email,`
            : "";
        const eventClause = eventId ? `AND j.event_id = $2::uuid` : "";
        const params = eventId ? [stageId, eventId] : [stageId];

        const res = await query(
            `SELECT j.id,
                    j.event_id,
                    j.stage_id,
                    j.user_id,
                    j.name,
                    ${contactCols}
                    j.role,
                    j.created_at,
                    u.username,
                    NULLIF(TRIM(CONCAT(COALESCE(u.firstname, ''), ' ', COALESCE(u.lastname, ''))), '') AS user_name
             FROM club_event_judges j
             JOIN users u ON u.id = j.user_id
             WHERE j.stage_id = $1::uuid ${eventClause}
             ORDER BY j.created_at ASC;`,
            params
        );
        return res.rows;
    }

    /**
     * Submit an evaluation score and feedback for a submission inside an atomic transaction.
     * Enforces:
     * 1. Matching submission-stage relation (submission belongs to stageId)
     * 2. Explicit judge assignment in club_event_judges for the stage/event
     * 3. Valid rubric scores against stage criteria
     * 4. Stage- and event-scoped submission status update
     */
    static async submitEvaluation(
        submissionId: string,
        stageId: string,
        judgeId: string,
        scores: Record<string, number>,
        feedback?: string,
        privateNotes?: string
    ): Promise<any> {
        if (!UUID_REGEX.test(submissionId) || !UUID_REGEX.test(stageId) || !UUID_REGEX.test(judgeId)) {
            throw createServiceError("Invalid evaluation identifier.", 400);
        }
        if (!scores || typeof scores !== "object" || Array.isArray(scores)) {
            throw createServiceError("Evaluation scores object is required.", 400);
        }

        const client = await pool.connect();
        try {
            await client.query("BEGIN;");

            // 1. Lock and verify submission + stage consistency
            const subRes = await client.query(
                `SELECT sub.id AS submission_id,
                        sub.stage_id AS submission_stage_id,
                        sub.event_id AS submission_event_id,
                        st.id AS stage_id,
                        st.event_id AS stage_event_id,
                        st.status AS stage_status
                 FROM club_event_stage_submissions sub
                 JOIN club_event_stages st ON st.id = sub.stage_id
                 WHERE sub.id = $1::uuid
                 FOR UPDATE OF sub;`,
                [submissionId]
            );
            const subRow = subRes.rows[0];
            if (!subRow) {
                throw createServiceError("Submission not found.", 404, "SUBMISSION_NOT_FOUND");
            }
            if (subRow.submission_stage_id !== stageId || subRow.stage_event_id !== subRow.submission_event_id) {
                throw createServiceError(
                    "Submission does not belong to the specified evaluation stage.",
                    409,
                    "STAGE_SUBMISSION_MISMATCH"
                );
            }
            if (subRow.stage_status === "cancelled") {
                throw createServiceError("Cannot evaluate submissions for a cancelled stage.", 409, "STAGE_CANCELLED");
            }

            // 2. Enforce judge assignment for this stage or event-wide
            const judgeRes = await client.query(
                `SELECT id, role
                 FROM club_event_judges
                 WHERE user_id = $1::uuid
                   AND event_id = $2::uuid
                   AND (stage_id = $3::uuid OR stage_id IS NULL)
                 LIMIT 1;`,
                [judgeId, subRow.stage_event_id, stageId]
            );
            if (!judgeRes.rows[0]) {
                throw createServiceError(
                    "Access forbidden: You are not an assigned judge for this evaluation stage.",
                    403,
                    "JUDGE_NOT_ASSIGNED"
                );
            }

            // 3. Fetch rubric criteria scoped to this stage + event and validate scores
            const criteriaRes = await client.query(
                `SELECT id, max_score, weight_percent
                 FROM club_event_judging_criteria
                 WHERE stage_id = $1::uuid AND event_id = $2::uuid
                 ORDER BY sort_order ASC;`,
                [stageId, subRow.stage_event_id]
            );
            const criteria = criteriaRes.rows;

            let totalScore = 0;
            let weightedScore = 0;

            for (const c of criteria) {
                const rawScore = scores[c.id];
                const score = rawScore === undefined || rawScore === null ? 0 : Number(rawScore);
                const max = Number(c.max_score || 10);
                if (!Number.isFinite(score) || score < 0 || score > max) {
                    throw createServiceError(
                        `Invalid score for criterion ${c.id}: must be between 0 and ${max}.`,
                        400,
                        "INVALID_EVALUATION_SCORE"
                    );
                }
                totalScore += score;
                const weight = Number(c.weight_percent || 0) / 100;
                weightedScore += max > 0 ? (score / max) * weight * 100 : 0;
            }

            // 4. Upsert evaluation scoped to verified stage_id and submission_id
            const evalRes = await client.query(
                `INSERT INTO club_event_evaluations (
                    stage_id, submission_id, judge_id, scores, total_score, weighted_score,
                    feedback, private_notes, status, evaluated_at, updated_at
                 ) VALUES ($1::uuid, $2::uuid, $3::uuid, $4::jsonb, $5, $6, $7, $8, 'submitted', NOW(), NOW())
                 ON CONFLICT (submission_id, judge_id) DO UPDATE SET
                    scores = EXCLUDED.scores,
                    total_score = EXCLUDED.total_score,
                    weighted_score = EXCLUDED.weighted_score,
                    feedback = EXCLUDED.feedback,
                    private_notes = EXCLUDED.private_notes,
                    status = 'submitted',
                    updated_at = NOW()
                 RETURNING *;`,
                [
                    stageId,
                    submissionId,
                    judgeId,
                    JSON.stringify(scores),
                    totalScore,
                    weightedScore,
                    feedback || null,
                    privateNotes || null,
                ]
            );

            // 5. Update submission status strictly scoped to verified id, stage_id, and event_id
            const updatedSub = await client.query(
                `UPDATE club_event_stage_submissions
                 SET status = 'evaluated', updated_at = NOW()
                 WHERE id = $1::uuid AND stage_id = $2::uuid AND event_id = $3::uuid
                 RETURNING id;`,
                [submissionId, stageId, subRow.stage_event_id]
            );
            if (!updatedSub.rows[0]) {
                throw createServiceError("Submission stage integrity check failed.", 409, "STAGE_SUBMISSION_MISMATCH");
            }

            await client.query("COMMIT;");
            return evalRes.rows[0];
        } catch (err) {
            await client.query("ROLLBACK;").catch(() => {});
            throw err;
        } finally {
            client.release();
        }
    }

    /**
     * Shortlist participants / teams and advance them to the next stage inside a transaction.
     * Verifies both stages and every registration belong to the owning event.
     */
    static async shortlistAndAdvance(
        eventId: string,
        fromStageId: string,
        toStageId: string,
        advancements: Array<{
            registrationId: string;
            teamId?: string | null;
            rank?: number;
            awardTitle?: string;
            notes?: string;
        }>
    ): Promise<any[]> {
        if (!UUID_REGEX.test(eventId) || !UUID_REGEX.test(fromStageId) || !UUID_REGEX.test(toStageId)) {
            throw createServiceError("Invalid event or stage identifier.", 400);
        }
        if (fromStageId === toStageId) {
            throw createServiceError("Source and target stages must be different.", 400);
        }
        if (!Array.isArray(advancements)) {
            throw createServiceError("advancements must be an array.", 400);
        }

        const client = await pool.connect();
        const emailDispatches: Array<{
            recipientEmail: string;
            recipientUserId: string | null;
            participantName: string;
        }> = [];
        let eventTitle = "Campus Event";
        let clubName = "Club";
        let stageName = "Next Round";

        try {
            await client.query("BEGIN;");

            const stagesCheck = await client.query(
                `SELECT id, name FROM club_event_stages WHERE event_id = $1::uuid AND id IN ($2::uuid, $3::uuid);`,
                [eventId, fromStageId, toStageId]
            );
            if (stagesCheck.rows.length < 2) {
                throw createServiceError("Invalid stage progression configuration for this event.", 400);
            }

            const toStage = stagesCheck.rows.find((s: any) => s.id === toStageId);
            stageName = toStage?.name || "Next Round";

            const eventRes = await client.query(
                `SELECT e.title, vc.name AS club_name
                 FROM club_events e
                 JOIN verified_clubs vc ON vc.id = e.club_id
                 WHERE e.id = $1::uuid
                 LIMIT 1;`,
                [eventId]
            );
            eventTitle = eventRes.rows[0]?.title || "Campus Event";
            clubName = eventRes.rows[0]?.club_name || "Club";

            const savedAdvancements: any[] = [];

            for (const item of advancements) {
                if (!item || typeof item.registrationId !== "string" || !UUID_REGEX.test(item.registrationId.trim())) {
                    throw createServiceError("Each advancement requires a valid registrationId UUID.", 400);
                }
                const registrationId = item.registrationId.trim();

                // Verify registration belongs strictly to this event before advancing
                const regRes = await client.query(
                    `SELECT id, team_id, applicant_name, applicant_email, user_id
                     FROM club_event_registrations
                     WHERE id = $1::uuid AND event_id = $2::uuid
                     LIMIT 1;`,
                    [registrationId, eventId]
                );
                const regRow = regRes.rows[0];
                if (!regRow) {
                    throw createServiceError(
                        `Registration ${registrationId} does not belong to this event.`,
                        400,
                        "REGISTRATION_EVENT_MISMATCH"
                    );
                }

                const res = await client.query(
                    `INSERT INTO club_event_stage_advancements (
                        event_id, from_stage_id, to_stage_id, registration_id, team_id,
                        status, rank, award_title, notes
                     ) VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'shortlisted', $6, $7, $8)
                     ON CONFLICT (from_stage_id, to_stage_id, registration_id) DO UPDATE SET
                        status = 'shortlisted',
                        rank = EXCLUDED.rank,
                        award_title = EXCLUDED.award_title,
                        notes = EXCLUDED.notes
                     RETURNING *;`,
                    [
                        eventId,
                        fromStageId,
                        toStageId,
                        registrationId,
                        item.teamId || regRow.team_id || null,
                        item.rank || null,
                        item.awardTitle || null,
                        item.notes || null,
                    ]
                );

                savedAdvancements.push(res.rows[0]);

                if (regRow.applicant_email) {
                    emailDispatches.push({
                        recipientEmail: regRow.applicant_email,
                        recipientUserId: regRow.user_id || null,
                        participantName: regRow.applicant_name || "Participant",
                    });
                }
            }

            await client.query("COMMIT;");

            for (const dispatch of emailDispatches) {
                EventNotificationService.dispatchEventEmail({
                    eventId,
                    stageId: toStageId,
                    triggerType: "shortlisted",
                    recipientEmail: dispatch.recipientEmail,
                    ...(dispatch.recipientUserId ? { recipientUserId: dispatch.recipientUserId } : {}),
                    participantName: dispatch.participantName,
                    eventTitle,
                    clubName,
                    stageName,
                    headline: `Congratulations! You Qualified for ${stageName}`,
                    message: `You have been selected and advanced to the next round of ${eventTitle}: ${stageName}. Check your portal for updated timeline and round details.`,
                    badgeText: "Qualified",
                    actionLabel: "View Next Round",
                }).catch(console.error);
            }

            return savedAdvancements;
        } catch (err) {
            await client.query("ROLLBACK;").catch(() => {});
            throw err;
        } finally {
            client.release();
        }
    }

    /**
     * Get advancements for an event stage with role-based field projection
     */
    static async getStageAdvancements(
        stageId: string,
        eventId?: string,
        options: { includeSensitive?: boolean } = {}
    ): Promise<any[]> {
        const includeSensitive = options.includeSensitive === true;
        const sensitiveCols = includeSensitive
            ? `a.notes, r.applicant_email,`
            : "";
        const eventClause = eventId ? `AND a.event_id = $2::uuid` : "";
        const params = eventId ? [stageId, eventId] : [stageId];

        const res = await query(
            `SELECT a.id,
                    a.event_id,
                    a.from_stage_id,
                    a.to_stage_id,
                    a.registration_id,
                    a.team_id,
                    a.status,
                    a.rank,
                    a.award_title,
                    ${sensitiveCols}
                    a.created_at,
                    r.applicant_name,
                    r.institution_name,
                    t.name AS team_name
             FROM club_event_stage_advancements a
             JOIN club_event_registrations r ON r.id = a.registration_id AND r.event_id = a.event_id
             LEFT JOIN club_event_teams t ON t.id = a.team_id
             WHERE (a.to_stage_id = $1::uuid OR a.from_stage_id = $1::uuid) ${eventClause}
             ORDER BY a.rank ASC NULLS LAST;`,
            params
        );
        return res.rows;
    }
}
