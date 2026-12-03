import { Router, type Request, type Response } from "express";
import { authenticate, requireClubAccount } from "../../middlewares/auth.middleware.js";
import { ClubAnalyticsService } from "../../services/club/clubAnalyticsService.js";

const clubAnalyticsRouter = Router();

// All club analytics endpoints strictly require an authenticated Club Portal session
clubAnalyticsRouter.use(authenticate, requireClubAccount);

function getQueryString(val: unknown): string | undefined {
    return typeof val === "string" && val.trim() ? val.trim() : undefined;
}

/**
 * GET /api/club/analytics/dashboard
 * Club-wide dashboard intelligence: KPIs with 30d comparisons, monthly trends,
 * event performance summary, actionable attention items, and real activity feed.
 */
clubAnalyticsRouter.get("/dashboard", async (req: Request, res: Response) => {
    try {
        const userId = req.user!.id;
        const requestedClubId = getQueryString(req.query.clubId);

        const data = await ClubAnalyticsService.getClubDashboardIntelligence(userId, {
            requestedClubId,
        });

        return res.status(200).json(data);
    } catch (err: any) {
        console.error("GET /api/club/analytics/dashboard error:", err);
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to load club dashboard analytics.",
        });
    }
});

/**
 * GET /api/club/analytics/events
 * Club-wide Event Tracking overview with status, date range, and search filters.
 */
clubAnalyticsRouter.get("/events", async (req: Request, res: Response) => {
    try {
        const userId = req.user!.id;
        const requestedClubId = getQueryString(req.query.clubId);
        const status = getQueryString(req.query.status);
        const startDate = getQueryString(req.query.startDate);
        const endDate = getQueryString(req.query.endDate);
        const search = getQueryString(req.query.search);

        const data = await ClubAnalyticsService.getEventTrackingOverview(userId, {
            requestedClubId,
            status,
            startDate,
            endDate,
            search,
        });

        return res.status(200).json(data);
    } catch (err: any) {
        console.error("GET /api/club/analytics/events error:", err);
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to load event tracking overview.",
        });
    }
});

/**
 * GET /api/club/analytics/events/:eventId
 * Comprehensive individual event analytics: registrations, attendance, capacity,
 * participant/team activity, and form completion/question-level analytics.
 */
clubAnalyticsRouter.get("/events/:eventId", async (req: Request, res: Response) => {
    try {
        const userId = req.user!.id;
        const eventId = String(req.params.eventId || "");
        const requestedClubId = getQueryString(req.query.clubId);

        const data = await ClubAnalyticsService.getIndividualEventAnalytics(userId, eventId, {
            requestedClubId,
        });

        return res.status(200).json(data);
    } catch (err: any) {
        console.error("GET /api/club/analytics/events/:eventId error:", err);
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to load event analytics.",
        });
    }
});

/**
 * GET /api/club/analytics/events/:eventId/registrants
 * Paginated, searchable, filterable, sortable registrant details table.
 */
clubAnalyticsRouter.get("/events/:eventId/registrants", async (req: Request, res: Response) => {
    try {
        const userId = req.user!.id;
        const eventId = String(req.params.eventId || "");
        const requestedClubId = getQueryString(req.query.clubId);
        const page = req.query.page ? Number(req.query.page) : 1;
        const limit = req.query.limit ? Number(req.query.limit) : 25;
        const search = getQueryString(req.query.search);
        const status = getQueryString(req.query.status);
        const attendance = getQueryString(req.query.attendance);
        const sortBy = getQueryString(req.query.sortBy);
        const sortOrder = getQueryString(req.query.sortOrder);

        const data = await ClubAnalyticsService.getEventRegistrants(userId, eventId, {
            requestedClubId,
            page,
            limit,
            search,
            status,
            attendance,
            sortBy,
            sortOrder,
        });

        return res.status(200).json(data);
    } catch (err: any) {
        console.error("GET /api/club/analytics/events/:eventId/registrants error:", err);
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to load event registrants.",
        });
    }
});

/**
 * GET /api/club/analytics/events/:eventId/registrants/export
 * Authorized RFC-4180 CSV export respecting active filters and data minimization.
 */
clubAnalyticsRouter.get("/events/:eventId/registrants/export", async (req: Request, res: Response) => {
    try {
        const userId = req.user!.id;
        const eventId = String(req.params.eventId || "");
        const requestedClubId = getQueryString(req.query.clubId);
        const search = getQueryString(req.query.search);
        const status = getQueryString(req.query.status);
        const attendance = getQueryString(req.query.attendance);

        const { filename, csvContent } = await ClubAnalyticsService.exportEventRegistrantsCsv(
            userId,
            eventId,
            {
                requestedClubId,
                search,
                status,
                attendance,
            }
        );

        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        return res.status(200).send(csvContent);
    } catch (err: any) {
        console.error("GET /api/club/analytics/events/:eventId/registrants/export error:", err);
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to export registrants.",
        });
    }
});

export default clubAnalyticsRouter;
