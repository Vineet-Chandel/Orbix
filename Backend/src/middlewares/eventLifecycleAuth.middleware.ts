import type { Request, Response, NextFunction } from "express";
import { query } from "../database/client.js";
import { ClubTeamService } from "../services/club/clubTeamService.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface EventOrganizerCapability {
    role: "owner" | "admin" | "team_lead" | "member" | "advisor";
    canManage: boolean;
    canViewSensitive: boolean;
    clubId: string;
}

type EventContextOutcome =
    | { ok: true; eventRow: any; stageRow: any | null }
    | { ok: false; status: number; message: string };

async function resolveEventAndStageContext(req: Request): Promise<EventContextOutcome> {
    const eventId = String(req.params.eventId || "").trim();
    if (!UUID_REGEX.test(eventId)) {
        return { ok: false, status: 400, message: "Invalid event ID." };
    }

    const rawStageId = req.params.stageId;
    const stageId = rawStageId !== undefined ? String(rawStageId).trim() : null;
    if (stageId !== null && !UUID_REGEX.test(stageId)) {
        return { ok: false, status: 400, message: "Invalid stage ID." };
    }

    const eventRes = await query(
        `SELECT e.id AS "eventId",
                e.club_id AS "clubId",
                e.title AS "eventTitle",
                vc.auth_user_id AS "clubOwnerId",
                vc.name AS "clubName"
         FROM club_events e
         JOIN verified_clubs vc ON vc.id = e.club_id
         WHERE e.id = $1::uuid
         LIMIT 1;`,
        [eventId]
    );
    const eventRow = eventRes.rows[0];
    if (!eventRow) {
        return { ok: false, status: 404, message: "Event not found." };
    }

    let stageRow: any | null = null;
    if (stageId !== null) {
        const stageRes = await query(
            `SELECT id, event_id AS "eventId", club_id AS "clubId", status
             FROM club_event_stages
             WHERE id = $1::uuid AND event_id = $2::uuid
             LIMIT 1;`,
            [stageId, eventId]
        );
        stageRow = stageRes.rows[0] || null;
        if (!stageRow) {
            return { ok: false, status: 404, message: "Stage not found for this event." };
        }
    }

    return { ok: true, eventRow, stageRow };
}

async function resolveOrganizerCapabilityForClub(
    userId: string,
    accountType: string,
    eventRow: any
): Promise<EventOrganizerCapability | null> {
    if (accountType === "admin") {
        return {
            role: "admin",
            canManage: true,
            canViewSensitive: true,
            clubId: eventRow.clubId,
        };
    }

    if (eventRow.clubOwnerId === userId) {
        return {
            role: "owner",
            canManage: true,
            canViewSensitive: true,
            clubId: eventRow.clubId,
        };
    }

    const perms = await ClubTeamService.resolveUserClubPermissions(userId, eventRow.clubId);
    if (!perms || perms.userRole === "none") {
        return null;
    }

    const isLeadership = perms.isOwner || perms.isAdmin || perms.isTeamLead;
    const role: EventOrganizerCapability["role"] = perms.isOwner
        ? "owner"
        : perms.isAdmin
        ? "admin"
        : perms.isTeamLead
        ? "team_lead"
        : perms.userRole === "advisor"
        ? "advisor"
        : "member";

    return {
        role,
        canManage: isLeadership,
        canViewSensitive: isLeadership,
        clubId: eventRow.clubId,
    };
}

/**
 * Enforces tenant ownership and organizer role capability on `/club/events/:eventId/...` routes.
 */
export function requireEventOrganizerPermission(capability: "read" | "manage" = "read") {
    return async (req: Request, res: Response, next: NextFunction) => {
        try {
            const userId = req.user?.id;
            if (!userId) {
                return res.status(401).json({
                    success: false,
                    message: "Authentication required.",
                });
            }

            const accountType = (req.user as any)?.accountType || (req.user as any)?.account_type || "personal";
            if (accountType !== "club" && accountType !== "admin") {
                return res.status(403).json({
                    success: false,
                    code: "CLUB_PORTAL_AUTH_REQUIRED",
                    message: "Club Portal login required to access event management endpoints.",
                });
            }

            const context = await resolveEventAndStageContext(req);
            if (!context.ok) {
                return res.status(context.status).json({
                    success: false,
                    message: context.message,
                });
            }

            const orgCapability = await resolveOrganizerCapabilityForClub(userId, accountType, context.eventRow);
            if (!orgCapability) {
                return res.status(403).json({
                    success: false,
                    message: "Access forbidden: You are not an authorized organizer for this event.",
                });
            }

            if (capability === "manage" && !orgCapability.canManage) {
                return res.status(403).json({
                    success: false,
                    message: "Access forbidden: Organizer leadership permissions required for this operation.",
                });
            }

            (req as any).clubEvent = context.eventRow;
            (req as any).clubStage = context.stageRow;
            (req as any).organizerCapability = orgCapability;
            return next();
        } catch (err: any) {
            console.error("requireEventOrganizerPermission error:", err);
            return res.status(500).json({
                success: false,
                message: "Internal server error verifying event organizer permissions.",
            });
        }
    };
}

/**
 * Allows reading stage rubric criteria only for the owning event's organizers
 * OR an authenticated judge explicitly assigned to that stage/event.
 */
export async function requireEventOrganizerOrAssignedJudge(req: Request, res: Response, next: NextFunction) {
    try {
        const userId = req.user?.id;
        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Authentication required.",
            });
        }

        const context = await resolveEventAndStageContext(req);
        if (!context.ok) {
            return res.status(context.status).json({
                success: false,
                message: context.message,
            });
        }

        const accountType = (req.user as any)?.accountType || (req.user as any)?.account_type || "personal";
        if (accountType === "club" || accountType === "admin") {
            const orgCapability = await resolveOrganizerCapabilityForClub(userId, accountType, context.eventRow);
            if (!orgCapability) {
                return res.status(403).json({
                    success: false,
                    message: "Access forbidden: You are not an authorized organizer for this event.",
                });
            }
            (req as any).clubEvent = context.eventRow;
            (req as any).clubStage = context.stageRow;
            (req as any).organizerCapability = orgCapability;
            return next();
        }

        const stageId = String(req.params.stageId || "").trim();
        const judgeRes = await query(
            `SELECT id
             FROM club_event_judges
             WHERE event_id = $1::uuid
               AND user_id = $2::uuid
               AND (stage_id = $3::uuid OR stage_id IS NULL)
             LIMIT 1;`,
            [context.eventRow.eventId, userId, stageId]
        );

        if (!judgeRes.rows[0]) {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: Only event organizers or assigned stage judges can access judging criteria.",
            });
        }

        (req as any).clubEvent = context.eventRow;
        (req as any).clubStage = context.stageRow;
        return next();
    } catch (err: any) {
        console.error("requireEventOrganizerOrAssignedJudge error:", err);
        return res.status(500).json({
            success: false,
            message: "Internal server error verifying rubric access permissions.",
        });
    }
}
