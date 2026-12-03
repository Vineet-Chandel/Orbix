import { pool } from "../../database/client.js";
import {
    getDbSlowQueriesTotal,
    getLiveTrafficSummary,
    getPrometheusHttpCounters,
    getRuntimeInfrastructureSnapshot,
} from "../adminAnalytics/telemetryCollector.js";
import { runLiveDependencyProbes } from "../adminAnalytics/dependencyHealthService.js";
import { EmailQueueService } from "../email/emailQueueService.js";
import { getBullMQConnectionOptions } from "../../queues/workspaceQueues.js";
import { Queue } from "bullmq";
import redis from "../../redis/client.js";
import { getSsrFailuresTotal, recordSsrFailure } from "./webMetrics.js";

export { recordSsrFailure };

interface CachedDomainCounts {
    expiresAt: number;
    emailPending: number;
    emailDlqOpen: number;
    emailFailures24h: number;
    uploadFailures24h: number;
    paymentWebhookFailures24h: number;
    authFailures24h: number;
    adminSecurityEvents24h: number;
    externalProviderFailures24h: number;
    bullmqByQueue: Array<{ queue: string; waiting: number; active: number; failed: number; delayed: number }>;
}

let cachedCounts: CachedDomainCounts | null = null;

async function collectDomainCounts(): Promise<CachedDomainCounts> {
    if (cachedCounts && Date.now() < cachedCounts.expiresAt) {
        return cachedCounts;
    }

    const next: CachedDomainCounts = {
        expiresAt: Date.now() + 15_000,
        emailPending: 0,
        emailDlqOpen: 0,
        emailFailures24h: 0,
        uploadFailures24h: 0,
        paymentWebhookFailures24h: 0,
        authFailures24h: 0,
        adminSecurityEvents24h: 0,
        externalProviderFailures24h: 0,
        bullmqByQueue: [],
    };

    try {
        const [emailRes, eventsRes, adminAuditRes] = await Promise.all([
            pool.query(`
                SELECT
                    (SELECT COUNT(*)::int FROM public.email_delivery_jobs WHERE status IN ('PENDING','QUEUED','RETRY_WAIT')) AS email_pending,
                    (SELECT COUNT(*)::int FROM public.email_dead_letters WHERE discarded = false AND recovered_at IS NULL) AS email_dlq_open
            `).catch(() => ({ rows: [] })),
            pool.query(`
                SELECT
                    COUNT(*) FILTER (WHERE event_name = 'job.email.failed')::int AS email_failures,
                    COUNT(*) FILTER (WHERE event_name IN ('creator.upload.rejected') OR (event_name = 'api.request.error' AND route LIKE '%/source%'))::int AS upload_failures,
                    COUNT(*) FILTER (WHERE event_name = 'api.request.error' AND route LIKE '%razorpay/webhook%')::int AS payment_webhook_failures,
                    COUNT(*) FILTER (WHERE event_name IN ('auth.user.signin_failed', 'security.refresh_mismatch'))::int AS auth_failures,
                    COUNT(*) FILTER (WHERE event_name IN ('api.request.error') AND category IN ('developer', 'verification'))::int AS external_provider_failures
                FROM orbix_analytics.analytics_events
                WHERE occurred_at >= NOW() - INTERVAL '24 hours'
            `).catch(() => ({ rows: [] })),
            pool.query(`
                SELECT COUNT(*)::int AS admin_security_events
                FROM orbix_admin.admin_audit_logs
                WHERE outcome IN ('blocked', 'failure')
                  AND created_at >= NOW() - INTERVAL '24 hours'
            `).catch(() => ({ rows: [] })),
        ]);

        const eRow = emailRes.rows[0] || {};
        next.emailPending = Number(eRow.email_pending ?? 0);
        next.emailDlqOpen = Number(eRow.email_dlq_open ?? 0);

        const evRow = eventsRes.rows[0] || {};
        next.emailFailures24h = Number(evRow.email_failures ?? 0);
        next.uploadFailures24h = Number(evRow.upload_failures ?? 0);
        next.paymentWebhookFailures24h = Number(evRow.payment_webhook_failures ?? 0);
        next.authFailures24h = Number(evRow.auth_failures ?? 0);
        next.externalProviderFailures24h = Number(evRow.external_provider_failures ?? 0);

        next.adminSecurityEvents24h = Number(adminAuditRes.rows[0]?.admin_security_events ?? 0);
    } catch {
        // Non-fatal during startup or before initial migration
    }

    if (redis && redis.status === "ready") {
        try {
            const emailCounts = await EmailQueueService.getQueueCounts().catch(() => null);
            if (emailCounts && typeof emailCounts === "object") {
                for (const [qName, c] of Object.entries(emailCounts)) {
                    const counts = c as Record<string, number>;
                    next.bullmqByQueue.push({
                        queue: qName,
                        waiting: Number(counts.waiting ?? 0),
                        active: Number(counts.active ?? 0),
                        failed: Number(counts.failed ?? 0),
                        delayed: Number(counts.delayed ?? 0),
                    });
                }
            }
            const connection = getBullMQConnectionOptions();
            const workspaceQueues = [
                "workspace-notifications",
                "workspace-emails",
                "workspace-reminders",
                "workspace-maintenance",
                "workspace-recognition",
            ];
            for (const qName of workspaceQueues) {
                const q = new Queue(qName, { connection });
                try {
                    const counts = await Promise.race([
                        q.getJobCounts("waiting", "active", "failed", "delayed"),
                        new Promise<Record<string, number>>((_, reject) => setTimeout(() => reject(new Error("timeout")), 400)),
                    ]);
                    next.bullmqByQueue.push({
                        queue: qName,
                        waiting: Number(counts.waiting ?? 0),
                        active: Number(counts.active ?? 0),
                        failed: Number(counts.failed ?? 0),
                        delayed: Number(counts.delayed ?? 0),
                    });
                } finally {
                    await q.close().catch(() => {});
                }
            }
        } catch {
            // Non-fatal
        }
    }

    cachedCounts = next;
    return next;
}

function escapeLabel(value: string): string {
    return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "");
}

export async function renderPrometheusMetrics(options: { service: string; includeDbProbes?: boolean }): Promise<string> {
    const svc = escapeLabel(options.service);
    const runtime = getRuntimeInfrastructureSnapshot();
    const traffic = getLiveTrafficSummary();
    const httpCounters = getPrometheusHttpCounters();
    const lines: string[] = [];

    lines.push("# HELP orbix_process_uptime_seconds Process uptime in seconds");
    lines.push("# TYPE orbix_process_uptime_seconds gauge");
    lines.push(`orbix_process_uptime_seconds{service="${svc}"} ${runtime.processUptimeSeconds}`);

    lines.push("# HELP orbix_process_resident_memory_bytes Process resident set size in bytes");
    lines.push("# TYPE orbix_process_resident_memory_bytes gauge");
    lines.push(`orbix_process_resident_memory_bytes{service="${svc}"} ${runtime.processRssBytes}`);

    lines.push("# HELP orbix_nodejs_heap_used_bytes Node.js V8 heap used bytes");
    lines.push("# TYPE orbix_nodejs_heap_used_bytes gauge");
    lines.push(`orbix_nodejs_heap_used_bytes{service="${svc}"} ${runtime.processHeapUsedBytes}`);

    lines.push("# HELP orbix_nodejs_eventloop_lag_p99_ms Node.js event loop lag P99 in milliseconds");
    lines.push("# TYPE orbix_nodejs_eventloop_lag_p99_ms gauge");
    lines.push(`orbix_nodejs_eventloop_lag_p99_ms{service="${svc}"} ${runtime.eventLoopLagP99Ms}`);

    lines.push("# HELP orbix_http_requests_per_minute Trailing 1m HTTP requests per minute");
    lines.push("# TYPE orbix_http_requests_per_minute gauge");
    lines.push(`orbix_http_requests_per_minute{service="${svc}"} ${traffic.requestsPerMin}`);

    lines.push("# HELP orbix_http_errors_5xx_per_minute Trailing 1m HTTP 5xx errors per minute");
    lines.push("# TYPE orbix_http_errors_5xx_per_minute gauge");
    lines.push(`orbix_http_errors_5xx_per_minute{service="${svc}"} ${traffic.errorsPerMin}`);

    lines.push("# HELP orbix_http_error_rate_percent Trailing 1m HTTP 5xx error percentage");
    lines.push("# TYPE orbix_http_error_rate_percent gauge");
    lines.push(`orbix_http_error_rate_percent{service="${svc}"} ${traffic.errorRatePercent}`);

    lines.push("# HELP orbix_http_request_duration_ms Trailing 1m HTTP request duration quantiles in ms");
    lines.push("# TYPE orbix_http_request_duration_ms gauge");
    lines.push(`orbix_http_request_duration_ms{service="${svc}",quantile="0.5"} ${traffic.p50Ms}`);
    lines.push(`orbix_http_request_duration_ms{service="${svc}",quantile="0.95"} ${traffic.p95Ms}`);
    lines.push(`orbix_http_request_duration_ms{service="${svc}",quantile="0.99"} ${traffic.p99Ms}`);

    lines.push("# HELP orbix_http_requests_total Total HTTP requests observed since process start");
    lines.push("# TYPE orbix_http_requests_total counter");
    for (const c of httpCounters) {
        lines.push(
            `orbix_http_requests_total{service="${svc}",method="${escapeLabel(c.method)}",namespace="${escapeLabel(c.namespace)}",status_class="${escapeLabel(c.statusClass)}"} ${c.count}`,
        );
    }

    lines.push("# HELP orbix_ssr_failures_total Total SSR 5xx failures since process start");
    lines.push("# TYPE orbix_ssr_failures_total counter");
    lines.push(`orbix_ssr_failures_total{service="${svc}"} ${getSsrFailuresTotal()}`);

    lines.push("# HELP orbix_db_queries_last_minute SQL queries executed in current minute");
    lines.push("# TYPE orbix_db_queries_last_minute gauge");
    lines.push(`orbix_db_queries_last_minute{service="${svc}"} ${traffic.dbQueryStats.queriesLastMinute}`);

    lines.push("# HELP orbix_db_query_duration_p95_ms Trailing SQL query duration P95 in ms");
    lines.push("# TYPE orbix_db_query_duration_p95_ms gauge");
    lines.push(`orbix_db_query_duration_p95_ms{service="${svc}"} ${traffic.dbQueryStats.p95QueryMs}`);

    lines.push("# HELP orbix_db_slow_queries_total SQL queries exceeding 500ms since process start");
    lines.push("# TYPE orbix_db_slow_queries_total counter");
    lines.push(`orbix_db_slow_queries_total{service="${svc}"} ${getDbSlowQueriesTotal()}`);

    if (options.includeDbProbes !== false) {
        const [{ dependencies }, domain] = await Promise.all([
            runLiveDependencyProbes(false),
            collectDomainCounts(),
        ]);

        const pgDep = dependencies.find((d) => d.id === "postgresql");
        const redisDep = dependencies.find((d) => d.id === "redis");
        const clamDep = dependencies.find((d) => d.id === "clamav");

        const pgDetails = (pgDep?.details ?? {}) as Record<string, number | undefined>;
        lines.push("# HELP orbix_db_pool_connections PostgreSQL pool connection counts by state");
        lines.push("# TYPE orbix_db_pool_connections gauge");
        lines.push(`orbix_db_pool_connections{service="${svc}",state="active"} ${Number(pgDetails.activeConnections ?? 0)}`);
        lines.push(`orbix_db_pool_connections{service="${svc}",state="idle"} ${Number(pgDetails.idleConnections ?? 0)}`);
        lines.push(`orbix_db_pool_connections{service="${svc}",state="waiting"} ${Number(pgDetails.waitingClients ?? 0)}`);
        lines.push(`orbix_db_pool_connections{service="${svc}",state="max"} ${Number(pgDetails.maxPool ?? 20)}`);

        lines.push("# HELP orbix_db_pool_utilization_percent PostgreSQL pool utilization percent");
        lines.push("# TYPE orbix_db_pool_utilization_percent gauge");
        lines.push(`orbix_db_pool_utilization_percent{service="${svc}"} ${Number(pgDetails.utilizationPercent ?? 0)}`);

        const redisDetails = (redisDep?.details ?? {}) as Record<string, number | null | undefined>;
        lines.push("# HELP orbix_redis_up Redis connectivity status (1=up, 0=down)");
        lines.push("# TYPE orbix_redis_up gauge");
        lines.push(`orbix_redis_up{service="${svc}"} ${redisDep?.state === "operational" || redisDep?.state === "degraded" ? 1 : 0}`);

        lines.push("# HELP orbix_redis_keyspace_hits_total Redis keyspace hits");
        lines.push("# TYPE orbix_redis_keyspace_hits_total counter");
        lines.push(`orbix_redis_keyspace_hits_total{service="${svc}"} ${Number(redisDetails.keyspaceHits ?? 0)}`);

        lines.push("# HELP orbix_redis_keyspace_misses_total Redis keyspace misses");
        lines.push("# TYPE orbix_redis_keyspace_misses_total counter");
        lines.push(`orbix_redis_keyspace_misses_total{service="${svc}"} ${Number(redisDetails.keyspaceMisses ?? 0)}`);

        lines.push("# HELP orbix_redis_hit_rate_percent Redis cache hit rate percent");
        lines.push("# TYPE orbix_redis_hit_rate_percent gauge");
        lines.push(`orbix_redis_hit_rate_percent{service="${svc}"} ${Number(redisDetails.hitRatePercent ?? 0)}`);

        lines.push("# HELP orbix_redis_used_memory_bytes Redis used memory in bytes");
        lines.push("# TYPE orbix_redis_used_memory_bytes gauge");
        lines.push(`orbix_redis_used_memory_bytes{service="${svc}"} ${Number(redisDetails.usedMemoryBytes ?? 0)}`);

        lines.push("# HELP orbix_clamav_up ClamAV daemon readiness (1=up, 0=unavailable/unconfigured)");
        lines.push("# TYPE orbix_clamav_up gauge");
        lines.push(`orbix_clamav_up{service="${svc}"} ${clamDep?.state === "operational" ? 1 : 0}`);

        lines.push("# HELP orbix_clamav_latency_ms ClamAV PING probe latency in ms");
        lines.push("# TYPE orbix_clamav_latency_ms gauge");
        lines.push(`orbix_clamav_latency_ms{service="${svc}"} ${Number(clamDep?.latencyMs ?? 0)}`);

        lines.push("# HELP orbix_bullmq_jobs BullMQ job counts per queue and state");
        lines.push("# TYPE orbix_bullmq_jobs gauge");
        for (const q of domain.bullmqByQueue) {
            const qName = escapeLabel(q.queue);
            lines.push(`orbix_bullmq_jobs{service="${svc}",queue="${qName}",state="waiting"} ${q.waiting}`);
            lines.push(`orbix_bullmq_jobs{service="${svc}",queue="${qName}",state="active"} ${q.active}`);
            lines.push(`orbix_bullmq_jobs{service="${svc}",queue="${qName}",state="failed"} ${q.failed}`);
            lines.push(`orbix_bullmq_jobs{service="${svc}",queue="${qName}",state="delayed"} ${q.delayed}`);
        }

        lines.push("# HELP orbix_email_jobs_pending Pending/retrying email outbox jobs");
        lines.push("# TYPE orbix_email_jobs_pending gauge");
        lines.push(`orbix_email_jobs_pending{service="${svc}"} ${domain.emailPending}`);

        lines.push("# HELP orbix_email_dead_letters_open Unrecovered email dead-letter items");
        lines.push("# TYPE orbix_email_dead_letters_open gauge");
        lines.push(`orbix_email_dead_letters_open{service="${svc}"} ${domain.emailDlqOpen}`);

        lines.push("# HELP orbix_events_24h Rolling 24h platform failure and security event counts");
        lines.push("# TYPE orbix_events_24h gauge");
        lines.push(`orbix_events_24h{service="${svc}",kind="email_delivery_failures"} ${domain.emailFailures24h}`);
        lines.push(`orbix_events_24h{service="${svc}",kind="upload_failures"} ${domain.uploadFailures24h}`);
        lines.push(`orbix_events_24h{service="${svc}",kind="payment_webhook_failures"} ${domain.paymentWebhookFailures24h}`);
        lines.push(`orbix_events_24h{service="${svc}",kind="auth_failures"} ${domain.authFailures24h}`);
        lines.push(`orbix_events_24h{service="${svc}",kind="admin_security_events"} ${domain.adminSecurityEvents24h}`);
        lines.push(`orbix_events_24h{service="${svc}",kind="external_provider_failures"} ${domain.externalProviderFailures24h}`);
    }

    return lines.join("\n") + "\n";
}
