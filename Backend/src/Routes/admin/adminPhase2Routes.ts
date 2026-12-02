import { Router, type Request, type Response } from "express";
import {
    ANALYTICS_SECTION_SLUGS,
    isValidAnalyticsSection,
    LIVE_ACTIVITY_CATEGORIES,
} from "../../../../shared/adminAnalytics/contracts.js";
import {
    applyAdminSecurityHeaders,
    createEnforceAdminHttpsMiddleware,
    createRequireAdminOriginAndCsrf,
    extractAdminRequestId,
    requireAdminAuthentication,
} from "../../middlewares/adminAuth.middleware.js";
import { ADMIN_AUDIT_EVENTS, recordAdminAuditEvent } from "../../services/adminAuth/adminAuditService.js";
import { getAdminAuthConfig } from "../../services/adminAuth/adminConfig.js";
import { resolveTrustedClientIp } from "../../services/adminAuth/adminRateLimitService.js";
import { fetchRecentLiveEvents } from "../../services/adminAnalytics/analyticsEventService.js";
import { parseAnalyticsQueryWindow } from "../../services/adminAnalytics/analyticsQueryUtils.js";
import {
    exportAnalyticsSection,
    getAnalyticsCatalog,
    getAnomaliesAnalysis,
    getDomainAnalyticsSection,
    getFunnelsAnalysis,
    getPathsAnalysis,
} from "../../services/adminAnalytics/analyticsAdvancedService.js";
import {
    getDashboardAttention,
    getDashboardHealth,
    getDashboardOverview,
} from "../../services/adminAnalytics/dashboardOverviewService.js";
import { getRetentionSection } from "../../services/adminAnalytics/growthAnalyticsService.js";
import {
    getLiveSummary,
    handleLiveActivitySseStream,
} from "../../services/adminAnalytics/liveStreamService.js";

const LIVE_CATEGORY_SET = new Set<string>(LIVE_ACTIVITY_CATEGORIES.map((c) => c.id));
const SEVERITY_SET = new Set<string>(["info", "warning", "error", "critical"]);

function applyBaseAdminGuards(router: Router, touchIdle: boolean): void {
    router.use(createEnforceAdminHttpsMiddleware());
    router.use(applyAdminSecurityHeaders);
    router.use(requireAdminAuthentication({ touchIdle }));
}

export function createAdminDashboardRouter(): Router {
    const router = Router();
    applyBaseAdminGuards(router, true);

    router.get("/overview", async (req: Request, res: Response) => {
        try {
            const window = parseAnalyticsQueryWindow(req);
            const data = await getDashboardOverview(window);
            res.status(200).json({ success: true, data });
        } catch (err) {
            res.status(500).json({
                success: false,
                message: err instanceof Error ? err.message : "Failed to compute dashboard overview.",
            });
        }
    });

    router.get("/health", async (_req: Request, res: Response) => {
        try {
            const data = await getDashboardHealth();
            res.status(200).json({ success: true, data });
        } catch {
            res.status(500).json({ success: false, message: "Failed to run dependency health checks." });
        }
    });

    router.get("/attention", async (_req: Request, res: Response) => {
        try {
            const data = await getDashboardAttention();
            res.status(200).json({ success: true, data });
        } catch {
            res.status(500).json({ success: false, message: "Failed to compute attention alerts." });
        }
    });

    return router;
}

export function createAdminLiveRouter(): Router {
    const router = Router();
    // Passive live telemetry must NEVER artificially extend admin idle timeout
    applyBaseAdminGuards(router, false);

    router.get("/summary", async (_req: Request, res: Response) => {
        try {
            const data = await getLiveSummary();
            res.status(200).json({ success: true, data });
        } catch {
            res.status(500).json({ success: false, message: "Failed to gather live activity summary." });
        }
    });

    router.get("/events", async (req: Request, res: Response) => {
        try {
            const rawCat = typeof req.query.category === "string" ? req.query.category.trim() : "all";
            const rawSev = typeof req.query.severity === "string" ? req.query.severity.trim() : "all";
            const category = rawCat === "all" || LIVE_CATEGORY_SET.has(rawCat) ? rawCat : "all";
            const severity = rawSev === "all" || SEVERITY_SET.has(rawSev) ? rawSev : "all";
            const search = typeof req.query.q === "string" ? req.query.q.slice(0, 80) : undefined;
            const limitRaw = Number(req.query.limit || 80);
            const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, Math.trunc(limitRaw))) : 80;
            const afterRaw = Number(req.query.afterSequenceId || 0);
            const afterSequenceId = Number.isFinite(afterRaw) && afterRaw > 0 ? Math.trunc(afterRaw) : undefined;

            const events = await fetchRecentLiveEvents({ limit, afterSequenceId, category, severity, search });
            res.status(200).json({ success: true, data: { events } });
        } catch {
            res.status(500).json({ success: false, message: "Failed to fetch recent activity events." });
        }
    });

    router.get("/stream", (req: Request, res: Response) => {
        void handleLiveActivitySseStream(req, res);
    });

    return router;
}

export function createAdminAnalyticsRouter(): Router {
    const router = Router();
    applyBaseAdminGuards(router, true);

    router.get("/catalog", (_req: Request, res: Response) => {
        res.status(200).json({ success: true, data: getAnalyticsCatalog() });
    });

    router.get("/metrics", (_req: Request, res: Response) => {
        const catalog = getAnalyticsCatalog();
        res.status(200).json({
            success: true,
            data: { version: catalog.dictionaryVersion, metrics: catalog.metrics },
        });
    });

    router.get("/funnels", async (req: Request, res: Response) => {
        try {
            const window = parseAnalyticsQueryWindow(req);
            const data = await getFunnelsAnalysis(window);
            res.status(200).json({ success: true, data });
        } catch {
            res.status(500).json({ success: false, message: "Failed to compute funnel conversions." });
        }
    });

    router.get("/cohorts", async (req: Request, res: Response) => {
        try {
            const window = parseAnalyticsQueryWindow(req);
            const data = await getRetentionSection(window);
            res.status(200).json({ success: true, data });
        } catch {
            res.status(500).json({ success: false, message: "Failed to compute retention cohorts." });
        }
    });

    router.get("/paths", async (req: Request, res: Response) => {
        try {
            const window = parseAnalyticsQueryWindow(req);
            const data = await getPathsAnalysis(window);
            res.status(200).json({ success: true, data });
        } catch {
            res.status(500).json({ success: false, message: "Failed to compute navigation flow paths." });
        }
    });

    router.get("/anomalies", async (req: Request, res: Response) => {
        try {
            const window = parseAnalyticsQueryWindow(req);
            const data = await getAnomaliesAnalysis(window);
            res.status(200).json({ success: true, data });
        } catch {
            res.status(500).json({ success: false, message: "Failed to analyze metric anomalies." });
        }
    });

    router.get("/data-quality", async (req: Request, res: Response) => {
        try {
            const window = parseAnalyticsQueryWindow(req);
            const data = await getDomainAnalyticsSection("data-quality", window);
            res.status(200).json({ success: true, data });
        } catch {
            res.status(500).json({ success: false, message: "Failed to load telemetry data quality metrics." });
        }
    });

    const handleExport = async (req: Request, res: Response) => {
        const rawSection = String(req.query.section || req.body?.section || "").trim().toLowerCase();
        const rawFormat = String(req.query.format || req.body?.format || "csv").trim().toLowerCase();
        if (!isValidAnalyticsSection(rawSection)) {
            res.status(400).json({
                success: false,
                message: `Invalid analytics section. Allowed: ${ANALYTICS_SECTION_SLUGS.join(", ")}`,
            });
            return;
        }
        const format = rawFormat === "json" ? "json" : "csv";
        const window = parseAnalyticsQueryWindow(req);

        try {
            const exported = await exportAnalyticsSection(rawSection, window, format);
            const config = getAdminAuthConfig();
            void recordAdminAuditEvent({
                adminId: req.admin?.adminId ?? null,
                eventType: ADMIN_AUDIT_EVENTS.SESSION_CREATED === "admin.session.created" ? "admin.analytics.exported" : "admin.analytics.exported",
                outcome: "success",
                requestId: extractAdminRequestId(req),
                clientIp: resolveTrustedClientIp(req, config),
                userAgent: req.get("user-agent") || null,
                metadata: { section: rawSection, format, preset: window.preset },
            });

            res.setHeader("Content-Type", exported.contentType);
            res.setHeader("Content-Disposition", `attachment; filename="${exported.filename}"`);
            res.status(200).send(exported.body);
        } catch {
            res.status(500).json({ success: false, message: "Failed to generate analytics export." });
        }
    };

    router.get("/export", handleExport);
    router.post("/export", createRequireAdminOriginAndCsrf(), handleExport);

    router.get("/:section/overview", async (req: Request, res: Response) => {
        const raw = typeof req.params.section === "string" ? req.params.section : undefined;
        if (!isValidAnalyticsSection(raw)) {
            res.status(404).json({ success: false, message: "Unknown analytics domain section." });
            return;
        }
        try {
            const window = parseAnalyticsQueryWindow(req);
            const data = await getDomainAnalyticsSection(raw, window);
            res.status(200).json({ success: true, data });
        } catch {
            res.status(500).json({ success: false, message: `Failed to compute analytics for section ${raw}.` });
        }
    });

    router.get("/:section/timeseries", async (req: Request, res: Response) => {
        const raw = typeof req.params.section === "string" ? req.params.section : undefined;
        if (!isValidAnalyticsSection(raw)) {
            res.status(404).json({ success: false, message: "Unknown analytics domain section." });
            return;
        }
        try {
            const window = parseAnalyticsQueryWindow(req);
            const data = await getDomainAnalyticsSection(raw, window);
            res.status(200).json({ success: true, data: { section: data.section, charts: data.charts } });
        } catch {
            res.status(500).json({ success: false, message: `Failed to compute timeseries for ${raw}.` });
        }
    });

    router.get("/:section/breakdown", async (req: Request, res: Response) => {
        const raw = typeof req.params.section === "string" ? req.params.section : undefined;
        if (!isValidAnalyticsSection(raw)) {
            res.status(404).json({ success: false, message: "Unknown analytics domain section." });
            return;
        }
        try {
            const window = parseAnalyticsQueryWindow(req);
            const data = await getDomainAnalyticsSection(raw, window);
            res.status(200).json({ success: true, data: { section: data.section, tables: data.tables } });
        } catch {
            res.status(500).json({ success: false, message: `Failed to compute breakdowns for ${raw}.` });
        }
    });

    return router;
}

export const adminDashboardRouter = createAdminDashboardRouter();
export const adminLiveRouter = createAdminLiveRouter();
export const adminAnalyticsRouter = createAdminAnalyticsRouter();
