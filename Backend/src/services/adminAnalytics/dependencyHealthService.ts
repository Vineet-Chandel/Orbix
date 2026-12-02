import fs from "node:fs/promises";
import net from "node:net";
import { Queue } from "bullmq";
import type { DependencyHealthDTO, HealthState } from "../../../../shared/adminAnalytics/contracts.js";
import { pool, query } from "../../database/client.js";
import { getBullMQConnectionOptions } from "../../queues/workspaceQueues.js";
import redis from "../../redis/client.js";

let cachedProbes: { expiresAt: number; items: DependencyHealthDTO[] } | null = null;
const PROBE_CACHE_TTL_MS = 20_000;
const previousStates = new Map<string, HealthState>();

function isConfiguredValue(raw: string | undefined, placeholders: string[] = []): boolean {
    const val = (raw || "").trim();
    if (!val) return false;
    const lower = val.toLowerCase();
    for (const p of placeholders) {
        if (lower.includes(p.toLowerCase())) return false;
    }
    return true;
}

function parseRedisInfoField(info: string, key: string): number {
    const match = new RegExp(`^${key}:(\\d+)`, "m").exec(info);
    return match ? Number(match[1]) : 0;
}

async function probePostgres(): Promise<DependencyHealthDTO> {
    const started = performance.now();
    try {
        await pool.query("SELECT 1");
        const latencyMs = Math.round(performance.now() - started);
        const total = pool.totalCount;
        const idle = pool.idleCount;
        const waiting = pool.waitingCount;
        const active = Math.max(0, total - idle);
        const maxPool = Math.max(1, Number(process.env.DB_POOL_MAX || 20));
        const utilization = Number(((active / maxPool) * 100).toFixed(1));
        const state: HealthState = waiting > 5 || latencyMs > 500 || utilization >= 90 ? "degraded" : "operational";
        return {
            id: "postgresql",
            name: "PostgreSQL Primary",
            category: "core",
            state,
            configured: true,
            latencyMs,
            checkedAt: new Date().toISOString(),
            summary: state === "operational"
                ? `Connected (${active}/${maxPool} active connections, ${latencyMs} ms)`
                : `Elevated pool pressure (${active}/${maxPool} active, ${waiting} waiting, ${latencyMs} ms)`,
            details: { activeConnections: active, idleConnections: idle, waitingClients: waiting, maxPool, utilizationPercent: utilization },
        };
    } catch {
        return {
            id: "postgresql",
            name: "PostgreSQL Primary",
            category: "core",
            state: "unavailable",
            configured: true,
            latencyMs: Math.round(performance.now() - started),
            checkedAt: new Date().toISOString(),
            summary: "PostgreSQL SELECT 1 probe failed.",
        };
    }
}

async function probeRedis(): Promise<DependencyHealthDTO> {
    const started = performance.now();
    try {
        if (!redis || redis.status === "end") {
            return {
                id: "redis",
                name: "Redis Cache & Streams",
                category: "queue",
                state: "unavailable",
                configured: true,
                latencyMs: null,
                checkedAt: new Date().toISOString(),
                summary: "Redis client is disconnected.",
            };
        }
        await redis.ping();
        const latencyMs = Math.round(performance.now() - started);
        const info = await redis.info("stats");
        const hits = parseRedisInfoField(info, "keyspace_hits");
        const misses = parseRedisInfoField(info, "keyspace_misses");
        const totalOps = hits + misses;
        const hitRatePercent = totalOps > 0 ? Number(((hits / totalOps) * 100).toFixed(2)) : null;

        const memInfo = await redis.info("memory");
        const usedMemoryBytes = parseRedisInfoField(memInfo, "used_memory");
        const state: HealthState = latencyMs > 250 ? "degraded" : "operational";

        return {
            id: "redis",
            name: "Redis Cache & Streams",
            category: "queue",
            state,
            configured: true,
            latencyMs,
            checkedAt: new Date().toISOString(),
            summary: hitRatePercent !== null
                ? `Connected (${latencyMs} ms, ${hitRatePercent}% cache hit rate)`
                : `Connected (${latencyMs} ms, awaiting cache reads)`,
            details: {
                keyspaceHits: hits,
                keyspaceMisses: misses,
                hitRatePercent,
                usedMemoryBytes,
            },
        };
    } catch {
        return {
            id: "redis",
            name: "Redis Cache & Streams",
            category: "queue",
            state: "unavailable",
            configured: Boolean(process.env.REDIS_HOST || process.env.REDIS_URL),
            latencyMs: Math.round(performance.now() - started),
            checkedAt: new Date().toISOString(),
            summary: "Redis PING probe failed or timed out.",
        };
    }
}

async function probeDisk(): Promise<DependencyHealthDTO> {
    const started = performance.now();
    try {
        if (typeof fs.statfs === "function") {
            const stats = await fs.statfs(process.cwd());
            const totalBytes = Number(stats.blocks) * Number(stats.bsize);
            const freeBytes = Number(stats.bavail) * Number(stats.bsize);
            const usedPercent = totalBytes > 0 ? Number((((totalBytes - freeBytes) / totalBytes) * 100).toFixed(1)) : 0;
            const state: HealthState = usedPercent >= 92 ? "degraded" : "operational";
            return {
                id: "filesystem",
                name: "Host Storage Volume",
                category: "core",
                state,
                configured: true,
                latencyMs: Math.round(performance.now() - started),
                checkedAt: new Date().toISOString(),
                summary: `${usedPercent}% disk used (${(freeBytes / (1024 * 1024 * 1024)).toFixed(1)} GB free)`,
                details: { usedPercent, freeBytes, totalBytes },
            };
        }
        return {
            id: "filesystem",
            name: "Host Storage Volume",
            category: "core",
            state: "unknown",
            configured: true,
            latencyMs: null,
            checkedAt: new Date().toISOString(),
            summary: "fs.statfs unavailable in current runtime.",
        };
    } catch {
        return {
            id: "filesystem",
            name: "Host Storage Volume",
            category: "core",
            state: "unknown",
            configured: true,
            latencyMs: null,
            checkedAt: new Date().toISOString(),
            summary: "Storage probe failed.",
        };
    }
}

async function probeEmailDelivery(): Promise<DependencyHealthDTO> {
    const resendOk = isConfiguredValue(process.env.RESEND_API_KEY, ["your_resend"]);
    const smtpOk = isConfiguredValue(process.env.SMTP_USER) && isConfiguredValue(process.env.SMTP_PASS);
    const configured = resendOk || smtpOk;
    if (!configured) {
        return {
            id: "email_delivery",
            name: "Email Delivery (Resend / SMTP)",
            category: "email",
            state: "not_configured",
            configured: false,
            latencyMs: null,
            checkedAt: new Date().toISOString(),
            summary: "Neither RESEND_API_KEY nor SMTP credentials configured.",
        };
    }

    try {
        const res = await query(
            `SELECT
                COUNT(*) FILTER (WHERE status IN ('PENDING','QUEUED','RETRY_WAIT')) AS backlog,
                COUNT(*) FILTER (WHERE status = 'DEAD_LETTER' AND updated_at >= NOW() - INTERVAL '24 hours') AS recent_dlq
             FROM public.email_delivery_jobs`,
        );
        const backlog = Number(res.rows[0]?.backlog ?? 0);
        const recentDlq = Number(res.rows[0]?.recent_dlq ?? 0);
        const state: HealthState = recentDlq > 10 || backlog > 500 ? "degraded" : "operational";
        return {
            id: "email_delivery",
            name: "Email Delivery (Resend / SMTP)",
            category: "email",
            state,
            configured: true,
            latencyMs: null,
            checkedAt: new Date().toISOString(),
            summary: state === "operational"
                ? `Configured (${resendOk ? "Resend" : "SMTP"}), queue backlog ${backlog}`
                : `Elevated email queue backlog (${backlog}) or recent DLQ (${recentDlq})`,
            details: { resendConfigured: resendOk, smtpConfigured: smtpOk, backlog, recentDlq },
        };
    } catch {
        return {
            id: "email_delivery",
            name: "Email Delivery (Resend / SMTP)",
            category: "email",
            state: "unknown",
            configured: true,
            latencyMs: null,
            checkedAt: new Date().toISOString(),
            summary: "Configured, but email_delivery_jobs table could not be inspected.",
        };
    }
}

async function probeClamAv(): Promise<DependencyHealthDTO> {
    const host = (process.env.NOTES_CLAMD_HOST || "").trim();
    const port = Number(process.env.NOTES_CLAMD_PORT || 3310);
    if (!host) {
        return {
            id: "clamav",
            name: "ClamAV Document Scanner",
            category: "security",
            state: "not_configured",
            configured: false,
            latencyMs: null,
            checkedAt: new Date().toISOString(),
            summary: "NOTES_CLAMD_HOST is not explicitly configured.",
        };
    }

    const started = performance.now();
    const ok = await new Promise<boolean>((resolve) => {
        const socket = new net.Socket();
        let settled = false;
        const finish = (res: boolean) => {
            if (settled) return;
            settled = true;
            socket.destroy();
            resolve(res);
        };
        socket.setTimeout(900);
        socket.once("connect", () => {
            socket.write("zPING\0");
        });
        socket.on("data", (chunk) => {
            if (chunk.toString("utf8").includes("PONG")) finish(true);
            else finish(false);
        });
        socket.once("timeout", () => finish(false));
        socket.once("error", () => finish(false));
        socket.connect(port, host);
    });

    const latencyMs = Math.round(performance.now() - started);
    return {
        id: "clamav",
        name: "ClamAV Document Scanner",
        category: "security",
        state: ok ? "operational" : "unavailable",
        configured: true,
        latencyMs,
        checkedAt: new Date().toISOString(),
        summary: ok ? `ClamAV daemon PONG (${latencyMs} ms)` : `ClamAV unreachable at ${host}:${port}`,
    };
}

function probeConfiguredIntegration(params: {
    id: string;
    name: string;
    category: DependencyHealthDTO["category"];
    configured: boolean;
    summaryConfigured: string;
    summaryUnconfigured: string;
}): DependencyHealthDTO {
    return {
        id: params.id,
        name: params.name,
        category: params.category,
        state: params.configured ? "unknown" : "not_configured",
        configured: params.configured,
        latencyMs: null,
        checkedAt: new Date().toISOString(),
        summary: params.configured
            ? `${params.summaryConfigured} (live outbound API ping not executed on health check)`
            : params.summaryUnconfigured,
    };
}

async function probeRollupPipelines(): Promise<DependencyHealthDTO> {
    const started = performance.now();
    try {
        const res = await query(
            `SELECT pipeline_name, status, lag_seconds, updated_at
             FROM orbix_analytics.analytics_watermarks`,
        );
        const rows = res.rows || [];
        const errors = rows.filter((r: any) => r.status === "error").length;
        const stale = rows.filter((r: any) => Number(r.lag_seconds ?? 0) > 300).length;
        const state: HealthState = errors > 0 || stale > 0 ? "degraded" : "operational";
        return {
            id: "analytics_rollups",
            name: "Analytics Rollups & Telemetry",
            category: "core",
            state,
            configured: true,
            latencyMs: Math.round(performance.now() - started),
            checkedAt: new Date().toISOString(),
            summary: state === "operational"
                ? `${rows.length} rollup watermarks healthy`
                : `${errors} erroring, ${stale} lagged rollup pipeline(s)`,
            details: { pipelines: rows.length, errors, stale },
        };
    } catch {
        return {
            id: "analytics_rollups",
            name: "Analytics Rollups & Telemetry",
            category: "core",
            state: "unknown",
            configured: true,
            latencyMs: null,
            checkedAt: new Date().toISOString(),
            summary: "orbix_analytics.analytics_watermarks table not yet queried or migrated.",
        };
    }
}

async function probeBullMqQueues(): Promise<DependencyHealthDTO> {
    if (!redis || redis.status !== "ready") {
        return {
            id: "bullmq_queues",
            name: "BullMQ Worker Queues",
            category: "queue",
            state: redis && (process.env.REDIS_HOST || process.env.REDIS_URL) ? "unavailable" : "not_configured",
            configured: Boolean(process.env.REDIS_HOST || process.env.REDIS_URL),
            latencyMs: null,
            checkedAt: new Date().toISOString(),
            summary: "Redis connection not ready to inspect BullMQ job queues.",
        };
    }

    const started = performance.now();
    const queueNames = [
        "workspace-notifications",
        "workspace-emails",
        "workspace-reminders",
        "workspace-maintenance",
        "workspace-recognition",
    ];
    let waiting = 0;
    let active = 0;
    let failed = 0;
    let delayed = 0;

    const connection = getBullMQConnectionOptions();
    try {
        for (const name of queueNames) {
            const q = new Queue(name, { connection });
            try {
                const counts = await Promise.race([
                    q.getJobCounts("waiting", "active", "failed", "delayed"),
                    new Promise<Record<string, number>>((_, reject) => setTimeout(() => reject(new Error("timeout")), 500)),
                ]);
                waiting += counts.waiting ?? 0;
                active += counts.active ?? 0;
                failed += counts.failed ?? 0;
                delayed += counts.delayed ?? 0;
            } finally {
                await q.close().catch(() => {});
            }
        }
        const latencyMs = Math.round(performance.now() - started);
        const state: HealthState = failed > 20 || waiting > 1000 ? "degraded" : "operational";
        return {
            id: "bullmq_queues",
            name: "BullMQ Worker Queues",
            category: "queue",
            state,
            configured: true,
            latencyMs,
            checkedAt: new Date().toISOString(),
            summary: `${active} active, ${waiting} waiting, ${failed} failed across 5 queues`,
            details: { active, waiting, failed, delayed, queuesChecked: queueNames.length },
        };
    } catch {
        return {
            id: "bullmq_queues",
            name: "BullMQ Worker Queues",
            category: "queue",
            state: "unknown",
            configured: true,
            latencyMs: Math.round(performance.now() - started),
            checkedAt: new Date().toISOString(),
            summary: "Unable to complete queue count probe within timeout.",
        };
    }
}

async function probeAnalyticsRollups(): Promise<DependencyHealthDTO> {
    const started = performance.now();
    try {
        const res = await query(
            `SELECT
                COUNT(*) FILTER (WHERE status = 'error') AS err_count,
                COUNT(*) FILTER (WHERE lag_seconds > 300) AS lagged_count,
                MAX(lag_seconds) AS max_lag
             FROM orbix_analytics.analytics_watermarks`,
        );
        const row = res.rows[0] || {};
        const errCount = Number(row.err_count ?? 0);
        const lagged = Number(row.lagged_count ?? 0);
        const maxLag = Number(row.max_lag ?? 0);
        const state: HealthState = errCount > 0 || lagged > 0 ? "degraded" : "operational";
        return {
            id: "analytics_rollups",
            name: "Analytics Rollup Pipelines",
            category: "core",
            state,
            configured: true,
            latencyMs: Math.round(performance.now() - started),
            checkedAt: new Date().toISOString(),
            summary: state === "operational"
                ? `All 5 pipeline watermarks current (max lag ${maxLag}s)`
                : `${errCount} errored, ${lagged} lagged watermark(s)`,
            details: { errCount, lagged, maxLag },
        };
    } catch {
        return {
            id: "analytics_rollups",
            name: "Analytics Rollup Pipelines",
            category: "core",
            state: "unknown",
            configured: true,
            latencyMs: null,
            checkedAt: new Date().toISOString(),
            summary: "orbix_analytics.analytics_watermarks not initialized yet.",
        };
    }
}

export async function runLiveDependencyProbes(forceRefresh = false): Promise<{
    overallState: HealthState;
    dependencies: DependencyHealthDTO[];
    checkedAt: string;
}> {
    if (!forceRefresh && cachedProbes && Date.now() < cachedProbes.expiresAt) {
        const hasUnavailableCore = cachedProbes.items.some((d) => d.category === "core" && d.state === "unavailable");
        const hasDegraded = cachedProbes.items.some((d) => d.state === "degraded" || (d.configured && d.state === "unavailable"));
        return {
            overallState: hasUnavailableCore ? "unavailable" : hasDegraded ? "degraded" : "operational",
            dependencies: cachedProbes.items,
            checkedAt: cachedProbes.items[0]?.checkedAt || new Date().toISOString(),
        };
    }

    const [pgRes, redisRes, diskRes, emailRes, clamRes, bullmqRes, rollupRes] = await Promise.all([
        probePostgres(),
        probeRedis(),
        probeDisk(),
        probeEmailDelivery(),
        probeClamAv(),
        probeBullMqQueues(),
        probeAnalyticsRollups(),
    ]);

    const items: DependencyHealthDTO[] = [
        pgRes,
        redisRes,
        diskRes,
        emailRes,
        clamRes,
        bullmqRes,
        rollupRes,
        probeConfiguredIntegration({
            id: "razorpay",
            name: "Razorpay Marketplace Payments",
            category: "payment",
            configured: isConfiguredValue(process.env.RAZORPAY_KEY_ID) && isConfiguredValue(process.env.RAZORPAY_KEY_SECRET),
            summaryConfigured: "Razorpay key pair configured",
            summaryUnconfigured: "RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET not configured.",
        }),
        probeConfiguredIntegration({
            id: "sheerid",
            name: "SheerID Student Verification",
            category: "verification",
            configured: isConfiguredValue(process.env.SHEERID_PROGRAM_ID) && isConfiguredValue(process.env.SHEERID_API_TOKEN),
            summaryConfigured: "SheerID program & API token configured",
            summaryUnconfigured: "SHEERID_PROGRAM_ID / SHEERID_API_TOKEN not configured.",
        }),
        probeConfiguredIntegration({
            id: "cloudinary",
            name: "Cloudinary Media & Docs",
            category: "storage",
            configured: isConfiguredValue(process.env.CLOUDINARY_CLOUD_NAME, ["your_cloudinary"]) && isConfiguredValue(process.env.CLOUDINARY_API_KEY, ["your_cloudinary"]),
            summaryConfigured: "Cloudinary credentials configured",
            summaryUnconfigured: "Cloudinary credentials not configured.",
        }),
        probeConfiguredIntegration({
            id: "github_oauth",
            name: "GitHub OAuth & App Linking",
            category: "developer",
            configured: isConfiguredValue(process.env.GITHUB_CLIENT_ID, ["your_github"]) && isConfiguredValue(process.env.GITHUB_CLIENT_SECRET, ["your_github"]),
            summaryConfigured: "GitHub OAuth client configured",
            summaryUnconfigured: "GitHub OAuth credentials not configured.",
        }),
        probeConfiguredIntegration({
            id: "google_oauth",
            name: "Google OAuth Sign-In",
            category: "developer",
            configured: isConfiguredValue(process.env.GOOGLE_CLIENT_ID, ["your_google"]) && isConfiguredValue(process.env.GOOGLE_CLIENT_SECRET, ["your_google"]),
            summaryConfigured: "Google OAuth client configured",
            summaryUnconfigured: "Google OAuth credentials not configured.",
        }),
        probeConfiguredIntegration({
            id: "twilio_sms",
            name: "Twilio SMS OTP",
            category: "verification",
            configured: isConfiguredValue(process.env.TWILIO_ACCOUNT_SID, ["your_twilio"]) && isConfiguredValue(process.env.TWILIO_AUTH_TOKEN, ["your_twilio"]),
            summaryConfigured: "Twilio SMS credentials configured",
            summaryUnconfigured: "Twilio SMS credentials not configured.",
        }),
        probeConfiguredIntegration({
            id: "gemini_resume",
            name: "Gemini Resume Intelligence",
            category: "verification",
            configured: isConfiguredValue(process.env.GEMINI_API_KEY),
            summaryConfigured: "Gemini AI key configured (deterministic fallback active)",
            summaryUnconfigured: "GEMINI_API_KEY not configured (deterministic scoring engine active).",
        }),
        await probeRollupPipelines(),
    ];

    cachedProbes = {
        expiresAt: Date.now() + PROBE_CACHE_TTL_MS,
        items,
    };

    const hasUnavailableCore = items.some((d) => d.category === "core" && d.state === "unavailable");
    const hasDegraded = items.some((d) => d.state === "degraded" || (d.configured && d.state === "unavailable"));
    return {
        overallState: hasUnavailableCore ? "unavailable" : hasDegraded ? "degraded" : "operational",
        dependencies: items,
        checkedAt: items[0]?.checkedAt || new Date().toISOString(),
    };
}

export async function recordDependencySnapshotCycle(): Promise<DependencyHealthDTO[]> {
    const { dependencies } = await runLiveDependencyProbes(true);
    try {
        for (const dep of dependencies) {
            const prev = previousStates.get(dep.id);
            previousStates.set(dep.id, dep.state);
            await query(
                `INSERT INTO orbix_analytics.dependency_health_snapshots
                    (dependency_id, state, configured, latency_ms, summary, details, checked_at)
                 VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
                [
                    dep.id,
                    dep.state,
                    dep.configured,
                    dep.latencyMs,
                    dep.summary.slice(0, 240),
                    JSON.stringify(dep.details ?? {}),
                    dep.checkedAt,
                ],
            );
            if (prev && prev === "operational" && (dep.state === "degraded" || dep.state === "unavailable")) {
                const { recordAnalyticsEvent } = await import("./analyticsEventService.js");
                void recordAnalyticsEvent({
                    eventName: "infra.dependency.degraded",
                    title: `${dep.name} ${dep.state}`,
                    subtitle: dep.summary,
                    severity: dep.state === "unavailable" ? "critical" : "error",
                    source: "health_probe",
                    metadata: { dependency: dep.id, state: dep.state, latencyMs: dep.latencyMs ?? 0, reason: dep.summary },
                });
            }
        }
    } catch {
        // Non-fatal if snapshot table not yet migrated
    }
    return dependencies;
}
