import { query } from "../../database/client.js";
import { ClubTeamService, type ClubUserPermissions } from "./clubTeamService.js";
import { ClubEventFormService } from "./clubEventFormService.js";
import { escapeCsvFormula } from "../../utils/formSecuritySanitizer.js";

/**
 * ============================================================================
 * CANONICAL ANALYTICS CALCULATION DEFINITIONS (Phase 4 Data Integrity)
 * ============================================================================
 * 1. What constitutes a registration:
 *    - One row in `club_event_registrations` (enforced unique per `(event_id, user_id)`).
 *    - Active Registrations (`totalRegistrations`): statuses in `('pending', 'registered', 'attended', 'waitlisted')`.
 *      Cancellations (`cancelled`), rejections (`rejected`), and moderation blocks (`blocked`) are excluded from
 *      active registration totals and tracked separately.
 * 2. Which statuses count toward confirmed participants:
 *    - `confirmedParticipants`: statuses in `('registered', 'attended')`.
 *      (`attended` participants were registered and checked in, so they remain part of the confirmed cohort.)
 * 3. What constitutes an actual attendee:
 *    - Strictly `status = 'attended'` in `club_event_registrations`.
 *    - Attendance is NEVER inferred from `registered` status, form submission, or response drafts.
 * 4. How attendance percentage (`attendanceRate`) is calculated:
 *    - `confirmedParticipants > 0 ? round1((actualAttendees / confirmedParticipants) * 100) : null`.
 *    - Returns `null` when `confirmedParticipants === 0` to prevent division by zero.
 *    - Absent vs Pending Check-In:
 *      - For ended/completed events (`status === 'completed'` or `COALESCE(ends_at, starts_at) < NOW()`):
 *        participants still in `status = 'registered'` are counted as `absentCount`.
 *      - For upcoming/in-progress events: participants in `status = 'registered'` are `pendingCheckinCount`.
 * 5. How cancellations and withdrawals are handled:
 *    - `status = 'cancelled'` is counted in `cancelledCount`.
 *    - Excluded from active registrations, confirmed participants, attendance rate, and capacity utilization.
 * 6. How capacity utilization is calculated:
 *    - Effective capacity = `COALESCE(NULLIF(e.capacity, 0), NULLIF(maxResponses, 0))`.
 *    - Occupied seats = active registrations (`status NOT IN ('cancelled', 'rejected', 'blocked')`).
 *    - `effectiveCapacity > 0 ? round1((occupiedSeats / effectiveCapacity) * 100) : null`.
 * 7. How form completion is determined:
 *    - Completed submissions = rows in `club_event_registrations` where `status != 'cancelled'` AND
 *      (`form_id IS NOT NULL` OR non-empty `answers` / `form_response`).
 *    - Drafts = rows in `club_event_response_drafts` for users who do NOT have an active registration row.
 *    - Drafts are NEVER treated as completed submissions.
 *    - `formCompletionRate = (completed + drafts) > 0 ? round1((completed / (completed + drafts)) * 100) : null`.
 * 8. Period comparison:
 *    - `changePct` compares current 30-day window vs previous 30-day window.
 *    - Returns `null` whenever previous baseline <= 0 (never fabricates or divides by zero).
 */

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface RegistrationStatusCounts {
    pending: number;
    registered: number;
    attended: number;
    waitlisted: number;
    rejected: number;
    cancelled: number;
    blocked: number;
}

export function round1(value: number): number {
    return Math.round(value * 10) / 10;
}

export function computeActiveRegistrations(counts: Partial<RegistrationStatusCounts>): number {
    return (
        (Number(counts.pending) || 0) +
        (Number(counts.registered) || 0) +
        (Number(counts.attended) || 0) +
        (Number(counts.waitlisted) || 0)
    );
}

export function computeConfirmedParticipants(counts: Partial<RegistrationStatusCounts>): number {
    return (Number(counts.registered) || 0) + (Number(counts.attended) || 0);
}

/**
 * Seats counting toward event capacity exclude waitlisted, cancelled, rejected, and blocked participants.
 */
export function computeCapacityOccupiedSeats(counts: Partial<RegistrationStatusCounts>): number {
    return (
        (Number(counts.pending) || 0) +
        (Number(counts.registered) || 0) +
        (Number(counts.attended) || 0)
    );
}

export function computeAttendanceRate(attended: number, confirmed: number): number | null {
    const safeConfirmed = Number(confirmed) || 0;
    const safeAttended = Number(attended) || 0;
    if (safeConfirmed <= 0) return null;
    return Math.min(100, round1((Math.max(0, safeAttended) / safeConfirmed) * 100));
}

export function computeCapacityUtilization(
    occupiedSeats: number,
    capacity: number | null | undefined
): number | null {
    if (capacity === null || capacity === undefined || Number(capacity) <= 0) return null;
    const safeOccupied = Math.max(0, Number(occupiedSeats) || 0);
    return round1((safeOccupied / Number(capacity)) * 100);
}

export function computeFormCompletionRate(
    completedSubmissions: number,
    activeDrafts: number
): number | null {
    const completed = Math.max(0, Number(completedSubmissions) || 0);
    const drafts = Math.max(0, Number(activeDrafts) || 0);
    const denom = completed + drafts;
    if (denom <= 0) return null;
    return round1((completed / denom) * 100);
}

export function computePeriodChangePct(current: number, previous: number): number | null {
    const prev = Number(previous) || 0;
    if (prev <= 0) return null;
    const curr = Number(current) || 0;
    return round1(((curr - prev) / prev) * 100);
}

export function isEventEnded(
    status: string,
    startsAt: string | Date | null,
    endsAt: string | Date | null,
    nowMs = Date.now()
): boolean {
    if (status === "completed") return true;
    const ref = endsAt || startsAt;
    if (!ref) return false;
    const ms = new Date(ref).getTime();
    return Number.isFinite(ms) && ms < nowMs;
}

export function resolveEffectiveCapacity(
    eventCapacity: number | null | undefined,
    formSettings: any
): number | null {
    const rawCandidates = [
        eventCapacity,
        formSettings?.responses?.maxResponses,
        formSettings?.maxResponses,
    ];
    for (const candidate of rawCandidates) {
        if (candidate !== null && candidate !== undefined && Number(candidate) > 0) {
            return Number(candidate);
        }
    }
    return null;
}

export function splitAttendanceOutcome(
    counts: Partial<RegistrationStatusCounts>,
    eventStatus: string,
    startsAt: string | Date | null,
    endsAt: string | Date | null,
    nowMs = Date.now()
): {
    checkedIn: number;
    absent: number;
    pendingCheckin: number;
    attendanceRate: number | null;
} {
    const attended = Number(counts.attended) || 0;
    const registeredOnly = Number(counts.registered) || 0;
    const confirmed = attended + registeredOnly;
    const ended = isEventEnded(eventStatus, startsAt, endsAt, nowMs);

    return {
        checkedIn: attended,
        absent: ended ? registeredOnly : 0,
        pendingCheckin: ended ? 0 : registeredOnly,
        attendanceRate: computeAttendanceRate(attended, confirmed),
    };
}

export const ANALYTICS_METHODOLOGY = {
    registration: "Active registrations include pending, registered, attended, and waitlisted participants (one record per user per event).",
    confirmed: "Confirmed participants include accepted ('registered') and checked-in ('attended') registrations.",
    attendee: "Actual attendees strictly reflect verified check-ins (status = 'attended'). Never inferred from registration or form submission.",
    attendanceRate: "Checked-in attendees divided by confirmed participants (registered + attended). Shown as N/A when confirmed is zero.",
    cancellations: "Withdrawn/cancelled registrations (status = 'cancelled') are tracked separately and excluded from active totals and capacity.",
    capacityUtilization: "Non-waitlisted seat-holding registrations (pending, registered, attended) divided by configured event capacity or form maxResponses limit when defined. Waitlisted, cancelled, rejected, and blocked records do not consume capacity.",
    formCompletion: "Completed form submissions on non-cancelled registrations divided by completed submissions plus unfinished drafts. Drafts are never counted as submissions.",
};

export interface ClubAnalyticsOptions {
    requestedClubId?: string | undefined;
    isAdminOverride?: boolean;
}

export class ClubAnalyticsService {
    /**
     * Authoritative club authorization check.
     * Enforces that the authenticated caller is an owner, admin, or team_lead of the target club.
     */
    static async assertAuthorizedClubStaff(
        userId: string,
        requestedClubId?: string,
        isAdminOverride = false
    ): Promise<ClubUserPermissions> {
        if (requestedClubId && !UUID_REGEX.test(requestedClubId)) {
            const err: any = new Error("Invalid club identifier.");
            err.statusCode = 400;
            throw err;
        }

        const perms = await ClubTeamService.resolveUserClubPermissions(userId, requestedClubId);
        if (!perms) {
            const err: any = new Error("No verified club workspace found for your account.");
            err.statusCode = 404;
            throw err;
        }

        if (isAdminOverride) {
            return perms;
        }

        if (!perms.isOwner && !perms.isAdmin && !perms.isTeamLead) {
            const err: any = new Error("Forbidden: Club analytics are restricted to authorized club administrators.");
            err.statusCode = 403;
            throw err;
        }

        return perms;
    }

    /**
     * Verifies event exists and belongs to the caller's authorized club.
     * Prevents cross-club event access.
     */
    static async assertAuthorizedEvent(
        userId: string,
        eventId: string,
        requestedClubId?: string,
        isAdminOverride = false
    ) {
        if (!UUID_REGEX.test(eventId)) {
            const err: any = new Error("Event not found.");
            err.statusCode = 404;
            throw err;
        }

        const eventRes = await query(
            `SELECT e.id, e.club_id AS "clubId", e.title, e.slug, e.summary, e.status,
                    e.scope, e.starts_at AS "startsAt", e.ends_at AS "endsAt", e.timezone,
                    e.location_type AS "locationType", e.venue_or_location AS "venueOrLocation",
                    e.capacity, e.is_team_event AS "isTeamEvent",
                    e.min_team_size AS "minTeamSize", e.max_team_size AS "maxTeamSize",
                    e.published_at AS "publishedAt", e.created_at AS "createdAt",
                    f.id AS "formId", f.title AS "formTitle", f.settings AS "formSettings"
             FROM club_events e
             LEFT JOIN club_event_forms f ON f.event_id = e.id
             WHERE e.id = $1
             LIMIT 1;`,
            [eventId]
        );

        const event = eventRes.rows[0];
        if (!event) {
            const err: any = new Error("Event not found.");
            err.statusCode = 404;
            throw err;
        }

        if (requestedClubId && requestedClubId !== event.clubId) {
            const err: any = new Error("Access forbidden: Event does not belong to the requested club.");
            err.statusCode = 403;
            throw err;
        }

        const perms = await this.assertAuthorizedClubStaff(userId, event.clubId, isAdminOverride);
        return { event, perms };
    }

    /**
     * Aggregated Club Dashboard Intelligence (Phase 3)
     * Uses aggregated SQL queries (zero N+1 queries, zero full-table row fetching).
     */
    static async getClubDashboardIntelligence(
        userId: string,
        options: ClubAnalyticsOptions = {}
    ) {
        const perms = await this.assertAuthorizedClubStaff(
            userId,
            options.requestedClubId,
            options.isAdminOverride
        );
        const clubId = perms.clubId;

        const [
            kpiRes,
            periodRes,
            monthlyTrendsRes,
            eventPerfRes,
            activityRes,
            draftSummaryRes,
            recentCohortsRes,
        ] = await Promise.all([
            // 1. All-time club KPI totals (single SQL pass)
            query(
                `WITH event_agg AS (
                    SELECT
                        COUNT(*) FILTER (WHERE status IN ('published', 'completed'))::int AS "eventsOrganized",
                        COUNT(*)::int AS "totalEvents",
                        COUNT(*) FILTER (WHERE status = 'published' AND starts_at > NOW())::int AS "upcomingEvents",
                        COUNT(*) FILTER (WHERE status = 'published' AND starts_at <= NOW() AND COALESCE(ends_at, starts_at) >= NOW())::int AS "liveNowEvents",
                        COUNT(*) FILTER (WHERE status = 'published' AND COALESCE(ends_at, starts_at) >= NOW())::int AS "activeEvents",
                        COUNT(*) FILTER (WHERE status = 'completed' OR (status = 'published' AND COALESCE(ends_at, starts_at) < NOW()))::int AS "completedEvents",
                        COUNT(*) FILTER (WHERE status = 'draft')::int AS "draftEvents",
                        COUNT(*) FILTER (WHERE status = 'cancelled')::int AS "cancelledEvents"
                    FROM club_events
                    WHERE club_id = $1
                ),
                reg_agg AS (
                    SELECT
                        COUNT(*) FILTER (WHERE status IN ('pending', 'registered', 'attended', 'waitlisted'))::int AS "totalRegistrations",
                        COUNT(*) FILTER (WHERE status IN ('registered', 'attended'))::int AS "confirmedParticipants",
                        COUNT(*) FILTER (WHERE status = 'attended')::int AS "totalAttendees",
                        COUNT(*) FILTER (WHERE status = 'pending')::int AS "pendingReviews",
                        COUNT(*) FILTER (WHERE status = 'cancelled')::int AS "cancelledRegistrations"
                    FROM club_event_registrations
                    WHERE club_id = $1
                )
                SELECT e.*, r.* FROM event_agg e CROSS JOIN reg_agg r;`,
                [clubId]
            ),
            // 2. Last 30 days vs Previous 30 days comparison (for period-over-period KPIs)
            query(
                `SELECT
                    COUNT(*) FILTER (WHERE status IN ('published', 'completed') AND COALESCE(published_at, created_at) >= NOW() - INTERVAL '30 days')::int AS "eventsCurr30",
                    COUNT(*) FILTER (WHERE status IN ('published', 'completed') AND COALESCE(published_at, created_at) >= NOW() - INTERVAL '60 days' AND COALESCE(published_at, created_at) < NOW() - INTERVAL '30 days')::int AS "eventsPrev30"
                 FROM club_events
                 WHERE club_id = $1;`,
                [clubId]
            ),
            // 3. Monthly registration & attendance trends (last 12 calendar months, registration cohorts)
            query(
                `WITH months AS (
                    SELECT generate_series(
                        date_trunc('month', NOW() AT TIME ZONE 'UTC' - INTERVAL '11 months'),
                        date_trunc('month', NOW() AT TIME ZONE 'UTC'),
                        INTERVAL '1 month'
                    ) AS month_start
                ),
                ev_m AS (
                    SELECT date_trunc('month', starts_at AT TIME ZONE 'UTC') AS m,
                           COUNT(*) FILTER (WHERE status IN ('published', 'completed'))::int AS events_count
                    FROM club_events
                    WHERE club_id = $1 AND starts_at >= (date_trunc('month', NOW() AT TIME ZONE 'UTC' - INTERVAL '11 months') AT TIME ZONE 'UTC')
                    GROUP BY 1
                ),
                reg_m AS (
                    SELECT date_trunc('month', r.registered_at AT TIME ZONE 'UTC') AS m,
                           COUNT(*) FILTER (WHERE r.status IN ('pending', 'registered', 'attended', 'waitlisted'))::int AS registrations_count,
                           COUNT(*) FILTER (WHERE r.status IN ('registered', 'attended'))::int AS confirmed_count,
                           COUNT(*) FILTER (WHERE r.status = 'attended')::int AS attendees_count
                    FROM club_event_registrations r
                    WHERE r.club_id = $1 AND r.registered_at >= (date_trunc('month', NOW() AT TIME ZONE 'UTC' - INTERVAL '11 months') AT TIME ZONE 'UTC')
                    GROUP BY 1
                )
                SELECT
                    to_char(months.month_start, 'YYYY-MM') AS "monthKey",
                    to_char(months.month_start, 'Mon') AS "label",
                    EXTRACT(YEAR FROM months.month_start)::int AS "year",
                    COALESCE(ev_m.events_count, 0) AS "eventsCount",
                    COALESCE(reg_m.registrations_count, 0) AS "registrationsCount",
                    COALESCE(reg_m.confirmed_count, 0) AS "confirmedCount",
                    COALESCE(reg_m.attendees_count, 0) AS "attendeesCount"
                FROM months
                LEFT JOIN ev_m ON ev_m.m = months.month_start
                LEFT JOIN reg_m ON reg_m.m = months.month_start
                ORDER BY months.month_start ASC;`,
                [clubId]
            ),
            // 4. Per-event performance & attention metrics (single GROUP BY query)
            query(
                `SELECT
                    e.id AS "eventId",
                    e.title,
                    e.slug,
                    e.status,
                    COALESCE(e.scope, 'CAMPUS') AS "scope",
                    e.starts_at AS "startsAt",
                    e.ends_at AS "endsAt",
                    e.timezone,
                    e.capacity,
                    f.settings AS "formSettings",
                    COUNT(r.id) FILTER (WHERE r.status IN ('pending', 'registered', 'attended', 'waitlisted'))::int AS "registrationsCount",
                    COUNT(r.id) FILTER (WHERE r.status IN ('pending', 'registered', 'attended'))::int AS "occupiedSeats",
                    COUNT(r.id) FILTER (WHERE r.status IN ('registered', 'attended'))::int AS "confirmedCount",
                    COUNT(r.id) FILTER (WHERE r.status = 'attended')::int AS "attendeesCount",
                    COUNT(r.id) FILTER (WHERE r.status = 'pending')::int AS "pendingCount",
                    COUNT(r.id) FILTER (WHERE r.status = 'registered')::int AS "registeredOnlyCount",
                    COUNT(r.id) FILTER (WHERE r.status = 'cancelled')::int AS "cancelledCount"
                 FROM club_events e
                 LEFT JOIN club_event_forms f ON f.event_id = e.id
                 LEFT JOIN club_event_registrations r ON r.event_id = e.id
                 WHERE e.club_id = $1
                 GROUP BY e.id, f.settings
                 ORDER BY e.starts_at DESC;`,
                [clubId]
            ),
            // 5. Genuine recent club activity feed (real database timestamps only)
            query(
                `WITH raw_activity AS (
                    SELECT
                        'event_published:' || e.id::text AS "id",
                        'event_published'::text AS "type",
                        e.id AS "eventId",
                        e.title AS "eventTitle",
                        'Published event "' || e.title || '"' AS "description",
                        e.published_at AS "occurredAt"
                    FROM club_events e
                    WHERE e.club_id = $1 AND e.published_at IS NOT NULL

                    UNION ALL

                    SELECT
                        'event_completed:' || e.id::text AS "id",
                        'event_completed'::text AS "type",
                        e.id AS "eventId",
                        e.title AS "eventTitle",
                        'Marked "' || e.title || '" as completed' AS "description",
                        e.updated_at AS "occurredAt"
                    FROM club_events e
                    WHERE e.club_id = $1 AND e.status = 'completed'

                    UNION ALL

                    SELECT
                        'registration_received:' || r.id::text AS "id",
                        'registration_received'::text AS "type",
                        r.event_id AS "eventId",
                        e.title AS "eventTitle",
                        COALESCE(NULLIF(TRIM(r.applicant_name), ''), 'A participant') || ' registered for "' || e.title || '"' AS "description",
                        r.registered_at AS "occurredAt"
                    FROM club_event_registrations r
                    JOIN club_events e ON e.id = r.event_id
                    WHERE r.club_id = $1 AND r.status != 'cancelled'

                    UNION ALL

                    SELECT
                        'attendance_updated:' || r.id::text AS "id",
                        'attendance_updated'::text AS "type",
                        r.event_id AS "eventId",
                        e.title AS "eventTitle",
                        COALESCE(NULLIF(TRIM(r.applicant_name), ''), 'A participant') || ' checked in to "' || e.title || '"' AS "description",
                        r.checked_in_at AS "occurredAt"
                    FROM club_event_registrations r
                    JOIN club_events e ON e.id = r.event_id
                    WHERE r.club_id = $1 AND r.status = 'attended' AND r.checked_in_at IS NOT NULL

                    UNION ALL

                    SELECT
                        'registration_milestone:' || m.event_id::text || ':' || m.rn::text AS "id",
                        'registration_milestone'::text AS "type",
                        m.event_id AS "eventId",
                        m.event_title AS "eventTitle",
                        '"' || m.event_title || '" reached ' || m.rn::text || ' active registrations' AS "description",
                        m.occurred_at AS "occurredAt"
                    FROM (
                        SELECT
                            r.event_id,
                            e.title AS event_title,
                            r.registered_at AS occurred_at,
                            ROW_NUMBER() OVER (PARTITION BY r.event_id ORDER BY r.registered_at ASC) AS rn
                        FROM club_event_registrations r
                        JOIN club_events e ON e.id = r.event_id
                        WHERE r.club_id = $1 AND r.status IN ('pending', 'registered', 'attended', 'waitlisted')
                    ) m
                    WHERE m.rn IN (10, 25, 50, 100, 250)
                )
                SELECT "id", "type", "eventId", "eventTitle", "description", "occurredAt"
                FROM raw_activity
                WHERE "occurredAt" IS NOT NULL
                ORDER BY "occurredAt" DESC
                LIMIT 15;`,
                [clubId]
            ),
            // 6. Registration & attendance 30d vs prev 30d comparison
            query(
                `SELECT
                    COUNT(*) FILTER (WHERE status IN ('pending', 'registered', 'attended', 'waitlisted') AND registered_at >= NOW() - INTERVAL '30 days')::int AS "regsCurr30",
                    COUNT(*) FILTER (WHERE status IN ('pending', 'registered', 'attended', 'waitlisted') AND registered_at >= NOW() - INTERVAL '60 days' AND registered_at < NOW() - INTERVAL '30 days')::int AS "regsPrev30",
                    COUNT(*) FILTER (WHERE status = 'attended' AND COALESCE(checked_in_at, updated_at) >= NOW() - INTERVAL '30 days')::int AS "attCurr30",
                    COUNT(*) FILTER (WHERE status = 'attended' AND COALESCE(checked_in_at, updated_at) >= NOW() - INTERVAL '60 days' AND COALESCE(checked_in_at, updated_at) < NOW() - INTERVAL '30 days')::int AS "attPrev30",
                    COUNT(*) FILTER (WHERE status IN ('registered', 'attended') AND registered_at >= NOW() - INTERVAL '30 days')::int AS "confCurr30",
                    COUNT(*) FILTER (WHERE status IN ('registered', 'attended') AND registered_at >= NOW() - INTERVAL '60 days' AND registered_at < NOW() - INTERVAL '30 days')::int AS "confPrev30"
                 FROM club_event_registrations
                 WHERE club_id = $1;`,
                [clubId]
            ),
            // Last 30 UTC calendar days including today, grouped into five non-overlapping buckets.
            query(
                `WITH bounds AS (
                    SELECT (NOW() AT TIME ZONE 'UTC')::date - 29 AS first_day,
                           (NOW() AT TIME ZONE 'UTC')::date + 1 AS last_day
                ), buckets AS (
                    SELECT first_day + offset_days AS start_day, LEAST(first_day + offset_days + 7, last_day) AS end_day
                    FROM bounds CROSS JOIN generate_series(0, 28, 7) AS offset_days
                )
                SELECT to_char(b.start_day, 'YYYY-MM-DD') AS "monthKey",
                       to_char(b.start_day, 'DD Mon') AS label,
                       EXTRACT(YEAR FROM b.start_day)::int AS year,
                       COUNT(r.id) FILTER (WHERE r.status IN ('pending','registered','attended','waitlisted'))::int AS "registrationsCount",
                       COUNT(r.id) FILTER (WHERE r.status IN ('registered','attended'))::int AS "confirmedCount",
                       COUNT(r.id) FILTER (WHERE r.status = 'attended')::int AS "attendeesCount"
                FROM buckets b LEFT JOIN club_event_registrations r
                    ON r.club_id = $1 AND r.registered_at >= (b.start_day::timestamp AT TIME ZONE 'UTC')
                    AND r.registered_at < (b.end_day::timestamp AT TIME ZONE 'UTC')
                GROUP BY b.start_day ORDER BY b.start_day`,
                [clubId]
            ),
        ]);

        const kpiRow = kpiRes.rows[0] || {};
        const periodEv = periodRes.rows[0] || {};
        const periodReg = draftSummaryRes.rows[0] || {};

        const nowMs = Date.now();
        const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
        const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;

        const eventPerformance = eventPerfRes.rows.map((row: any) => {
            const effectiveCapacity = resolveEffectiveCapacity(row.capacity, row.formSettings);
            const occupiedSeats = Number(row.occupiedSeats ?? row.registrationsCount) || 0;
            const utilizationPct = computeCapacityUtilization(occupiedSeats, effectiveCapacity);
            const ended = (row.status === "published" || row.status === "completed") && isEventEnded(row.status, row.startsAt, row.endsAt, nowMs);
            const attendanceRate = ended ? computeAttendanceRate(row.attendeesCount, row.confirmedCount) : null;

            return {
                eventId: row.eventId,
                title: row.title,
                slug: row.slug,
                status: row.status,
                scope: row.scope,
                startsAt: row.startsAt,
                endsAt: row.endsAt,
                timezone: row.timezone,
                capacity: effectiveCapacity,
                occupiedSeats,
                capacityUtilizationPct: utilizationPct,
                registrationsCount: row.registrationsCount,
                confirmedCount: row.confirmedCount,
                attendeesCount: row.attendeesCount,
                pendingCount: row.pendingCount,
                registeredOnlyCount: row.registeredOnlyCount,
                cancelledCount: row.cancelledCount,
                attendanceRate,
                isEnded: ended,
                lifecycle: ended ? "completed" : row.status === "published" ? (new Date(row.startsAt).getTime() > nowMs ? "upcoming" : "ongoing") : row.status,
            };
        });

        const endedEvents = eventPerformance.filter((ev) => ev.isEnded);
        const overallAttendanceRate = computeAttendanceRate(
            endedEvents.reduce((sum, ev) => sum + ev.attendeesCount, 0),
            endedEvents.reduce((sum, ev) => sum + ev.confirmedCount, 0)
        );

        // Build actionable attention items strictly backed by real data
        const attentionItems: Array<{
            id: string;
            severity: "high" | "medium" | "info";
            category: "reconciliation" | "capacity" | "low_registrations" | "pending_reviews" | "upcoming";
            eventId: string;
            eventTitle: string;
            message: string;
            metricLabel: string;
            actionRoute: string;
        }> = [];

        for (const ev of eventPerformance) {
            const startsMs = new Date(ev.startsAt).getTime();
            const isUpcoming = ev.status === "published" && Number.isFinite(startsMs) && startsMs >= nowMs;
            const msUntilStart = startsMs - nowMs;

            if (ev.pendingCount > 0 && ev.status !== "cancelled") {
                attentionItems.push({
                    id: `pending:${ev.eventId}`,
                    severity: "medium",
                    category: "pending_reviews",
                    eventId: ev.eventId,
                    eventTitle: ev.title,
                    message: `${ev.pendingCount} pending registration${ev.pendingCount === 1 ? "" : "s"} awaiting review.`,
                    metricLabel: `${ev.pendingCount} pending`,
                    actionRoute: `/club/events/${ev.eventId}`,
                });
            }

            if (ev.isEnded && ev.status === "published" && ev.registeredOnlyCount > 0) {
                attentionItems.push({
                    id: `reconcile:${ev.eventId}`,
                    severity: "high",
                    category: "reconciliation",
                    eventId: ev.eventId,
                    eventTitle: ev.title,
                    message: `Session ended with ${ev.registeredOnlyCount} un-reconciled participant${ev.registeredOnlyCount === 1 ? "" : "s"} still marked registered.`,
                    metricLabel: `${ev.attendeesCount}/${ev.confirmedCount} checked in`,
                    actionRoute: `/club/analytics?eventId=${ev.eventId}`,
                });
            }

            if (isUpcoming && ev.capacityUtilizationPct !== null && ev.capacityUtilizationPct >= 80) {
                attentionItems.push({
                    id: `capacity:${ev.eventId}`,
                    severity: ev.capacityUtilizationPct >= 95 ? "high" : "medium",
                    category: "capacity",
                    eventId: ev.eventId,
                    eventTitle: ev.title,
                    message: `Approaching capacity (${ev.occupiedSeats}/${ev.capacity} seats filled).`,
                    metricLabel: `${ev.capacityUtilizationPct}% full`,
                    actionRoute: `/club/analytics?eventId=${ev.eventId}`,
                });
            }

            if (isUpcoming && msUntilStart <= fourteenDaysMs && ev.registrationsCount < 5) {
                attentionItems.push({
                    id: `low_reg:${ev.eventId}`,
                    severity: msUntilStart <= sevenDaysMs ? "high" : "info",
                    category: "low_registrations",
                    eventId: ev.eventId,
                    eventTitle: ev.title,
                    message: `Low registration volume (${ev.registrationsCount} active) ahead of scheduled start.`,
                    metricLabel: `${ev.registrationsCount} registered`,
                    actionRoute: `/club/analytics?eventId=${ev.eventId}`,
                });
            }
        }

        // Sort attention items by severity (high -> medium -> info)
        const severityOrder: Record<string, number> = { high: 0, medium: 1, info: 2 };
        attentionItems.sort((a, b) => (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9));

        const upcomingEventsList = eventPerformance
            .filter((ev) => ev.status === "published" && new Date(ev.startsAt).getTime() > nowMs)
            .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
            .slice(0, 6);

        // Keep enough rows for every dashboard filter without sending the full event catalogue.
        const reconciled = eventPerformance.filter(ev => ev.isEnded && ev.attendanceRate !== null && ev.registeredOnlyCount === 0);
        const candidateIds = new Set([
            ...eventPerformance.slice(0, 6),
            ...[...reconciled].sort((a, b) => b.attendanceRate! - a.attendanceRate!).slice(0, 6),
            ...[...reconciled].sort((a, b) => a.attendanceRate! - b.attendanceRate!).slice(0, 6),
            ...[...eventPerformance].sort((a, b) => b.attendeesCount - a.attendeesCount).slice(0, 6),
            ...[...eventPerformance].sort((a, b) => b.registrationsCount - a.registrationsCount).slice(0, 6),
        ].map(ev => ev.eventId));

        return {
            success: true,
            clubId,
            kpis: {
                totalEventsOrganized: kpiRow.eventsOrganized || 0,
                totalEvents: kpiRow.totalEvents || 0,
                totalRegistrations: kpiRow.totalRegistrations || 0,
                confirmedParticipants: kpiRow.confirmedParticipants || 0,
                totalActualAttendees: kpiRow.totalAttendees || 0,
                averageAttendanceRate: overallAttendanceRate,
                upcomingEvents: kpiRow.upcomingEvents || 0,
                activeEvents: kpiRow.activeEvents || 0,
                liveNowEvents: kpiRow.liveNowEvents || 0,
                completedEvents: kpiRow.completedEvents || 0,
                draftEvents: kpiRow.draftEvents || 0,
                cancelledEvents: kpiRow.cancelledEvents || 0,
                pendingReviews: kpiRow.pendingReviews || 0,
                cancelledRegistrations: kpiRow.cancelledRegistrations || 0,
                comparisons: {
                    windowDays: 30,
                    eventsOrganizedChangePct: computePeriodChangePct(
                        periodEv.eventsCurr30 || 0,
                        periodEv.eventsPrev30 || 0
                    ),
                    registrationsChangePct: computePeriodChangePct(
                        periodReg.regsCurr30 || 0,
                        periodReg.regsPrev30 || 0
                    ),
                    attendeesChangePct: computePeriodChangePct(
                        periodReg.attCurr30 || 0,
                        periodReg.attPrev30 || 0
                    ),
                    attendanceRateDeltaPts:
                        null // Check-in timestamps and registration cohorts are not equivalent denominators.,
                },
            },
            trends: monthlyTrendsRes.rows,
            recentCohorts: recentCohortsRes.rows,
            eventPerformance: eventPerformance.filter(ev => candidateIds.has(ev.eventId)),
            upcomingEvents: upcomingEventsList,
            attentionRequired: attentionItems.slice(0, 10),
            recentActivity: activityRes.rows,
            methodology: ANALYTICS_METHODOLOGY,
        };
    }

    /**
     * Club-Wide Event Tracking Overview with status & date range filters (Phase 2A & 2D)
     */
    static async getEventTrackingOverview(
        userId: string,
        filters: {
            requestedClubId?: string | undefined;
            isAdminOverride?: boolean;
            status?: string | undefined;
            startDate?: string | undefined;
            endDate?: string | undefined;
            search?: string | undefined;
        } = {}
    ) {
        const perms = await this.assertAuthorizedClubStaff(
            userId,
            filters.requestedClubId,
            filters.isAdminOverride
        );
        const clubId = perms.clubId;

        const whereClauses: string[] = ["e.club_id = $1"];
        const params: any[] = [clubId];

        if (filters.status && filters.status !== "all") {
            params.push(filters.status);
            whereClauses.push(`e.status = $${params.length}`);
        }

        if (filters.startDate) {
            const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(filters.startDate);
            params.push(filters.startDate);
            whereClauses.push(
                isDateOnly
                    ? `(e.starts_at AT TIME ZONE COALESCE(NULLIF(e.timezone, ''), 'Asia/Kolkata'))::date >= $${params.length}::date`
                    : `e.starts_at >= $${params.length}::timestamptz`
            );
        }

        if (filters.endDate) {
            const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(filters.endDate);
            params.push(filters.endDate);
            whereClauses.push(
                isDateOnly
                    ? `(e.starts_at AT TIME ZONE COALESCE(NULLIF(e.timezone, ''), 'Asia/Kolkata'))::date <= $${params.length}::date`
                    : `e.starts_at <= $${params.length}::timestamptz`
            );
        }

        if (filters.search && filters.search.trim()) {
            params.push(`%${filters.search.trim()}%`);
            whereClauses.push(
                `(e.title ILIKE $${params.length} OR COALESCE(e.summary, '') ILIKE $${params.length} OR COALESCE(e.venue_or_location, '') ILIKE $${params.length})`
            );
        }

        const whereSql = whereClauses.join(" AND ");

        const [res, trendRes] = await Promise.all([
            query(
            `WITH draft_counts AS (
                SELECT d.event_id,
                       COUNT(*)::int AS active_drafts_count
                FROM club_event_response_drafts d
                WHERE NOT EXISTS (
                    SELECT 1 FROM club_event_registrations r
                    WHERE r.event_id = d.event_id
                      AND r.user_id = d.user_id
                      AND r.status != 'cancelled'
                )
                GROUP BY d.event_id
            )
            SELECT
                e.id AS "eventId",
                e.title,
                e.slug,
                e.summary,
                e.status,
                COALESCE(e.scope, 'CAMPUS') AS "scope",
                e.starts_at AS "startsAt",
                e.ends_at AS "endsAt",
                e.timezone,
                CASE WHEN e.location_type = 'online' THEN 'virtual' ELSE e.location_type END AS "locationType",
                e.venue_or_location AS "venueOrLocation",
                e.capacity,
                COALESCE(e.is_team_event, false) AS "isTeamEvent",
                e.min_team_size AS "minTeamSize",
                e.max_team_size AS "maxTeamSize",
                e.published_at AS "publishedAt",
                f.id AS "formId",
                f.settings AS "formSettings",
                COALESCE(dc.active_drafts_count, 0) AS "activeDraftsCount",
                COUNT(r.id) FILTER (WHERE r.status IN ('pending', 'registered', 'attended', 'waitlisted'))::int AS "totalRegistrations",
                COUNT(r.id) FILTER (WHERE r.status IN ('pending', 'registered', 'attended'))::int AS "occupiedSeats",
                COUNT(r.id) FILTER (WHERE r.status IN ('registered', 'attended'))::int AS "confirmedParticipants",
                COUNT(r.id) FILTER (WHERE r.status = 'attended')::int AS "checkedInParticipants",
                COUNT(r.id) FILTER (WHERE r.status = 'pending')::int AS "pendingCount",
                COUNT(r.id) FILTER (WHERE r.status = 'registered')::int AS "registeredOnlyCount",
                COUNT(r.id) FILTER (WHERE r.status = 'waitlisted')::int AS "waitlistedCount",
                COUNT(r.id) FILTER (WHERE r.status = 'cancelled')::int AS "cancelledCount",
                COUNT(r.id) FILTER (WHERE r.status IN ('rejected', 'blocked'))::int AS "rejectedCount",
                COUNT(r.id) FILTER (WHERE r.status != 'cancelled' AND (r.form_id IS NOT NULL OR (r.answers IS NOT NULL AND r.answers != '{}'::jsonb) OR (r.form_response IS NOT NULL AND r.form_response != '{}'::jsonb)))::int AS "formSubmissionsCount"
             FROM club_events e
             LEFT JOIN club_event_forms f ON f.event_id = e.id
             LEFT JOIN draft_counts dc ON dc.event_id = e.id
             LEFT JOIN club_event_registrations r ON r.event_id = e.id
             WHERE ${whereSql}
             GROUP BY e.id, f.id, f.settings, dc.active_drafts_count
             ORDER BY e.starts_at DESC;`,
            params
            ),
            query(
            `WITH months AS (
                SELECT generate_series(
                    date_trunc('month', NOW() - INTERVAL '5 months'),
                    date_trunc('month', NOW()),
                    INTERVAL '1 month'
                ) AS month_start
            ),
            filtered_events AS (
                SELECT e.id, e.starts_at, e.status
                FROM club_events e
                WHERE ${whereSql}
            ),
            ev_m AS (
                SELECT date_trunc('month', starts_at) AS m,
                       COUNT(*)::int AS events_count
                FROM filtered_events
                WHERE starts_at >= date_trunc('month', NOW() - INTERVAL '5 months')
                GROUP BY 1
            ),
            reg_m AS (
                SELECT date_trunc('month', r.registered_at) AS m,
                       COUNT(*) FILTER (WHERE r.status IN ('pending', 'registered', 'attended', 'waitlisted'))::int AS registrations_count,
                       COUNT(*) FILTER (WHERE r.status IN ('registered', 'attended'))::int AS confirmed_count,
                       COUNT(*) FILTER (WHERE r.status = 'attended')::int AS attendees_count
                FROM club_event_registrations r
                JOIN filtered_events fe ON fe.id = r.event_id
                WHERE r.registered_at >= date_trunc('month', NOW() - INTERVAL '5 months')
                GROUP BY 1
            )
            SELECT
                to_char(months.month_start, 'YYYY-MM') AS "monthKey",
                to_char(months.month_start, 'Mon') AS "label",
                EXTRACT(YEAR FROM months.month_start)::int AS "year",
                COALESCE(ev_m.events_count, 0) AS "eventsCount",
                COALESCE(reg_m.registrations_count, 0) AS "registrationsCount",
                COALESCE(reg_m.confirmed_count, 0) AS "confirmedCount",
                COALESCE(reg_m.attendees_count, 0) AS "attendeesCount"
            FROM months
            LEFT JOIN ev_m ON ev_m.m = months.month_start
            LEFT JOIN reg_m ON reg_m.m = months.month_start
            ORDER BY months.month_start ASC;`,
            params
            ),
        ]);

        const nowMs = Date.now();
        const events = res.rows.map((row: any) => {
            const capacity = resolveEffectiveCapacity(row.capacity, row.formSettings);
            const occupiedSeats = Number(row.occupiedSeats ?? 0);
            const attendance = splitAttendanceOutcome(
                {
                    attended: row.checkedInParticipants,
                    registered: row.registeredOnlyCount,
                },
                row.status,
                row.startsAt,
                row.endsAt,
                nowMs
            );

            return {
                eventId: row.eventId,
                title: row.title,
                slug: row.slug,
                summary: row.summary,
                status: row.status,
                scope: row.scope,
                startsAt: row.startsAt,
                endsAt: row.endsAt,
                timezone: row.timezone,
                locationType: row.locationType,
                venueOrLocation: row.venueOrLocation,
                isTeamEvent: row.isTeamEvent,
                capacity,
                occupiedSeats,
                capacityUtilizationPct: computeCapacityUtilization(occupiedSeats, capacity),
                totalRegistrations: row.totalRegistrations,
                confirmedParticipants: row.confirmedParticipants,
                checkedInParticipants: attendance.checkedIn,
                absentParticipants: attendance.absent,
                pendingCheckinParticipants: attendance.pendingCheckin,
                attendanceRate: attendance.attendanceRate,
                pendingCount: row.pendingCount,
                waitlistedCount: row.waitlistedCount,
                cancelledCount: row.cancelledCount,
                rejectedCount: row.rejectedCount,
                hasForm: Boolean(row.formId),
                formSubmissionsCount: row.formSubmissionsCount,
                activeDraftsCount: row.activeDraftsCount,
                formCompletionRate: row.formId
                    ? computeFormCompletionRate(row.formSubmissionsCount, row.activeDraftsCount)
                    : null,
            };
        });

        const totalEvents = events.length;
        const upcomingEvents = events.filter(
            (e) => e.status === "published" && new Date(e.endsAt || e.startsAt).getTime() >= nowMs
        ).length;
        const completedEvents = events.filter((e) => e.status === "completed").length;
        const draftEvents = events.filter((e) => e.status === "draft").length;
        const cancelledEvents = events.filter((e) => e.status === "cancelled").length;

        const totalRegistrations = events.reduce((sum, e) => sum + e.totalRegistrations, 0);
        const totalConfirmedParticipants = events.reduce((sum, e) => sum + e.confirmedParticipants, 0);
        const totalCheckedInParticipants = events.reduce((sum, e) => sum + e.checkedInParticipants, 0);
        const totalCancelledRegistrations = events.reduce((sum, e) => sum + e.cancelledCount, 0);
        const overallAttendanceRate = computeAttendanceRate(
            totalCheckedInParticipants,
            totalConfirmedParticipants
        );

        return {
            success: true,
            clubId,
            overview: {
                totalEvents,
                upcomingEvents,
                completedEvents,
                draftEvents,
                cancelledEvents,
                totalRegistrations,
                totalConfirmedParticipants,
                totalCheckedInParticipants,
                totalCancelledRegistrations,
                overallAttendanceRate,
            },
            trend: trendRes.rows,
            events,
            methodology: ANALYTICS_METHODOLOGY,
        };
    }

    /**
     * Comprehensive Individual Event Analytics (Phase 2B)
     */
    static async getIndividualEventAnalytics(
        userId: string,
        eventId: string,
        options: ClubAnalyticsOptions = {}
    ) {
        const { event } = await this.assertAuthorizedEvent(
            userId,
            eventId,
            options.requestedClubId,
            options.isAdminOverride
        );

        const tz = event.timezone || "Asia/Kolkata";

        const [
            regSummaryRes,
            regTrendRes,
            checkinTrendRes,
            draftsRes,
            teamStatsRes,
            stageStatsRes,
            formStatsResult,
        ] = await Promise.all([
            // 1. Status distribution & form completion counts
            query(
                `SELECT
                    COUNT(*)::int AS "totalRecords",
                    COUNT(*) FILTER (WHERE status = 'pending')::int AS "pending",
                    COUNT(*) FILTER (WHERE status = 'registered')::int AS "registered",
                    COUNT(*) FILTER (WHERE status = 'attended')::int AS "attended",
                    COUNT(*) FILTER (WHERE status = 'waitlisted')::int AS "waitlisted",
                    COUNT(*) FILTER (WHERE status = 'rejected')::int AS "rejected",
                    COUNT(*) FILTER (WHERE status = 'cancelled')::int AS "cancelled",
                    COUNT(*) FILTER (WHERE status = 'blocked')::int AS "blocked",
                    COUNT(*) FILTER (WHERE status = 'attended' AND checked_in_at IS NOT NULL)::int AS "timestampedCheckins",
                    COUNT(*) FILTER (WHERE status != 'cancelled' AND (form_id IS NOT NULL OR (answers IS NOT NULL AND answers != '{}'::jsonb) OR (form_response IS NOT NULL AND form_response != '{}'::jsonb)))::int AS "completedFormSubmissions",
                    COUNT(*) FILTER (WHERE is_attendee_under_18 = true AND COALESCE(guardian_consent_status, 'pending') != 'verified')::int AS "pendingGuardianConsents"
                 FROM club_event_registrations
                 WHERE event_id = $1 AND club_id = $2;`,
                [eventId, event.clubId]
            ),
            // 2. Daily registration trend (grouped in event timezone)
            query(
                `SELECT
                    to_char(registered_at AT TIME ZONE $3, 'YYYY-MM-DD') AS "date",
                    COUNT(*) FILTER (WHERE status NOT IN ('cancelled', 'rejected', 'blocked'))::int AS "activeCount",
                    COUNT(*) FILTER (WHERE status = 'cancelled')::int AS "cancelledCount",
                    COUNT(*)::int AS "totalCount"
                 FROM club_event_registrations
                 WHERE event_id = $1 AND club_id = $2 AND registered_at IS NOT NULL
                 GROUP BY 1
                 ORDER BY 1 ASC;`,
                [eventId, event.clubId, tz]
            ),
            // 3. Hourly/daily check-in trend when checked_in_at timestamp data exists
            query(
                `SELECT
                    to_char(date_trunc('hour', checked_in_at AT TIME ZONE $3), 'YYYY-MM-DD HH24:00') AS "bucket",
                    COUNT(*)::int AS "count"
                 FROM club_event_registrations
                 WHERE event_id = $1 AND club_id = $2 AND status = 'attended' AND checked_in_at IS NOT NULL
                 GROUP BY 1
                 ORDER BY 1 ASC;`,
                [eventId, event.clubId, tz]
            ),
            // 4. Unfinished drafts count (never counted as completed submissions)
            query(
                `SELECT COUNT(*)::int AS "activeDraftsCount"
                 FROM club_event_response_drafts d
                 WHERE d.event_id = $1
                   AND NOT EXISTS (
                       SELECT 1 FROM club_event_registrations r
                       WHERE r.event_id = d.event_id
                         AND r.user_id = d.user_id
                         AND r.status != 'cancelled'
                   );`,
                [eventId]
            ),
            // 5. Team participation metrics (when team event)
            query(
                `SELECT
                    COUNT(DISTINCT t.id)::int AS "totalTeams",
                    COUNT(DISTINCT t.id) FILTER (WHERE t.status IN ('registered', 'attended'))::int AS "confirmedTeams",
                    COALESCE((SELECT COUNT(*)::int FROM club_event_team_members tm JOIN club_event_teams tt ON tt.id = tm.team_id WHERE tt.event_id = $1), 0) AS "teamMembersCount",
                    COALESCE((SELECT COUNT(*)::int FROM club_event_team_invitations ti JOIN club_event_teams tt ON tt.id = ti.team_id WHERE tt.event_id = $1 AND ti.status = 'pending'), 0) AS "pendingTeamInvites"
                 FROM club_event_teams t
                 WHERE t.event_id = $1;`,
                [eventId]
            ),
            // 6. Stage/round participation metrics (if event uses multi-stage pipeline)
            query(
                `SELECT
                    COUNT(DISTINCT s.id)::int AS "stagesCount",
                    COALESCE((SELECT COUNT(*)::int FROM club_event_stage_submissions sub WHERE sub.event_id = $1), 0) AS "stageSubmissionsCount"
                 FROM club_event_stages s
                 WHERE s.event_id = $1;`,
                [eventId]
            ),
            // 7. Reuse existing ClubEventFormService.getFormStats when form exists
            event.formId
                ? ClubEventFormService.getFormStats(eventId, userId).catch(() => null)
                : Promise.resolve(null),
        ]);

        const counts: RegistrationStatusCounts & {
            totalRecords: number;
            timestampedCheckins: number;
            completedFormSubmissions: number;
            pendingGuardianConsents: number;
        } = regSummaryRes.rows[0] || {
            totalRecords: 0,
            pending: 0,
            registered: 0,
            attended: 0,
            waitlisted: 0,
            rejected: 0,
            cancelled: 0,
            blocked: 0,
            timestampedCheckins: 0,
            completedFormSubmissions: 0,
            pendingGuardianConsents: 0,
        };

        const activeRegistrations = computeActiveRegistrations(counts);
        const confirmedParticipants = computeConfirmedParticipants(counts);
        const occupiedSeats = computeCapacityOccupiedSeats(counts);
        const effectiveCapacity = resolveEffectiveCapacity(event.capacity, event.formSettings);
        const capacityUtilizationPct = computeCapacityUtilization(occupiedSeats, effectiveCapacity);
        const attendance = splitAttendanceOutcome(counts, event.status, event.startsAt, event.endsAt);

        const activeDraftsCount = draftsRes.rows[0]?.activeDraftsCount || 0;
        const completedFormSubmissions = counts.completedFormSubmissions || 0;
        const formCompletionRate = event.formId
            ? computeFormCompletionRate(completedFormSubmissions, activeDraftsCount)
            : null;

        const teamRow = teamStatsRes.rows[0] || {};
        const stageRow = stageStatsRes.rows[0] || {};

        return {
            success: true,
            event: {
                id: event.id,
                clubId: event.clubId,
                title: event.title,
                slug: event.slug,
                summary: event.summary,
                status: event.status,
                scope: event.scope || "CAMPUS",
                startsAt: event.startsAt,
                endsAt: event.endsAt,
                timezone: tz,
                locationType: event.locationType,
                venueOrLocation: event.venueOrLocation,
                isTeamEvent: Boolean(event.isTeamEvent),
                minTeamSize: event.minTeamSize || 1,
                maxTeamSize: event.maxTeamSize || 4,
                capacity: effectiveCapacity,
                hasForm: Boolean(event.formId),
                formTitle: event.formTitle || null,
            },
            registrationAnalytics: {
                totalRecords: counts.totalRecords,
                totalRegistrations: activeRegistrations,
                confirmedParticipants,
                pendingCount: counts.pending,
                waitlistedCount: counts.waitlisted,
                cancelledCount: counts.cancelled,
                rejectedCount: counts.rejected + counts.blocked,
                cancellationRate:
                    counts.totalRecords > 0
                        ? round1((counts.cancelled / counts.totalRecords) * 100)
                        : null,
                capacity: effectiveCapacity,
                occupiedSeats,
                capacityUtilizationPct,
                statusDistribution: {
                    pending: counts.pending,
                    registered: counts.registered,
                    attended: counts.attended,
                    waitlisted: counts.waitlisted,
                    rejected: counts.rejected,
                    cancelled: counts.cancelled,
                    blocked: counts.blocked,
                },
                trend: regTrendRes.rows,
            },
            attendanceAnalytics: {
                checkedInCount: attendance.checkedIn,
                absentCount: attendance.absent,
                pendingCheckinCount: attendance.pendingCheckin,
                confirmedParticipants,
                attendanceRate: attendance.attendanceRate,
                isEventEnded: isEventEnded(event.status, event.startsAt, event.endsAt),
                timestampedCheckinsCount: counts.timestampedCheckins || 0,
                checkinTrend: checkinTrendRes.rows,
            },
            participantActivity: {
                isTeamEvent: Boolean(event.isTeamEvent),
                totalTeams: teamRow.totalTeams || 0,
                confirmedTeams: teamRow.confirmedTeams || 0,
                teamMembersCount: teamRow.teamMembersCount || 0,
                pendingTeamInvites: teamRow.pendingTeamInvites || 0,
                stagesCount: stageRow.stagesCount || 0,
                stageSubmissionsCount: stageRow.stageSubmissionsCount || 0,
                pendingGuardianConsents: counts.pendingGuardianConsents || 0,
                completedFormSubmissions,
                activeDraftsCount,
            },
            formAnalytics: {
                hasForm: Boolean(event.formId),
                formTitle: event.formTitle || null,
                completedSubmissions: completedFormSubmissions,
                activeDraftsCount,
                formCompletionRate,
                questionStats: formStatsResult?.questionStats || {},
                quizStats: formStatsResult?.quizStats || null,
                totalFilesCount: formStatsResult?.totalFilesCount || 0,
            },
            methodology: ANALYTICS_METHODOLOGY,
        };
    }

    /**
     * Paginated, filterable, sortable Registrant Details for an event (Phase 2C)
     * Enforces data minimization (only authorized event-relevant fields, no excessive PII).
     */
    static async getEventRegistrants(
        userId: string,
        eventId: string,
        options: {
            requestedClubId?: string | undefined;
            isAdminOverride?: boolean;
            page?: number | undefined;
            limit?: number | undefined;
            search?: string | undefined;
            status?: string | undefined;
            attendance?: "all" | "checked_in" | "not_checked_in" | string | undefined;
            sortBy?: string | undefined;
            sortOrder?: string | undefined;
        } = {}
    ) {
        const { event } = await this.assertAuthorizedEvent(
            userId,
            eventId,
            options.requestedClubId,
            options.isAdminOverride
        );

        const page = Math.max(1, Number(options.page || 1));
        const limit = Math.max(1, Math.min(100, Number(options.limit || 25)));
        const offset = (page - 1) * limit;

        const { whereSql, params } = this.buildRegistrantFilters(eventId, event.clubId, options);

        const countRes = await query(
            `SELECT COUNT(*)::int AS total
             FROM club_event_registrations r
             LEFT JOIN users u ON u.id = r.user_id
             LEFT JOIN club_event_teams t ON t.id = r.team_id
             WHERE ${whereSql};`,
            params
        );
        const total = countRes.rows[0]?.total || 0;

        let sortExpr = "r.registered_at";
        if (options.sortBy === "applicantName") {
            sortExpr = `COALESCE(NULLIF(TRIM(r.applicant_name), ''), u.username, '')`;
        } else if (options.sortBy === "status") {
            sortExpr = "r.status";
        } else if (options.sortBy === "checkedInAt") {
            sortExpr = "r.checked_in_at";
        } else if (options.sortBy === "teamName") {
            sortExpr = `COALESCE(t.name, '')`;
        }

        const sortDir = String(options.sortOrder || "DESC").toUpperCase() === "ASC" ? "ASC" : "DESC";
        const nullsOrder = sortExpr === "r.checked_in_at" ? " NULLS LAST" : "";

        params.push(limit, offset);
        const rowsRes = await query(
            `SELECT
                r.id,
                r.user_id AS "userId",
                COALESCE(NULLIF(TRIM(r.applicant_name), ''), NULLIF(TRIM(CONCAT(u.firstname, ' ', COALESCE(u.lastname, ''))), ''), u.username, 'Participant') AS "participantName",
                u.username AS "username",
                r.registered_at AS "registeredAt",
                r.status,
                r.checked_in_at AS "checkedInAt",
                r.ticket_code AS "ticketCode",
                (r.form_id IS NOT NULL OR (r.answers IS NOT NULL AND r.answers != '{}'::jsonb) OR (r.form_response IS NOT NULL AND r.form_response != '{}'::jsonb)) AS "formSubmitted",
                v.version_number AS "formVersionNumber",
                r.team_id AS "teamId",
                r.team_role AS "teamRole",
                t.name AS "teamName",
                COALESCE(r.department, '') AS "department",
                COALESCE(r.year_of_study, '') AS "yearOfStudy",
                COALESCE(r.institution_name, '') AS "institutionName"
             FROM club_event_registrations r
             LEFT JOIN users u ON u.id = r.user_id
             LEFT JOIN club_event_teams t ON t.id = r.team_id
             LEFT JOIN club_event_form_versions v ON v.id = r.form_version_id
             WHERE ${whereSql}
             ORDER BY ${sortExpr} ${sortDir}${nullsOrder}, r.id ASC
             LIMIT $${params.length - 1} OFFSET $${params.length};`,
            params
        );

        return {
            success: true,
            total,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(total / limit)),
            registrants: rowsRes.rows,
        };
    }

    /**
     * Authorized CSV export for Event Tracking Registrant Table (Phase 2C).
     * Respects filters, formula injection protection, and data minimization.
     */
    static async exportEventRegistrantsCsv(
        userId: string,
        eventId: string,
        options: {
            requestedClubId?: string | undefined;
            isAdminOverride?: boolean;
            search?: string | undefined;
            status?: string | undefined;
            attendance?: string | undefined;
        } = {}
    ): Promise<{ filename: string; csvContent: string }> {
        const { event } = await this.assertAuthorizedEvent(
            userId,
            eventId,
            options.requestedClubId,
            options.isAdminOverride
        );

        const { whereSql, params } = this.buildRegistrantFilters(eventId, event.clubId, options);

        const rowsRes = await query(
            `SELECT
                COALESCE(NULLIF(TRIM(r.applicant_name), ''), NULLIF(TRIM(CONCAT(u.firstname, ' ', COALESCE(u.lastname, ''))), ''), u.username, 'Participant') AS "participantName",
                u.username AS "username",
                r.ticket_code AS "ticketCode",
                r.status,
                r.registered_at AS "registeredAt",
                r.checked_in_at AS "checkedInAt",
                (r.form_id IS NOT NULL OR (r.answers IS NOT NULL AND r.answers != '{}'::jsonb) OR (r.form_response IS NOT NULL AND r.form_response != '{}'::jsonb)) AS "formSubmitted",
                t.name AS "teamName",
                r.team_role AS "teamRole",
                COALESCE(r.department, '') AS "department",
                COALESCE(r.year_of_study, '') AS "yearOfStudy",
                COALESCE(r.institution_name, '') AS "institutionName"
             FROM club_event_registrations r
             LEFT JOIN users u ON u.id = r.user_id
             LEFT JOIN club_event_teams t ON t.id = r.team_id
             WHERE ${whereSql}
             ORDER BY r.registered_at DESC;`,
            params
        );

        const headers = [
            "Participant Name",
            "Orbix Handle",
            "Pass Code",
            "Registration Status",
            "Attendance Status",
            "Checked-In At",
            "Form Submission",
            "Team",
            "Team Role",
            "Department",
            "Year of Study",
            "Institution",
            "Registered At",
        ];

        const csvRows = rowsRes.rows.map((r: any) => {
            const attendanceStatus =
                r.status === "attended"
                    ? "Checked-In"
                    : r.status === "cancelled"
                    ? "Withdrawn"
                    : r.status === "rejected" || r.status === "blocked"
                    ? "Not Eligible"
                    : "Not Checked-In";

            return [
                escapeCsvFormula(r.participantName),
                escapeCsvFormula(r.username ? `@${r.username}` : ""),
                escapeCsvFormula(r.ticketCode || ""),
                escapeCsvFormula(r.status),
                escapeCsvFormula(attendanceStatus),
                escapeCsvFormula(r.checkedInAt ? new Date(r.checkedInAt).toISOString() : ""),
                escapeCsvFormula(r.formSubmitted ? "Submitted" : "Not Submitted"),
                escapeCsvFormula(r.teamName || ""),
                escapeCsvFormula(r.teamRole || ""),
                escapeCsvFormula(r.department || ""),
                escapeCsvFormula(r.yearOfStudy || ""),
                escapeCsvFormula(r.institutionName || ""),
                escapeCsvFormula(r.registeredAt ? new Date(r.registeredAt).toISOString() : ""),
            ].join(",");
        });

        const csvContent = "\uFEFF" + [headers.map(escapeCsvFormula).join(","), ...csvRows].join("\r\n");
        const safeSlug = String(event.slug || event.title || "event")
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, "-")
            .replace(/(^-|-$)/g, "");
        const filename = `orbix-${safeSlug || "event"}-tracking-${new Date().toISOString().slice(0, 10)}.csv`;

        return { filename, csvContent };
    }

    private static buildRegistrantFilters(
        eventId: string,
        clubId: string,
        options: {
            search?: string | undefined;
            status?: string | undefined;
            attendance?: string | undefined;
        }
    ) {
        const whereClauses: string[] = ["r.event_id = $1", "r.club_id = $2"];
        const params: any[] = [eventId, clubId];

        if (options.status && options.status !== "all") {
            params.push(options.status);
            whereClauses.push(`r.status = $${params.length}`);
        }

        if (options.attendance === "checked_in") {
            whereClauses.push(`r.status = 'attended'`);
        } else if (options.attendance === "not_checked_in") {
            whereClauses.push(`r.status = 'registered'`);
        }

        if (options.search && options.search.trim()) {
            params.push(`%${options.search.trim()}%`);
            whereClauses.push(
                `(COALESCE(r.applicant_name, '') ILIKE $${params.length} OR COALESCE(u.username, '') ILIKE $${params.length} OR COALESCE(r.ticket_code, '') ILIKE $${params.length} OR COALESCE(t.name, '') ILIKE $${params.length} OR COALESCE(r.department, '') ILIKE $${params.length} OR COALESCE(r.institution_name, '') ILIKE $${params.length})`
            );
        }

        return {
            whereSql: whereClauses.join(" AND "),
            params,
        };
    }
}
