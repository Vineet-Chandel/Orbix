import "./config/loadEnv.js";
import { performance } from "node:perf_hooks";
import { createSeoWeb } from "./seo/web.js";
import { responsePrivacy, safeUnhandledError } from "./middlewares/responsePrivacy.middleware.js";
import { logServiceEvent, printStartupBanner } from "./utils/serviceLog.js";
import { startAnnouncementWorker, stopAnnouncementWorker } from './workers/announcementWorker.js';
import express, { type Express, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { educatorRouter } from './Routes/educators/educators.js';
import authRouter from './Routes/auth/auth.js';
import { oauthRouter } from './Routes/auth/oauthRoutes.js';
import portalsRouter from './Routes/portals/portals.js';
import profileRouter from './Routes/profile/profile.js';
import leaderboardRouter from './Routes/leaderboard/leaderboard.js';
import eventsRouter from './Routes/events/events.js';
import notificationsRouter from './Routes/notifications/notifications.js';
import institutionsRouter from './Routes/institutions/institutions.js';
import clubRouter from './Routes/club/club.js';
import publicCertificationRouter from './Routes/club/publicCertificationRoutes.js';
import {
    relationshipRouter,
    blockRouter,
    settingsRelationshipRouter,
} from './Routes/relationships/relationshipRoutes.js';
import { helpRouter } from './Routes/help/helpRoutes.js';
import verificationRouter from './Routes/verification/verificationRoutes.js';
import manageAccountsRouter from './Routes/account/manageAccountsRoutes.js';
import blogRouter from './Routes/blog/blogRoutes.js';
import { accountGovernanceRouter } from './Routes/account/accountGovernanceRoutes.js';
import { privacyRouter } from './Routes/account/privacyRoutes.js';
import { platformRouter } from './Routes/platform/platformRoutes.js';
import { sessionRouter } from './Routes/session/sessionRoutes.js';
import { eventFormRouter } from './Routes/events/eventFormRoutes.js';
import { eventTeamRouter } from './Routes/events/eventTeamRoutes.js';
import { eventLifecycleRouter } from './Routes/events/eventLifecycleRoutes.js';
import eventEngagementRouter from './Routes/events/eventEngagementRoutes.js';
import { clubCredibilityRouter } from './Routes/club/clubCredibilityRoutes.js';
import projectRouter from './Routes/projects/projectRoutes.js';
import { workspaceRouter } from './Routes/workspace/workspaceRoutes.js';
import { emailMonitoringRouter } from './Routes/admin/emailMonitoringRoutes.js';
import { adminManagementRouter } from './Routes/admin/adminManagementRoutes.js';
import { adminAuthRouter } from './Routes/admin/adminAuthRoutes.js';
import {
    adminAnalyticsRouter,
    adminDashboardRouter,
    adminLiveRouter,
} from './Routes/admin/adminPhase2Routes.js';
import {
    createAdminAnnouncementsRouter,
    createAdminFinanceRouter,
    createAdminReportsRouter,
    createAdminSupportRouter,
} from './Routes/admin/adminBusinessRoutes.js';
import { officialAnnouncementsRouter } from './Routes/announcements/officialAnnouncementsRoutes.js';
import { publicTelemetryRouter } from './Routes/telemetry/publicTelemetryRoutes.js';
import { apiTelemetryObserver } from './middlewares/apiTelemetryObserver.js';
import { requireAdminAuthentication } from './middlewares/adminAuth.middleware.js';
import { validateAdminProductionConfig } from './services/adminAuth/adminConfig.js';
import { startAdminSessionCleanupWorker, stopAdminSessionCleanupWorker } from './services/adminAuth/adminSessionCleanupWorker.js';
import { startAdminAnalyticsWorker, stopAdminAnalyticsWorker } from './services/adminAnalytics/rollupWorker.js';
import { startOfficialAnnouncementWorker, stopOfficialAnnouncementWorker } from './workers/officialAnnouncementWorker.js';
import { startReportGenerationWorker, stopReportGenerationWorker } from './workers/reportGenerationWorker.js';
import { activeDbConfig, testDatabaseConnection, pool } from './database/client.js';
import { runMigrations } from './database/run_migration.js';
import { sanitizeDatabaseError } from './database/config.js';
import { startAccountPurgeWorker, stopAccountPurgeWorker } from './services/account/accountPurgeService.js';
import { startEmailWorkers, stopEmailWorkers } from './workers/emailWorker.js';
import { startCampaignFanoutWorker, stopCampaignFanoutWorker } from './workers/emailCampaignFanoutWorker.js';
import { startEmailOutboxDispatcher, stopEmailOutboxDispatcher } from './workers/emailOutboxDispatcher.js';
import { EmailQueueService } from './services/email/emailQueueService.js';
import { CertificateQueueService } from './services/club/certificateQueueService.js';
import redis from './redis/client.js';
import { apiPerformance } from './middlewares/apiPerformance.middleware.js';
import { createCorsMiddleware } from './middlewares/cors.middleware.js';
import { renderPrometheusMetrics } from './services/observability/prometheusMetrics.js';

const app: Express = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(responsePrivacy);

app.use(createCorsMiddleware());

app.use(cookieParser());
app.post("/api/educators/marketplace/razorpay/webhook", express.raw({ type: "application/json", limit: "128kb", inflate: false }));
app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));
app.use((err: any, req: Request, res: Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
        res.status(400).json({ success: false, message: "We couldn’t read the information you sent. Check it and try again." });
        return;
    }
    next(err);
});

// ============================================================================
// CENTRALIZED API ROUTE ARCHITECTURE (EVERY BACKEND ENDPOINT PREFIXED WITH /api)
// ============================================================================
const apiRouter = express.Router();
apiRouter.use(apiPerformance);
apiRouter.use(apiTelemetryObserver);
apiRouter.use((_req, res, next) => { res.setHeader('X-Robots-Tag', 'noindex, nofollow'); next(); });

// System Health & Root Status Endpoints
apiRouter.get('/health', (req: Request, res: Response) => {
    res.status(200).json({
        success: true,
        service: "orbix-backend",
        status: "healthy",
        timestamp: new Date().toISOString()
    });
});

apiRouter.get('/', (req: Request, res: Response) => {
    res.status(200).json({
        success: true,
        service: "orbix-backend",
        message: "Orbix API v1 operational",
        timestamp: new Date().toISOString()
    });
});

// Authentication & OAuth
apiRouter.use('/auth', authRouter);
apiRouter.use('/auth', oauthRouter);
apiRouter.use('/educators', educatorRouter);

// Profile, Users & Portals
apiRouter.use('/profile', profileRouter);
apiRouter.use('/users', profileRouter);
apiRouter.use('/portals', portalsRouter);
apiRouter.use('/projects', projectRouter);

// Leaderboard & Competitions
apiRouter.use('/leaderboard', leaderboardRouter);

// Events, Dynamic Event Forms & Engagement
apiRouter.use('/events', eventsRouter);
apiRouter.use('/', eventFormRouter); // Handles /api/club/events/:id/form & /api/events/:id/form
apiRouter.use('/', eventTeamRouter); // Handles /api/events/:id/teams & /api/club/events/:id/teams
apiRouter.use('/', eventLifecycleRouter); // Handles /api/club/events/:id/stages, submissions, rubrics & judging
apiRouter.use('/', eventEngagementRouter); // Handles /api/events/:id/likes, /shares, /engagement & /api/club/events/...

// Notifications & Institutions
apiRouter.use('/notifications', notificationsRouter);
apiRouter.use('/institutions', institutionsRouter);

// Team Workspace
apiRouter.use('/club/workspace', workspaceRouter);
apiRouter.use('/workspace', workspaceRouter);
apiRouter.use('/team-workspaces', workspaceRouter);

// Clubs (both /api/club and /api/clubs)
apiRouter.use('/club', clubCredibilityRouter);
apiRouter.use('/clubs', clubCredibilityRouter);
apiRouter.use('/club', clubRouter);
apiRouter.use('/clubs', clubRouter);

// Social Relationships & Safety
apiRouter.use('/relationships', relationshipRouter);
apiRouter.use('/blocks', blockRouter);

// Settings, Governance & Account Management
apiRouter.use('/settings', settingsRelationshipRouter);
apiRouter.use('/settings/verification', verificationRouter);
apiRouter.use('/verification', verificationRouter);
apiRouter.use('/settings/manage-account', manageAccountsRouter);
apiRouter.use('/manage-account', manageAccountsRouter);
apiRouter.use('/account/governance', accountGovernanceRouter);
apiRouter.use('/account/privacy', privacyRouter);
apiRouter.use('/privacy', privacyRouter);
apiRouter.use('/account/sessions', sessionRouter);
apiRouter.use('/account', sessionRouter);
apiRouter.use('/account', manageAccountsRouter);

// Support, Public Official Announcements, Public Telemetry & Help Desk
apiRouter.use('/help', helpRouter);
apiRouter.use('/announcements/official', officialAnnouncementsRouter);
apiRouter.use('/telemetry', publicTelemetryRouter);
apiRouter.use('/public/certifications', publicCertificationRouter);

// Isolated Phase 1 Administrator Authentication & Session Console
apiRouter.use('/admin/auth', adminAuthRouter);

// Isolated Phase 2 Executive Dashboard, Live Activity & Analytics Console
apiRouter.use('/admin/dashboard', adminDashboardRouter);
apiRouter.use('/admin/live', adminLiveRouter);
apiRouter.use('/admin/analytics', adminAnalyticsRouter);
apiRouter.use('/admin/management', adminManagementRouter);

// Isolated Phase 4 Business Management & Operational Intelligence
apiRouter.use('/admin/finance', createAdminFinanceRouter());
apiRouter.use('/admin/support', createAdminSupportRouter());
apiRouter.use('/admin/announcements', createAdminAnnouncementsRouter());
apiRouter.use('/admin/reports', createAdminReportsRouter());

// Fault-Tolerant Email Subsystem Admin & DLQ Monitoring
apiRouter.use('/admin/email', emailMonitoringRouter);

// Deny-by-default boundary for any undeclared /api/admin/* endpoints
apiRouter.use('/admin', requireAdminAuthentication(), (_req: Request, res: Response) => {
    res.status(404).json({ success: false, message: "Administrative endpoint not found." });
});

// Platform, About & Editorial Blogs
apiRouter.use('/platform', platformRouter);
apiRouter.use('/about', platformRouter);
apiRouter.use('/blogs', blogRouter);
apiRouter.use('/blog', blogRouter);

// Legacy fallback alias for un-nested auth endpoints under /api (e.g. /api/signin)
apiRouter.use('/', authRouter);

// Mount centralized apiRouter exclusively under /api
app.use('/api', apiRouter);

// Fallback alias for OAuth callbacks in case external providers or proxies omit /api prefix
app.use('/auth', oauthRouter);

// Route public HTML through the same origin as the API only when explicitly configured.
if (process.env.SERVE_FRONTEND === 'true') app.use(createSeoWeb());

// Root health and service check (for ELB, reverse proxies & process managers)
app.get('/health', (req: Request, res: Response) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.status(200).json({
        success: true,
        service: "orbix-backend",
        status: "healthy",
        timestamp: new Date().toISOString()
    });
});

// Internal Prometheus/OpenTelemetry scrape endpoint (must NOT be exposed by Nginx)
app.get('/internal/metrics', async (req: Request, res: Response) => {
    const token = process.env.METRICS_BEARER_TOKEN?.trim();
    if (token && req.get('authorization') !== `Bearer ${token}`) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
    }
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
    res.type('text/plain; version=0.0.4; charset=utf-8');
    res.send(await renderPrometheusMetrics({ service: 'orbix-backend', includeDbProbes: true }));
});

// Legacy root fallback aliases for backwards compatibility
app.use('/profile', profileRouter);
app.use('/relationships', relationshipRouter);
app.use('/blocks', blockRouter);
app.use('/help', helpRouter);
app.use('/clubs', clubRouter);

app.get('/', (req: Request, res: Response) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.status(200).json({
        success: true,
        service: "orbix-backend",
        message: "Orbix Backend Service Operational",
        api: "/api"
    });
});



app.use('/api', (_req, res) => {
    res.status(404).json({ success: false, message: "We couldn’t find what you requested." });
});
app.use(safeUnhandledError);

const PORT = process.env.PORT || 3000;

const startServer = async () => {
    const started = performance.now();
    printStartupBanner();
    logServiceEvent("server.starting", { environment: activeDbConfig.environment, pid: process.pid });
    try {
        if (process.env.NODE_ENV === "production") {
            validateAdminProductionConfig();
        }
        await testDatabaseConnection({ connectionOnly: true });
        if (process.env.DB_MIGRATE_ON_STARTUP !== "false") {
            const result = await runMigrations({ startup: true, target: activeDbConfig.environment, poolOverride: pool });
            logServiceEvent("migrations.checked", {
                ...result.startupInventory,
                applied: result.applied.length,
                alreadyRecorded: result.skipped.length,
                pending: result.pending.length,
            });
        } else {
            logServiceEvent("migrations.skipped", { reason: "managed_by_release" });
        }

        const server = app.listen(Number(PORT), '0.0.0.0', () => {
            const address = server.address();
            logServiceEvent("server.listening", {
                port: address && typeof address === "object" ? address.port : Number(PORT),
                startupMs: Math.round(performance.now() - started),
            });
        });
        server.once('error', (error) => {
            logServiceEvent("server.listen_failed", { error: error.message }, "error");
            process.exit(1);
        });

        // Start background workers after database is responsive
        startAdminSessionCleanupWorker();
        startAdminAnalyticsWorker();
        try {
            startAccountPurgeWorker();
        } catch (workerErr) {
            logServiceEvent("worker.start_failed", { worker: "account_purge", error: String(workerErr) }, "error");
        }

        startAnnouncementWorker();
        startOfficialAnnouncementWorker();
        startReportGenerationWorker();

        // Initialize production fault-tolerant email infrastructure & workers
        try {
            startEmailWorkers();
            startCampaignFanoutWorker();
            startEmailOutboxDispatcher();

        } catch (emailWorkerErr: any) {
            logServiceEvent("worker.start_failed", { worker: "email_delivery", error: emailWorkerErr.message }, "warn");
        }

        // Recover any certificate batches interrupted by an earlier server restart
        CertificateQueueService.resumeWorkerProcessing().catch((certErr: any) => {
            logServiceEvent("worker.start_failed", { worker: "certificate_batch_recovery", error: String(certErr?.message || certErr) }, "warn");
        });
    } catch (error) {
        logServiceEvent("server.start_failed", { error: sanitizeDatabaseError(String(error)) }, "error");
        process.exit(1);
    }
};

const gracefulShutdown = async (signal: string) => {
    logServiceEvent("server.stopping", { signal });
    try {
        await stopAdminSessionCleanupWorker();
        await stopAdminAnalyticsWorker();
        stopEmailOutboxDispatcher();
        stopAnnouncementWorker();
        stopOfficialAnnouncementWorker();
        stopReportGenerationWorker();
        stopAccountPurgeWorker();
        await CertificateQueueService.handleGracefulShutdown().catch(() => {});
        await Promise.allSettled([
            stopEmailWorkers(),
            stopCampaignFanoutWorker(),
            EmailQueueService.closeAll(),
            pool.end().catch(() => {}),
        ]);
    } catch (shutdownErr: any) {
        logServiceEvent("server.shutdown_failed", { error: shutdownErr.message }, "error");
    }
    process.exit(0);
};

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

startServer();
