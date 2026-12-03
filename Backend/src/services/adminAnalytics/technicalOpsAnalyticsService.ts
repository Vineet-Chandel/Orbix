import type { AnalyticsQueryWindow } from "../../../../shared/adminAnalytics/contracts.js";
import { ORBIX_ANALYTICS_COVERAGE_MATRIX } from "../../../../shared/adminAnalytics/coverageMatrix.js";
import { pool } from "../../database/client.js";
import redis from "../../redis/client.js";
import { buildDateSeriesKeys, safeQuery } from "./analyticsQueryUtils.js";
import { buildKpi, type DomainAnalyticsPayload } from "./analyticsDomainTypes.js";
import { runLiveDependencyProbes } from "./dependencyHealthService.js";
import { getLiveTrafficSummary, getRuntimeInfrastructureSnapshot } from "./telemetryCollector.js";

function metaFor(slug: DomainAnalyticsPayload["section"]) {
    return ORBIX_ANALYTICS_COVERAGE_MATRIX.find((m) => m.domain === slug)!;
}

export async function getFrontendSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("frontend");
    const [vitalsRes, routesRes, errorsRes] = await Promise.all([
        safeQuery(
            `SELECT
                COUNT(*) AS samples,
                COALESCE(ROUND(PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY lcp_ms) FILTER (WHERE lcp_ms IS NOT NULL)), 0) AS p75_lcp,
                COALESCE(ROUND(PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY inp_ms) FILTER (WHERE inp_ms IS NOT NULL)), 0) AS p75_inp,
                COALESCE(ROUND((PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY cls) FILTER (WHERE cls IS NOT NULL))::numeric, 3), 0) AS p75_cls,
                COALESCE(ROUND(PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY ttfb_ms) FILTER (WHERE ttfb_ms IS NOT NULL)), 0) AS p75_ttfb,
                COALESCE(ROUND(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY foreground_ms) FILTER (WHERE foreground_ms IS NOT NULL)), 0) AS p50_fg
             FROM orbix_analytics.rum_vitals
             WHERE occurred_at >= $1 AND occurred_at <= $2`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT route_pattern, COUNT(*) AS samples,
                    ROUND(PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY lcp_ms) FILTER (WHERE lcp_ms IS NOT NULL)) AS p75_lcp,
                    ROUND(PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY inp_ms) FILTER (WHERE inp_ms IS NOT NULL)) AS p75_inp,
                    ROUND((PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY cls) FILTER (WHERE cls IS NOT NULL))::numeric, 3) AS p75_cls
             FROM orbix_analytics.rum_vitals
             WHERE occurred_at >= $1 AND occurred_at <= $2
             GROUP BY 1 ORDER BY samples DESC LIMIT 12`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT COALESCE(route, '/') AS route,
                    COALESCE(metadata->>'errorKind', 'runtime_error') AS error_kind,
                    COUNT(*) AS cnt
             FROM orbix_analytics.analytics_events
             WHERE event_name = 'rum.client_error' AND occurred_at >= $1 AND occurred_at <= $2
             GROUP BY 1, 2 ORDER BY cnt DESC LIMIT 12`,
            [window.fromIso, window.toIso],
        ),
    ]);

    const v = vitalsRes.rows[0] || {};
    const samples = Number(v.samples ?? 0);
    const hasSamples = samples > 0;
    const errCount = errorsRes.rows.reduce((sum, r) => sum + Number(r.cnt ?? 0), 0);

    return {
        section: "frontend",
        title: meta.title,
        summary: "Real User Monitoring Core Web Vitals (p75 LCP, INP, CLS, TTFB) and client JS exception tracking.",
        status: hasSamples ? "implemented_and_verified" : "requires_historical_data",
        statusNote: hasSamples
            ? `Aggregated from ${samples} first-party RUM beacons over the selected window.`
            : "RUM collection endpoint (/api/telemetry/vitals) is active; percentiles appear as visitors browse public pages.",
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "fe-lcp", metricId: "rum_lcp_p75", label: "p75 LCP (Largest Contentful Paint)", current: hasSamples ? Number(v.p75_lcp ?? 0) : null, unit: "ms", status: hasSamples ? "implemented_and_verified" : "requires_historical_data", higherIsBetter: false }),
            buildKpi({ id: "fe-inp", metricId: "rum_lcp_p75", label: "p75 INP (Interaction to Next Paint)", current: hasSamples ? Number(v.p75_inp ?? 0) : null, unit: "ms", status: hasSamples ? "implemented_and_verified" : "requires_historical_data", higherIsBetter: false }),
            buildKpi({ id: "fe-cls", metricId: "rum_lcp_p75", label: "p75 CLS", current: hasSamples ? Number(v.p75_cls ?? 0) : null, unit: "score", status: hasSamples ? "implemented_and_verified" : "requires_historical_data", higherIsBetter: false }),
            buildKpi({ id: "fe-ttfb", metricId: "rum_lcp_p75", label: "p75 TTFB", current: hasSamples ? Number(v.p75_ttfb ?? 0) : null, unit: "ms", status: hasSamples ? "implemented_and_verified" : "requires_historical_data", higherIsBetter: false }),
            buildKpi({ id: "fe-errs", metricId: "rum_lcp_p75", label: "Client JS errors", current: errCount, unit: "integer", higherIsBetter: false }),
        ],
        charts: [
            {
                id: "fe-route-lcp",
                title: "p75 LCP by Public Route Pattern (ms)",
                kind: "horizontal_bar",
                unit: "ms",
                items: routesRes.rows.map((r: any) => ({ name: String(r.route_pattern), value: Number(r.p75_lcp ?? 0) })),
                emptyReason: routesRes.rows.length === 0 ? "Awaiting public RUM samples to compute route LCP." : undefined,
            },
        ],
        tables: [
            {
                id: "fe-route-vitals-table",
                title: "Web Vitals by Route Pattern",
                columns: [
                    { key: "route", label: "Route Pattern" },
                    { key: "samples", label: "Samples", align: "right" },
                    { key: "lcpMs", label: "p75 LCP (ms)", align: "right" },
                    { key: "inpMs", label: "p75 INP (ms)", align: "right" },
                    { key: "cls", label: "p75 CLS", align: "right" },
                ],
                rows: routesRes.rows.map((r: any) => ({
                    route: String(r.route_pattern),
                    samples: Number(r.samples ?? 0),
                    lcpMs: r.p75_lcp !== null ? Number(r.p75_lcp) : null,
                    inpMs: r.p75_inp !== null ? Number(r.p75_inp) : null,
                    cls: r.p75_cls !== null ? Number(r.p75_cls) : null,
                })),
                emptyMessage: "No Web Vitals samples recorded for this window yet.",
            },
            {
                id: "fe-errors-table",
                title: "Unhandled Frontend Exceptions",
                columns: [
                    { key: "route", label: "Route Pattern" },
                    { key: "errorKind", label: "Error Kind" },
                    { key: "count", label: "Occurrences", align: "right" },
                ],
                rows: errorsRes.rows.map((r: any) => ({
                    route: String(r.route),
                    errorKind: String(r.error_kind),
                    count: Number(r.cnt ?? 0),
                })),
                emptyMessage: "Zero unhandled client JS errors reported in this window.",
            },
        ],
        gapsAndCaveats: [
            "Admin Console (/admin/*) routes are explicitly excluded from public RUM beacons.",
        ],
    };
}

export async function getApiSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("api");
    const bucketTrunc = window.granularity === "hour" ? "hour" : "day";
    const bucketFormat = window.granularity === "hour" ? "YYYY-MM-DD HH24:00" : "YYYY-MM-DD";
    const keys = buildDateSeriesKeys(window);
    const liveTraffic = getLiveTrafficSummary();

    const [totalsRes, seriesRes, slowestRes, nsRes] = await Promise.all([
        safeQuery(
            `SELECT
                COALESCE(SUM(request_count), 0) AS reqs_cur,
                COALESCE(SUM(error_4xx_count), 0) AS err4_cur,
                COALESCE(SUM(error_5xx_count), 0) AS err5_cur,
                COALESCE(ROUND(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY p50_ms)), 0) AS p50_ms,
                COALESCE(ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY p95_ms)), 0) AS p95_ms,
                COALESCE(ROUND(PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY p99_ms)), 0) AS p99_ms
             FROM orbix_analytics.api_latency_histograms
             WHERE bucket_minute >= $1 AND bucket_minute <= $2`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT to_char(date_trunc('${bucketTrunc}', bucket_minute AT TIME ZONE $3), '${bucketFormat}') AS bucket,
                    COALESCE(SUM(request_count), 0) AS requests,
                    COALESCE(SUM(error_5xx_count), 0) AS err5xx,
                    COALESCE(ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY p95_ms)), 0) AS p95_ms
             FROM orbix_analytics.api_latency_histograms
             WHERE bucket_minute >= $1 AND bucket_minute <= $2
             GROUP BY 1 ORDER BY 1 ASC`,
            [window.fromIso, window.toIso, window.timezone],
        ),
        safeQuery(
            `SELECT method, namespace, route_template,
                    SUM(request_count) AS requests,
                    SUM(error_5xx_count) AS err5xx,
                    ROUND(MAX(p95_ms)) AS peak_p95_ms,
                    ROUND(SUM(duration_sum_ms) / NULLIF(SUM(request_count), 0), 1) AS avg_ms
             FROM orbix_analytics.api_latency_histograms
             WHERE bucket_minute >= $1 AND bucket_minute <= $2
             GROUP BY 1, 2, 3
             ORDER BY peak_p95_ms DESC NULLS LAST
             LIMIT 15`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT namespace, SUM(request_count) AS requests, SUM(error_5xx_count) AS err5xx
             FROM orbix_analytics.api_latency_histograms
             WHERE bucket_minute >= $1 AND bucket_minute <= $2
             GROUP BY 1 ORDER BY requests DESC LIMIT 12`,
            [window.fromIso, window.toIso],
        ),
    ]);

    const t = totalsRes.rows[0] || {};
    const dbReqs = Number(t.reqs_cur ?? 0);
    const db5xx = Number(t.err5_cur ?? 0);
    const reqs = dbReqs > 0 ? dbReqs : liveTraffic.requestsPerMin;
    const p50 = dbReqs > 0 ? Number(t.p50_ms ?? 0) : liveTraffic.p50Ms;
    const p95 = dbReqs > 0 ? Number(t.p95_ms ?? 0) : liveTraffic.p95Ms;
    const p99 = dbReqs > 0 ? Number(t.p99_ms ?? 0) : liveTraffic.p99Ms;
    const errRate = dbReqs > 0 ? Number(((db5xx / dbReqs) * 100).toFixed(2)) : liveTraffic.errorRatePercent;

    const seriesMap = new Map(seriesRes.rows.map((r: any) => [
        String(r.bucket),
        { requests: Number(r.requests ?? 0), p95: Number(r.p95_ms ?? 0), err5xx: Number(r.err5xx ?? 0) },
    ]));

    return {
        section: "api",
        title: meta.title,
        summary: "RED metrics (Requests, Errors, Duration percentiles p50/p95/p99) grouped by normalized route templates.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "api-reqs", metricId: "api_p95_latency", label: "Observed requests", current: reqs, unit: "integer" }),
            buildKpi({ id: "api-live-rpm", metricId: "api_p95_latency", label: "Live throughput", current: liveTraffic.requestsPerMin, unit: "rate_per_min" }),
            buildKpi({ id: "api-p50", metricId: "api_p95_latency", label: "API p50 latency", current: p50, unit: "ms", higherIsBetter: false }),
            buildKpi({ id: "api-p95", metricId: "api_p95_latency", label: "API p95 latency", current: p95, unit: "ms", higherIsBetter: false }),
            buildKpi({ id: "api-p99", metricId: "api_p95_latency", label: "API p99 latency", current: p99, unit: "ms", higherIsBetter: false }),
            buildKpi({ id: "api-err", metricId: "api_error_rate", label: "HTTP 5xx error rate", current: errRate, unit: "percent", higherIsBetter: false }),
        ],
        charts: [
            {
                id: "api-latency-trend",
                title: "Historical Request Volume vs p95 Latency",
                kind: "line",
                unit: "ms",
                xAxis: dbReqs > 0 ? keys : liveTraffic.last60Minutes.map((m) => m.minuteIso.slice(11, 16)),
                series: dbReqs > 0
                    ? [
                        { name: "p95 Latency (ms)", data: keys.map((k) => seriesMap.get(k)?.p95 ?? 0), color: "#f59e0b" },
                        { name: "5xx Errors", data: keys.map((k) => seriesMap.get(k)?.err5xx ?? 0), color: "#ef4444" },
                    ]
                    : [
                        { name: "Live 1m Requests", data: liveTraffic.last60Minutes.map((m) => m.requests), area: true, color: "#60a5fa" },
                        { name: "Live p95 (ms)", data: liveTraffic.last60Minutes.map((m) => m.p95Ms), color: "#f59e0b" },
                    ],
            },
            {
                id: "api-namespace-bar",
                title: "Requests by API Namespace",
                kind: "horizontal_bar",
                unit: "integer",
                items: nsRes.rows.map((r: any) => ({ name: String(r.namespace), value: Number(r.requests ?? 0) })),
                emptyReason: nsRes.rows.length === 0 ? "Flushed 1-minute route histograms accumulate every 15 seconds during live traffic." : undefined,
            },
        ],
        tables: [
            {
                id: "api-slowest-routes",
                title: "Slowest Normalized Route Templates",
                columns: [
                    { key: "method", label: "Method" },
                    { key: "route", label: "Route Template" },
                    { key: "requests", label: "Requests", align: "right" },
                    { key: "avgMs", label: "Avg (ms)", align: "right" },
                    { key: "peakP95", label: "Peak p95 (ms)", align: "right" },
                    { key: "err5xx", label: "5xx", align: "right" },
                ],
                rows: slowestRes.rows.map((r: any) => ({
                    method: String(r.method),
                    route: String(r.route_template),
                    requests: Number(r.requests ?? 0),
                    avgMs: Number(r.avg_ms ?? 0),
                    peakP95: Number(r.peak_p95_ms ?? 0),
                    err5xx: Number(r.err5xx ?? 0),
                })),
                emptyMessage: "No historical route histograms flushed for this window yet.",
            },
        ],
        gapsAndCaveats: [
            "Query strings, IDs, and request bodies are stripped prior to route-template bucketing.",
        ],
    };
}

export async function getInfrastructureSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("infrastructure");
    const runtime = getRuntimeInfrastructureSnapshot();
    const probes = await runLiveDependencyProbes(false);
    const redisDep = probes.dependencies.find((d) => d.id === "redis");
    const diskDep = probes.dependencies.find((d) => d.id === "filesystem");

    return {
        section: "infrastructure",
        title: meta.title,
        summary: "Node.js heap, event loop delay, host CPU load average, memory, disk volume headroom, and Redis hit efficiency.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "inf-cpu", metricId: "db_pool_utilization", label: "CPU load estimate", current: runtime.cpuUsagePercentEstimate, unit: "percent", higherIsBetter: false, footnote: `${runtime.cpuCount} cores · 1m loadavg ${runtime.loadAverage1m}` }),
            buildKpi({ id: "inf-mem", metricId: "db_pool_utilization", label: "Host OS memory used", current: runtime.osMemoryUsedPercent, unit: "percent", higherIsBetter: false }),
            buildKpi({ id: "inf-heap", metricId: "db_pool_utilization", label: "Node V8 heap used", current: runtime.processHeapUsedBytes, unit: "bytes", higherIsBetter: false, footnote: `RSS ${(runtime.processRssBytes / (1024 * 1024)).toFixed(1)} MB` }),
            buildKpi({ id: "inf-el-lag", metricId: "api_p95_latency", label: "Event loop p99 lag", current: runtime.eventLoopLagP99Ms, unit: "ms", higherIsBetter: false }),
            buildKpi({ id: "inf-disk", metricId: "db_pool_utilization", label: "Disk utilization", current: typeof diskDep?.details?.usedPercent === "number" ? diskDep.details.usedPercent : null, unit: "percent", status: diskDep?.state === "unknown" ? "not_applicable" : "implemented_and_verified", higherIsBetter: false }),
            buildKpi({ id: "inf-redis-hit", metricId: "redis_hit_ratio", label: "Redis cache hit rate", current: typeof redisDep?.details?.hitRatePercent === "number" ? redisDep.details.hitRatePercent : null, unit: "percent", status: redisDep?.state === "operational" ? "implemented_and_verified" : "requires_external_integration" }),
        ],
        charts: [
            {
                id: "inf-memory-breakdown",
                title: "Runtime Memory Allocation (MB)",
                kind: "bar",
                unit: "score",
                xAxis: ["Process RSS", "V8 Heap Total", "V8 Heap Used", "OS Free (GB x100)"],
                series: [{
                    name: "Footprint",
                    color: "#38bdf8",
                    data: [
                        Number((runtime.processRssBytes / (1024 * 1024)).toFixed(1)),
                        Number((runtime.processHeapTotalBytes / (1024 * 1024)).toFixed(1)),
                        Number((runtime.processHeapUsedBytes / (1024 * 1024)).toFixed(1)),
                        Number((runtime.osFreeMemoryBytes / (1024 * 1024 * 1024)).toFixed(1)),
                    ],
                }],
            },
        ],
        tables: [
            {
                id: "inf-runtime-specs",
                title: "Runtime Environment Properties",
                columns: [
                    { key: "metric", label: "Runtime Parameter" },
                    { key: "value", label: "Value", align: "right" },
                ],
                rows: [
                    { metric: "Node.js Version", value: runtime.nodeVersion },
                    { metric: "Process Uptime (sec)", value: runtime.processUptimeSeconds },
                    { metric: "Load Averages (1m / 5m / 15m)", value: `${runtime.loadAverage1m} / ${runtime.loadAverage5m} / ${runtime.loadAverage15m}` },
                    { metric: "Event Loop Mean Delay (ms)", value: runtime.eventLoopLagMeanMs },
                    { metric: "Redis Status", value: redisDep?.summary ?? redis?.status ?? "unknown" },
                ],
            },
        ],
        gapsAndCaveats: [
            "Container orchestration / EC2 / CloudWatch host telemetry outside the Node.js OS sandbox requires an external infra exporter (marked Not configured).",
        ],
    };
}

export async function getDatabaseSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("database");
    const liveTraffic = getLiveTrafficSummary();
    const activeConns = Math.max(0, pool.totalCount - pool.idleCount);
    const maxPool = Math.max(1, Number(process.env.DB_POOL_MAX || 20));
    const poolUtil = Number(((activeConns / maxPool) * 100).toFixed(1));

    const [sizeRes, tablesRes, locksRes] = await Promise.all([
        safeQuery(`SELECT pg_database_size(current_database()) AS db_bytes`),
        safeQuery(`
            SELECT schemaname || '.' || relname AS table_name,
                   n_live_tup AS live_rows,
                   pg_total_relation_size(relid) AS total_bytes,
                   n_dead_tup AS dead_rows
            FROM pg_stat_user_tables
            ORDER BY total_bytes DESC NULLS LAST
            LIMIT 15
        `),
        safeQuery(`
            SELECT state, COUNT(*) AS connections
            FROM pg_stat_activity
            WHERE datname = current_database()
            GROUP BY 1 ORDER BY connections DESC
        `),
    ]);

    const dbBytes = Number(sizeRes.rows[0]?.db_bytes ?? 0);

    return {
        section: "database",
        title: meta.title,
        summary: "PostgreSQL connection pool saturation, live query timing wrapper stats, relation footprints, and activity states.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "db-pool-util", metricId: "db_pool_utilization", label: "Pool utilization", current: poolUtil, unit: "percent", higherIsBetter: false, footnote: `${activeConns}/${maxPool} active · ${pool.waitingCount} waiting` }),
            buildKpi({ id: "db-q-rpm", metricId: "db_pool_utilization", label: "Wrapper queries (1m)", current: liveTraffic.dbQueryStats.queriesLastMinute, unit: "integer" }),
            buildKpi({ id: "db-q-avg", metricId: "db_pool_utilization", label: "Avg query time", current: liveTraffic.dbQueryStats.avgQueryMs, unit: "ms", higherIsBetter: false }),
            buildKpi({ id: "db-q-p95", metricId: "db_pool_utilization", label: "p95 query time", current: liveTraffic.dbQueryStats.p95QueryMs, unit: "ms", higherIsBetter: false }),
            buildKpi({ id: "db-size", metricId: "db_pool_utilization", label: "Database size", current: dbBytes, unit: "bytes" }),
        ],
        charts: [
            {
                id: "db-top-tables",
                title: "Largest Tables by Live Rows",
                kind: "horizontal_bar",
                unit: "integer",
                items: tablesRes.rows.slice(0, 10).map((r: any) => ({ name: String(r.table_name), value: Number(r.live_rows ?? 0) })),
            },
        ],
        tables: [
            {
                id: "db-relations-table",
                title: "Top 15 Relations by Storage Footprint",
                columns: [
                    { key: "table", label: "Schema.Table" },
                    { key: "liveRows", label: "Live Rows", align: "right" },
                    { key: "deadRows", label: "Dead Tuples", align: "right" },
                    { key: "sizeMb", label: "Size (MB)", align: "right" },
                ],
                rows: tablesRes.rows.map((r: any) => ({
                    table: String(r.table_name),
                    liveRows: Number(r.live_rows ?? 0),
                    deadRows: Number(r.dead_rows ?? 0),
                    sizeMb: Number((Number(r.total_bytes ?? 0) / (1024 * 1024)).toFixed(2)),
                })),
            },
            {
                id: "db-activity-states",
                title: "PostgreSQL Backend Connection States",
                columns: [
                    { key: "state", label: "pg_stat_activity State" },
                    { key: "connections", label: "Connections", align: "right" },
                ],
                rows: locksRes.rows.map((r: any) => ({
                    state: String(r.state || "idle/background"),
                    connections: Number(r.connections ?? 0),
                })),
            },
        ],
        gapsAndCaveats: [
            "Raw SQL statement text and bound parameters are never exposed in admin telemetry.",
        ],
    };
}

export async function getIntegrationsSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("integrations");
    const [probes, historyRes] = await Promise.all([
        runLiveDependencyProbes(true),
        safeQuery(
            `SELECT dependency_id, state, latency_ms, summary, checked_at
             FROM orbix_analytics.dependency_health_snapshots
             WHERE checked_at >= $1 AND checked_at <= $2
             ORDER BY checked_at DESC
             LIMIT 30`,
            [window.fromIso, window.toIso],
        ),
    ]);

    const op = probes.dependencies.filter((d) => d.state === "operational").length;
    const deg = probes.dependencies.filter((d) => d.state === "degraded" || d.state === "unavailable").length;
    const unconf = probes.dependencies.filter((d) => d.state === "not_configured").length;

    return {
        section: "integrations",
        title: meta.title,
        summary: "Probed dependency states across database, cache, queues, scanner, payment, verification, storage, and OAuth providers.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: probes.checkedAt,
        window,
        kpis: [
            buildKpi({ id: "int-op", metricId: "uptime_availability_30d", label: "Operational probes", current: op, unit: "integer" }),
            buildKpi({ id: "int-deg", metricId: "uptime_availability_30d", label: "Degraded / unavailable", current: deg, unit: "integer", higherIsBetter: false }),
            buildKpi({ id: "int-unconf", metricId: "uptime_availability_30d", label: "Not configured", current: unconf, unit: "integer" }),
            buildKpi({ id: "int-total", metricId: "uptime_availability_30d", label: "Monitored services", current: probes.dependencies.length, unit: "integer" }),
        ],
        charts: [
            {
                id: "int-state-donut",
                title: "Dependency State Breakdown",
                kind: "donut",
                unit: "integer",
                items: [
                    { name: "Operational", value: op },
                    { name: "Degraded", value: probes.dependencies.filter((d) => d.state === "degraded").length },
                    { name: "Unavailable", value: probes.dependencies.filter((d) => d.state === "unavailable").length },
                    { name: "Unknown (no ping endpoint)", value: probes.dependencies.filter((d) => d.state === "unknown").length },
                    { name: "Not configured", value: unconf },
                ],
            },
        ],
        tables: [
            {
                id: "int-current-probes",
                title: "Live Dependency Status Matrix",
                columns: [
                    { key: "name", label: "Dependency" },
                    { key: "state", label: "State" },
                    { key: "latencyMs", label: "Latency (ms)", align: "right" },
                    { key: "summary", label: "Probe Output" },
                ],
                rows: probes.dependencies.map((d) => ({
                    name: d.name,
                    state: d.state,
                    latencyMs: d.latencyMs,
                    summary: d.summary,
                })),
            },
            {
                id: "int-snapshot-history",
                title: "Recent Probe Snapshots",
                columns: [
                    { key: "dependency", label: "Dependency ID" },
                    { key: "state", label: "State" },
                    { key: "latencyMs", label: "Latency (ms)", align: "right" },
                    { key: "checkedAt", label: "Checked At" },
                ],
                rows: historyRes.rows.map((r: any) => ({
                    dependency: String(r.dependency_id),
                    state: String(r.state),
                    latencyMs: r.latency_ms !== null ? Number(r.latency_ms) : null,
                    checkedAt: new Date(r.checked_at).toISOString(),
                })),
            },
        ],
        gapsAndCaveats: [
            "Third-party external APIs without safe zero-cost health ping endpoints report Unknown (configured) rather than guessing Operational.",
        ],
    };
}

export async function getSecuritySection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("security");
    const [secEventsRes, riskSessionsRes, restrictionsRes, adminAuditRes] = await Promise.all([
        safeQuery(
            `SELECT event_type, severity, COUNT(*) AS cnt
             FROM public.account_security_events
             WHERE created_at >= $1 AND created_at <= $2
             GROUP BY 1, 2 ORDER BY cnt DESC LIMIT 12`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(`
            SELECT
                COUNT(*) FILTER (WHERE status = 'active' AND revoked_at IS NULL AND expires_at > NOW()) AS active_user_sessions,
                COUNT(*) FILTER (WHERE status = 'active' AND revoked_at IS NULL AND expires_at > NOW() AND risk_level IN ('high', 'critical')) AS high_risk_sessions,
                COUNT(*) FILTER (WHERE is_mfa_authenticated = true AND status = 'active' AND expires_at > NOW()) AS mfa_sessions
            FROM public.user_sessions
        `),
        safeQuery(`SELECT status, COUNT(*) AS cnt FROM public.account_restrictions GROUP BY 1`),
        safeQuery(
            `SELECT event_type, outcome, COUNT(*) AS cnt
             FROM orbix_admin.admin_audit_logs
             WHERE created_at >= $1 AND created_at <= $2
             GROUP BY 1, 2 ORDER BY cnt DESC LIMIT 15`,
            [window.fromIso, window.toIso],
        ),
    ]);

    const rs = riskSessionsRes.rows[0] || {};
    const totalSecEvents = secEventsRes.rows.reduce((sum, r) => sum + Number(r.cnt ?? 0), 0);
    const activeRestrictions = Number(restrictionsRes.rows.find((r: any) => r.status === "active")?.cnt ?? 0);
    const adminAudits = adminAuditRes.rows.reduce((sum, r) => sum + Number(r.cnt ?? 0), 0);

    return {
        section: "security",
        title: meta.title,
        summary: "User security events, high-risk session detections, account restrictions, and isolated orbix_admin audit logs.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "sec-events", metricId: "total_accounts", label: "User security events (window)", current: totalSecEvents, unit: "integer" }),
            buildKpi({ id: "sec-high-risk", metricId: "total_accounts", label: "Active high-risk sessions", current: Number(rs.high_risk_sessions ?? 0), unit: "integer", higherIsBetter: false }),
            buildKpi({ id: "sec-mfa-sess", metricId: "total_accounts", label: "Active MFA-verified sessions", current: Number(rs.mfa_sessions ?? 0), unit: "integer" }),
            buildKpi({ id: "sec-restrict", metricId: "total_accounts", label: "Active account restrictions", current: activeRestrictions, unit: "integer" }),
            buildKpi({ id: "sec-admin-logs", metricId: "total_accounts", label: "Admin audit events (window)", current: adminAudits, unit: "integer" }),
        ],
        charts: [
            {
                id: "sec-event-types",
                title: "User Security Events by Type",
                kind: "horizontal_bar",
                unit: "integer",
                items: secEventsRes.rows.map((r: any) => ({ name: String(r.event_type), value: Number(r.cnt ?? 0) })),
                emptyReason: secEventsRes.rows.length === 0 ? "No user security anomaly events recorded in this period." : undefined,
            },
        ],
        tables: [
            {
                id: "sec-admin-audit-table",
                title: "Admin Authentication Audit Summary",
                columns: [
                    { key: "eventType", label: "Admin Event Type" },
                    { key: "outcome", label: "Outcome" },
                    { key: "count", label: "Events", align: "right" },
                ],
                rows: adminAuditRes.rows.map((r: any) => ({
                    eventType: String(r.event_type),
                    outcome: String(r.outcome),
                    count: Number(r.cnt ?? 0),
                })),
            },
        ],
        gapsAndCaveats: [
            "Audit logs contain strictly sanitized metadata — no plaintext passwords, TOTP secrets, OTPs, or session cookies.",
        ],
    };
}

export async function getNotificationsSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("notifications");
    const [userNotifRes, wsNotifRes, ticketsRes] = await Promise.all([
        safeQuery(
            `SELECT
                COUNT(*) AS total,
                COUNT(*) FILTER (WHERE is_read = true) AS read_count,
                COUNT(*) FILTER (WHERE delivery_status = 'failed') AS failed_count
             FROM public.user_notifications
             WHERE created_at >= $1 AND created_at <= $2`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT
                COUNT(*) AS total,
                COUNT(*) FILTER (WHERE is_read = true) AS read_count
             FROM public.workspace_notifications
             WHERE created_at >= $1 AND created_at <= $2`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(`SELECT status, priority, COUNT(*) AS cnt FROM public.help_tickets GROUP BY 1, 2 ORDER BY cnt DESC`),
    ]);

    const un = userNotifRes.rows[0] || {};
    const wn = wsNotifRes.rows[0] || {};
    const unTotal = Number(un.total ?? 0);
    const readRate = unTotal > 0 ? Number(((Number(un.read_count ?? 0) / unTotal) * 100).toFixed(1)) : 0;
    const openTickets = ticketsRes.rows
        .filter((r: any) => !["resolved", "closed"].includes(String(r.status)))
        .reduce((s, r) => s + Number(r.cnt ?? 0), 0);

    return {
        section: "notifications",
        title: meta.title,
        summary: "In-app notification delivery, read rates, workspace alerts, and support ticket queues without body PII exposure.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "not-user-tot", metricId: "total_accounts", label: "User notifications (window)", current: unTotal, unit: "integer" }),
            buildKpi({ id: "not-read-rate", metricId: "total_accounts", label: "User notification read rate", current: readRate, unit: "percent" }),
            buildKpi({ id: "not-ws-tot", metricId: "total_accounts", label: "Workspace alerts (window)", current: Number(wn.total ?? 0), unit: "integer" }),
            buildKpi({ id: "not-tickets-open", metricId: "total_accounts", label: "Open help tickets", current: openTickets, unit: "integer", higherIsBetter: false }),
        ],
        charts: [
            {
                id: "not-tickets-bar",
                title: "Help Tickets by Status",
                kind: "bar",
                unit: "integer",
                xAxis: [...new Set(ticketsRes.rows.map((r: any) => String(r.status)))],
                series: [{
                    name: "Tickets",
                    color: "#f472b6",
                    data: [...new Set(ticketsRes.rows.map((r: any) => String(r.status)))].map((st) =>
                        ticketsRes.rows.filter((r: any) => r.status === st).reduce((s, r) => s + Number(r.cnt ?? 0), 0),
                    ),
                }],
            },
        ],
        tables: [
            {
                id: "not-tickets-table",
                title: "Help Desk Backlog Breakdown",
                columns: [
                    { key: "status", label: "Status" },
                    { key: "priority", label: "Priority" },
                    { key: "count", label: "Tickets", align: "right" },
                ],
                rows: ticketsRes.rows.map((r: any) => ({
                    status: String(r.status),
                    priority: String(r.priority),
                    count: Number(r.cnt ?? 0),
                })),
            },
        ],
        gapsAndCaveats: [
            "Private message contents, ticket descriptions, and recipient emails are never exposed.",
        ],
    };
}

export async function getJobsSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("jobs");
    const [emailRes, dlqRes, cleanupRes, outboxRes] = await Promise.all([
        safeQuery(
            `SELECT status, COUNT(*) AS cnt
             FROM public.email_delivery_jobs
             WHERE created_at >= $1 AND created_at <= $2
             GROUP BY 1 ORDER BY cnt DESC`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(`SELECT failure_category, COUNT(*) AS cnt FROM public.email_dead_letters WHERE discarded = false AND recovered_at IS NULL GROUP BY 1 ORDER BY cnt DESC`),
        safeQuery(`SELECT status, COUNT(*) AS cnt FROM public.resume_cleanup_queue GROUP BY 1`),
        safeQuery(`SELECT status, COUNT(*) AS cnt FROM orbix_analytics.event_outbox GROUP BY 1`),
    ]);

    const sent = Number(emailRes.rows.find((r: any) => r.status === "SENT")?.cnt ?? 0);
    const totalJobs = emailRes.rows.reduce((s, r) => s + Number(r.cnt ?? 0), 0);
    const openDlq = dlqRes.rows.reduce((s, r) => s + Number(r.cnt ?? 0), 0);
    const pendingOutbox = Number(outboxRes.rows.find((r: any) => r.status === "pending")?.cnt ?? 0);

    return {
        section: "jobs",
        title: meta.title,
        summary: "Email outbox delivery jobs, dead-letter queue categories, analytics event outbox, and resume cleanup queue.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "job-email-total", metricId: "uptime_availability_30d", label: "Email jobs (window)", current: totalJobs, unit: "integer" }),
            buildKpi({ id: "job-email-sent", metricId: "uptime_availability_30d", label: "Email sent count", current: sent, unit: "integer" }),
            buildKpi({ id: "job-dlq-open", metricId: "uptime_availability_30d", label: "Open email dead letters", current: openDlq, unit: "integer", higherIsBetter: false }),
            buildKpi({ id: "job-outbox-pending", metricId: "uptime_availability_30d", label: "Analytics outbox pending", current: pendingOutbox, unit: "integer", higherIsBetter: false }),
        ],
        charts: [
            {
                id: "job-email-statuses",
                title: "Email Delivery Jobs by Status (Window)",
                kind: "bar",
                unit: "integer",
                xAxis: emailRes.rows.map((r: any) => String(r.status)),
                series: [{ name: "Jobs", color: "#818cf8", data: emailRes.rows.map((r: any) => Number(r.cnt ?? 0)) }],
                emptyReason: emailRes.rows.length === 0 ? "No email delivery jobs queued in this date window." : undefined,
            },
        ],
        tables: [
            {
                id: "job-dlq-cats",
                title: "Open Email Dead Letters by Failure Category",
                columns: [
                    { key: "category", label: "Failure Category" },
                    { key: "count", label: "Count", align: "right" },
                ],
                rows: dlqRes.rows.map((r: any) => ({ category: String(r.failure_category), count: Number(r.cnt ?? 0) })),
                emptyMessage: "Zero unresolved dead-letter jobs.",
            },
            {
                id: "job-cleanup-table",
                title: "Auxiliary Queues (Outbox & Resume Cleanup)",
                columns: [
                    { key: "queue", label: "Queue" },
                    { key: "status", label: "Status" },
                    { key: "count", label: "Count", align: "right" },
                ],
                rows: [
                    ...outboxRes.rows.map((r: any) => ({ queue: "Analytics Event Outbox", status: String(r.status), count: Number(r.cnt ?? 0) })),
                    ...cleanupRes.rows.map((r: any) => ({ queue: "Resume Cleanup Queue", status: String(r.status), count: Number(r.cnt ?? 0) })),
                ],
            },
        ],
        gapsAndCaveats: [
            "Aggregates queue health and error classes only — zero email payloads, subjects, or recipient addresses.",
        ],
    };
}

export async function getDataQualitySection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("data-quality");
    const [wmRes, iqRes, evSourceRes] = await Promise.all([
        safeQuery(`SELECT pipeline_name, last_sequence_id, lag_seconds, status, last_error, updated_at FROM orbix_analytics.analytics_watermarks ORDER BY pipeline_name`),
        safeQuery(
            `SELECT source, SUM(accepted_count) AS accepted, SUM(rejected_count) AS rejected, SUM(dropped_pii_fields) AS dropped_pii,
                    MAX(last_rejection_reason) AS last_reason
             FROM orbix_analytics.ingestion_quality_log
             WHERE bucket_hour >= $1 AND bucket_hour <= $2
             GROUP BY 1 ORDER BY accepted DESC`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT source, COUNT(*) AS events
             FROM orbix_analytics.analytics_events
             WHERE occurred_at >= $1 AND occurred_at <= $2
             GROUP BY 1 ORDER BY events DESC`,
            [window.fromIso, window.toIso],
        ),
    ]);

    const acceptedTotal = iqRes.rows.reduce((s, r) => s + Number(r.accepted ?? 0), 0);
    const rejectedTotal = iqRes.rows.reduce((s, r) => s + Number(r.rejected ?? 0), 0);
    const piiDropped = iqRes.rows.reduce((s, r) => s + Number(r.dropped_pii ?? 0), 0);
    const maxLag = wmRes.rows.reduce((m, r) => Math.max(m, Number(r.lag_seconds ?? 0)), 0);

    return {
        section: "data-quality",
        title: meta.title,
        summary: "Telemetry ingestion acceptance rates, PII scrubber strips, rollup pipeline watermarks, and freshness SLAs.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "dq-accepted", metricId: "api_p95_latency", label: "Accepted RUM batches/events", current: acceptedTotal, unit: "integer" }),
            buildKpi({ id: "dq-rejected", metricId: "api_p95_latency", label: "Rejected malformed/spoofed", current: rejectedTotal, unit: "integer", higherIsBetter: false }),
            buildKpi({ id: "dq-pii", metricId: "api_p95_latency", label: "Stripped PII metadata fields", current: piiDropped, unit: "integer" }),
            buildKpi({ id: "dq-lag", metricId: "api_p95_latency", label: "Max pipeline watermark lag", current: maxLag * 1000, unit: "ms", higherIsBetter: false }),
        ],
        charts: [
            {
                id: "dq-event-sources",
                title: "Analytics Events by Telemetry Source (Window)",
                kind: "donut",
                unit: "integer",
                items: evSourceRes.rows.map((r: any) => ({ name: String(r.source), value: Number(r.events ?? 0) })),
                emptyReason: evSourceRes.rows.length === 0 ? "No events recorded in orbix_analytics.analytics_events for this window yet." : undefined,
            },
        ],
        tables: [
            {
                id: "dq-watermarks-table",
                title: "Rollup & Pipeline Watermarks",
                columns: [
                    { key: "pipeline", label: "Pipeline" },
                    { key: "status", label: "Status" },
                    { key: "lastSeq", label: "Last Seq ID", align: "right" },
                    { key: "lagSec", label: "Lag (s)", align: "right" },
                    { key: "updatedAt", label: "Updated At" },
                ],
                rows: wmRes.rows.map((r: any) => ({
                    pipeline: String(r.pipeline_name),
                    status: String(r.status),
                    lastSeq: Number(r.last_sequence_id ?? 0),
                    lagSec: Number(r.lag_seconds ?? 0),
                    updatedAt: new Date(r.updated_at).toISOString(),
                })),
            },
            {
                id: "dq-ingestion-table",
                title: "Telemetry Schema & PII Filter Log",
                columns: [
                    { key: "source", label: "Source" },
                    { key: "accepted", label: "Accepted", align: "right" },
                    { key: "rejected", label: "Rejected", align: "right" },
                    { key: "droppedPii", label: "PII Stripped", align: "right" },
                    { key: "lastReason", label: "Last Reject Reason" },
                ],
                rows: iqRes.rows.map((r: any) => ({
                    source: String(r.source),
                    accepted: Number(r.accepted ?? 0),
                    rejected: Number(r.rejected ?? 0),
                    droppedPii: Number(r.dropped_pii ?? 0),
                    lastReason: r.last_reason ? String(r.last_reason) : "—",
                })),
            },
        ],
        gapsAndCaveats: [],
    };
}
