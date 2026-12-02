import type { Request, Response } from "express";
import type { LiveActivityEventDTO, LiveSummaryDTO } from "../../../../shared/adminAnalytics/contracts.js";
import { query } from "../../database/client.js";
import { validateAdminSessionToken } from "../adminAuth/adminSessionService.js";
import { fetchRecentLiveEvents, liveEventBus } from "./analyticsEventService.js";
import { getLiveTrafficSummary } from "./telemetryCollector.js";
import { Queue } from "bullmq";
import { getBullMQConnectionOptions } from "../../queues/workspaceQueues.js";
import redis from "../../redis/client.js";

const MAX_SSE_CONNECTIONS_GLOBAL = 50;
const MAX_SSE_CONNECTIONS_PER_SESSION = 4;
const HEARTBEAT_INTERVAL_MS = 15_000;

interface ActiveSseConnection {
    id: string;
    sessionToken: string;
    sessionId: string;
    res: Response;
}

const activeConnections = new Map<string, ActiveSseConnection>();

async function probeBullMqRunningJobs(): Promise<number> {
    if (!redis || redis.status !== "ready") return 0;
    const queueNames = [
        "workspace-notifications",
        "workspace-emails",
        "workspace-reminders",
        "workspace-maintenance",
        "workspace-recognition",
    ];
    let total = 0;
    const connection = getBullMQConnectionOptions();
    for (const qName of queueNames) {
        let q: Queue | null = null;
        try {
            q = new Queue(qName, { connection });
            const counts = await Promise.race([
                q.getJobCounts("active", "waiting", "delayed"),
                new Promise<Record<string, number>>((_, reject) => setTimeout(() => reject(new Error("timeout")), 450)),
            ]);
            total += (counts.active ?? 0) + (counts.waiting ?? 0);
        } catch {
            // Non-blocking queue probe
        } finally {
            if (q) {
                void q.close().catch(() => {});
            }
        }
    }
    return total;
}

export async function getLiveSummary(): Promise<LiveSummaryDTO> {
    const traffic = getLiveTrafficSummary();

    let activeUserSessions = 0;
    let activeEducatorSessions = 0;
    let activeAdminSessions = 0;
    let onlineUsers = 0;
    let eventsPerMin = 0;
    let dlqOpenCount = 0;
    let runningJobsFromDb = 0;

    try {
        const [sessionRes, eventsRes, dlqRes, jobsRes] = await Promise.all([
            query(`
                SELECT
                    (SELECT COUNT(*) FROM public.user_sessions WHERE status = 'active' AND revoked_at IS NULL AND expires_at > NOW()) AS active_user_sessions,
                    (SELECT COUNT(DISTINCT user_id) FROM public.user_sessions WHERE status = 'active' AND revoked_at IS NULL AND expires_at > NOW() AND last_active_at >= NOW() - INTERVAL '5 minutes') AS online_personal_club,
                    (SELECT COUNT(*) FROM public.educator_sessions WHERE expires_at > NOW()) AS active_educator_sessions,
                    (SELECT COUNT(DISTINCT actor_ref) FROM orbix_analytics.analytics_events WHERE source = 'client_rum' AND occurred_at >= NOW() - INTERVAL '2 minutes' AND actor_ref IS NOT NULL) AS online_rum_visitors,
                    (SELECT COUNT(*) FROM orbix_admin.admin_sessions WHERE revoked_at IS NULL AND expires_at > NOW()) AS active_admin_sessions
            `),
            query(`
                SELECT COUNT(*) AS cnt FROM orbix_analytics.analytics_events WHERE occurred_at >= NOW() - INTERVAL '1 minute'
            `),
            query(`
                SELECT COUNT(*) AS cnt FROM public.email_dead_letters WHERE discarded = false AND recovered_at IS NULL
            `),
            query(`
                SELECT COUNT(*) AS cnt FROM public.email_delivery_jobs WHERE status IN ('QUEUED', 'PROCESSING')
            `),
        ]);

        const sRow = sessionRes.rows[0] || {};
        activeUserSessions = Number(sRow.active_user_sessions ?? 0);
        activeEducatorSessions = Number(sRow.active_educator_sessions ?? 0);
        activeAdminSessions = Number(sRow.active_admin_sessions ?? 0);
        const onlinePersonalClub = Number(sRow.online_personal_club ?? 0);
        const onlineRumVisitors = Number(sRow.online_rum_visitors ?? 0);
        onlineUsers = Math.max(onlinePersonalClub, onlineRumVisitors);
        eventsPerMin = Number(eventsRes.rows[0]?.cnt ?? 0);
        dlqOpenCount = Number(dlqRes.rows[0]?.cnt ?? 0);
        runningJobsFromDb = Number(jobsRes.rows[0]?.cnt ?? 0);
    } catch {
        // Fallback gracefully if optional tables absent in lightweight unit environments
    }

    const bullMqRunning = await probeBullMqRunningJobs();

    return {
        onlineUsers,
        onlineUsersDefinition:
            "Distinct active non-revoked user_sessions updated in the trailing 5 minutes (or active anonymized RUM foreground sessions in the trailing 2 minutes); excludes admin and /health traffic.",
        activeUserSessions,
        activeEducatorSessions,
        activeAdminSessions,
        requestsPerMin: traffic.requestsPerMin,
        eventsPerMin,
        errorsPerMin: traffic.errorsPerMin,
        jobsRunning: runningJobsFromDb + bullMqRunning,
        dlqOpenCount,
        sampledAt: new Date().toISOString(),
    };
}

export async function handleLiveActivitySseStream(req: Request, res: Response): Promise<void> {
    if (!req.admin || !req.adminSessionToken) {
        res.status(401).json({ success: false, message: "Administrator authentication required." });
        return;
    }

    const sessionId = req.admin.sessionId;
    const sessionToken = req.adminSessionToken;

    if (activeConnections.size >= MAX_SSE_CONNECTIONS_GLOBAL) {
        res.status(503).json({ success: false, message: "Too many active administrative telemetry streams." });
        return;
    }

    const sessionCount = [...activeConnections.values()].filter((c) => c.sessionId === sessionId).length;
    if (sessionCount >= MAX_SSE_CONNECTIONS_PER_SESSION) {
        res.status(429).json({ success: false, message: "Maximum concurrent streams per admin session reached." });
        return;
    }

    const categoryFilter = typeof req.query.category === "string" ? req.query.category.trim() : "all";
    const severityFilter = typeof req.query.severity === "string" ? req.query.severity.trim() : "all";
    const lastEventHeader = req.get("last-event-id");
    const afterSeqParam = typeof req.query.afterSequenceId === "string" ? req.query.afterSequenceId : undefined;
    const rawLastId = Number(lastEventHeader || afterSeqParam || "0");
    let lastDeliveredSeq = Number.isFinite(rawLastId) && rawLastId > 0 ? Math.trunc(rawLastId) : 0;

    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const connId = `${sessionId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const conn: ActiveSseConnection = { id: connId, sessionToken, sessionId, res };
    activeConnections.set(connId, conn);

    let closed = false;
    const writeFrame = (chunk: string): void => {
        if (closed || res.writableEnded) return;
        try {
            res.write(chunk);
        } catch {
            cleanup();
        }
    };

    const matchesFilter = (ev: LiveActivityEventDTO): boolean => {
        if (categoryFilter && categoryFilter !== "all" && ev.category !== categoryFilter) return false;
        if (severityFilter && severityFilter !== "all" && ev.severity !== severityFilter) return false;
        return true;
    };

    const onLiveEvent = (ev: LiveActivityEventDTO) => {
        if (ev.sequenceId <= lastDeliveredSeq) return;
        if (!matchesFilter(ev)) return;
        lastDeliveredSeq = ev.sequenceId;
        writeFrame(`id: ${ev.sequenceId}\nevent: activity\ndata: ${JSON.stringify(ev)}\n\n`);
    };

    writeFrame(`retry: 4000\n\n`);

    // Replay missed events if cursor supplied, else send compact snapshot
    try {
        const backlog = await fetchRecentLiveEvents({
            afterSequenceId: lastDeliveredSeq > 0 ? lastDeliveredSeq : undefined,
            limit: lastDeliveredSeq > 0 ? 100 : 30,
            category: categoryFilter,
            severity: severityFilter,
        });
        for (const ev of backlog) {
            if (ev.sequenceId > lastDeliveredSeq) {
                lastDeliveredSeq = ev.sequenceId;
            }
            writeFrame(`id: ${ev.sequenceId}\nevent: activity\ndata: ${JSON.stringify(ev)}\n\n`);
        }
        const summary = await getLiveSummary();
        writeFrame(`event: summary\ndata: ${JSON.stringify(summary)}\n\n`);
    } catch {
        // Continue open stream even if initial backfill fails
    }

    liveEventBus.on("event", onLiveEvent);

    const heartbeatTimer = setInterval(() => {
        void (async () => {
            if (closed) return;
            // Revalidate admin session without extending idle timeout so expired/revoked sessions disconnect immediately
            const validated = await validateAdminSessionToken(sessionToken, { touchIdle: false }).catch(() => null);
            if (!validated) {
                writeFrame(`event: session_expired\ndata: ${JSON.stringify({ reason: "session_invalid_or_expired" })}\n\n`);
                cleanup();
                return;
            }
            writeFrame(`: heartbeat ${new Date().toISOString()}\n\n`);
            const summary = await getLiveSummary().catch(() => null);
            if (summary && !closed) {
                writeFrame(`event: summary\ndata: ${JSON.stringify(summary)}\n\n`);
            }
        })();
    }, HEARTBEAT_INTERVAL_MS);
    heartbeatTimer.unref();

    const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeatTimer);
        liveEventBus.off("event", onLiveEvent);
        activeConnections.delete(connId);
        if (!res.writableEnded) {
            res.end();
        }
    };

    req.once("close", cleanup);
    req.once("aborted", cleanup);
}

export function getActiveSseClientCount(): number {
    return activeConnections.size;
}
