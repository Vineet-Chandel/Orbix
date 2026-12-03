import os from "node:os";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";

export interface HttpObservation {
    method: string;
    namespace: string;
    routeTemplate: string;
    statusCode: number;
    durationMs: number;
    databaseMs: number;
    queries: number;
    occurredAtMs?: number;
}

export interface RouteMinuteAggregate {
    bucketMinuteIso: string;
    method: string;
    namespace: string;
    routeTemplate: string;
    requestCount: number;
    error4xxCount: number;
    error5xxCount: number;
    durationSumMs: number;
    durationMaxMs: number;
    dbDurationSumMs: number;
    dbQuerySum: number;
    durations: number[];
}

export interface MinuteTrafficPoint {
    minuteIso: string;
    requests: number;
    errors5xx: number;
    errors4xx: number;
    p95Ms: number;
    avgMs: number;
}

const MAX_MINUTE_BUCKETS = 70;
const MAX_DURATION_SAMPLES_PER_ROUTE = 512;
const MAX_RING_OBSERVATIONS = 4000;

const eventLoopHistogram = monitorEventLoopDelay({ resolution: 20 });
try {
    eventLoopHistogram.enable();
} catch {
    // Best-effort runtime telemetry
}

const routeBuckets = new Map<string, RouteMinuteAggregate>();
const globalMinuteTraffic = new Map<
    string,
    { requests: number; errors5xx: number; errors4xx: number; durations: number[]; sumMs: number }
>();
const dbQueryMinuteDurations = new Map<string, { count: number; sumMs: number; durations: number[] }>();
const recentObservations: Array<{ ts: number; durationMs: number; statusCode: number; namespace: string }> = [];
const httpCounterTotals = new Map<string, number>();
let dbSlowQueriesTotal = 0;

function percentile(sortedAsc: number[], p: number): number {
    if (sortedAsc.length === 0) return 0;
    const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1));
    return Number((sortedAsc[idx] ?? 0).toFixed(2));
}

function toMinuteIso(ms: number): string {
    const floored = Math.floor(ms / 60_000) * 60_000;
    return new Date(floored).toISOString();
}

function pruneOldBuckets(nowMs: number): void {
    const cutoffMs = nowMs - MAX_MINUTE_BUCKETS * 60_000;
    const cutoffIso = new Date(cutoffMs).toISOString();

    for (const [key, agg] of routeBuckets.entries()) {
        if (agg.bucketMinuteIso < cutoffIso) {
            routeBuckets.delete(key);
        }
    }
    for (const minuteIso of globalMinuteTraffic.keys()) {
        if (minuteIso < cutoffIso) {
            globalMinuteTraffic.delete(minuteIso);
        }
    }
    for (const minuteIso of dbQueryMinuteDurations.keys()) {
        if (minuteIso < cutoffIso) {
            dbQueryMinuteDurations.delete(minuteIso);
        }
    }
}

function isInternalPollingNamespace(namespace: string, routeTemplate: string): boolean {
    if (namespace === "health" || routeTemplate === "/health" || routeTemplate === "/api/health") return true;
    if (namespace === "admin" && !routeTemplate.startsWith("/auth")) return true;
    return false;
}

export function recordHttpObservation(obs: HttpObservation): void {
    const nowMs = obs.occurredAtMs ?? Date.now();
    const minuteIso = toMinuteIso(nowMs);
    const method = (obs.method || "GET").toUpperCase().slice(0, 12);
    const namespace = (obs.namespace || "root").slice(0, 48);
    const routeTemplate = (obs.routeTemplate || "/").slice(0, 160);
    const durationMs = Math.max(0, Number.isFinite(obs.durationMs) ? obs.durationMs : 0);
    const databaseMs = Math.max(0, Number.isFinite(obs.databaseMs) ? obs.databaseMs : 0);
    const queries = Math.max(0, Math.round(obs.queries || 0));

    const routeKey = `${minuteIso}|${method}|${namespace}|${routeTemplate}`;
    let agg = routeBuckets.get(routeKey);
    if (!agg) {
        agg = {
            bucketMinuteIso: minuteIso,
            method,
            namespace,
            routeTemplate,
            requestCount: 0,
            error4xxCount: 0,
            error5xxCount: 0,
            durationSumMs: 0,
            durationMaxMs: 0,
            dbDurationSumMs: 0,
            dbQuerySum: 0,
            durations: [],
        };
        routeBuckets.set(routeKey, agg);
    }

    agg.requestCount += 1;
    if (obs.statusCode >= 500) agg.error5xxCount += 1;
    else if (obs.statusCode >= 400) agg.error4xxCount += 1;
    const statusClass = obs.statusCode >= 500 ? "5xx" : obs.statusCode >= 400 ? "4xx" : obs.statusCode >= 300 ? "3xx" : "2xx";
    const counterKey = `${method}|${namespace}|${statusClass}`;
    httpCounterTotals.set(counterKey, (httpCounterTotals.get(counterKey) ?? 0) + 1);
    if (httpCounterTotals.size > 500) {
        const firstKey = httpCounterTotals.keys().next().value;
        if (firstKey !== undefined) httpCounterTotals.delete(firstKey);
    }
    agg.durationSumMs += durationMs;
    if (durationMs > agg.durationMaxMs) agg.durationMaxMs = durationMs;
    agg.dbDurationSumMs += databaseMs;
    agg.dbQuerySum += queries;
    if (agg.durations.length < MAX_DURATION_SAMPLES_PER_ROUTE) {
        agg.durations.push(durationMs);
    }

    if (!isInternalPollingNamespace(namespace, routeTemplate)) {
        let gm = globalMinuteTraffic.get(minuteIso);
        if (!gm) {
            gm = { requests: 0, errors5xx: 0, errors4xx: 0, durations: [], sumMs: 0 };
            globalMinuteTraffic.set(minuteIso, gm);
        }
        gm.requests += 1;
        if (obs.statusCode >= 500) gm.errors5xx += 1;
        else if (obs.statusCode >= 400) gm.errors4xx += 1;
        gm.sumMs += durationMs;
        if (gm.durations.length < 1500) gm.durations.push(durationMs);

        recentObservations.push({ ts: nowMs, durationMs, statusCode: obs.statusCode, namespace });
        if (recentObservations.length > MAX_RING_OBSERVATIONS) {
            recentObservations.splice(0, recentObservations.length - MAX_RING_OBSERVATIONS);
        }
    }

    if (routeBuckets.size > 4000) {
        pruneOldBuckets(nowMs);
    }
}

export function recordDbQueryTimingSample(durationMs: number, occurredAtMs = Date.now()): void {
    const cleanDuration = Math.max(0, Number.isFinite(durationMs) ? durationMs : 0);
    if (cleanDuration >= 500) {
        dbSlowQueriesTotal += 1;
    }
    const minuteIso = toMinuteIso(occurredAtMs);
    let bucket = dbQueryMinuteDurations.get(minuteIso);
    if (!bucket) {
        bucket = { count: 0, sumMs: 0, durations: [] };
        dbQueryMinuteDurations.set(minuteIso, bucket);
    }
    bucket.count += 1;
    bucket.sumMs += cleanDuration;
    if (bucket.durations.length < 1500) {
        bucket.durations.push(cleanDuration);
    }
}

export function drainPendingRouteBuckets(nowMs = Date.now()): Array<{
    bucketMinuteIso: string;
    method: string;
    namespace: string;
    routeTemplate: string;
    requestCount: number;
    error4xxCount: number;
    error5xxCount: number;
    durationSumMs: number;
    durationMaxMs: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
    dbDurationSumMs: number;
    dbQuerySum: number;
}> {
    pruneOldBuckets(nowMs);
    const currentMinuteIso = toMinuteIso(nowMs);
    const result = [];
    for (const [key, agg] of routeBuckets.entries()) {
        const sorted = [...agg.durations].sort((a, b) => a - b);
        result.push({
            bucketMinuteIso: agg.bucketMinuteIso,
            method: agg.method,
            namespace: agg.namespace,
            routeTemplate: agg.routeTemplate,
            requestCount: agg.requestCount,
            error4xxCount: agg.error4xxCount,
            error5xxCount: agg.error5xxCount,
            durationSumMs: Number(agg.durationSumMs.toFixed(2)),
            durationMaxMs: Number(agg.durationMaxMs.toFixed(2)),
            p50Ms: percentile(sorted, 50),
            p95Ms: percentile(sorted, 95),
            p99Ms: percentile(sorted, 99),
            dbDurationSumMs: Number(agg.dbDurationSumMs.toFixed(2)),
            dbQuerySum: agg.dbQuerySum,
        });
        // Clear completed historical buckets once drained; keep active minute resetting counters safely via cumulative delta swap
        if (agg.bucketMinuteIso < currentMinuteIso) {
            routeBuckets.delete(key);
        } else {
            agg.requestCount = 0;
            agg.error4xxCount = 0;
            agg.error5xxCount = 0;
            agg.durationSumMs = 0;
            agg.durationMaxMs = 0;
            agg.dbDurationSumMs = 0;
            agg.dbQuerySum = 0;
            agg.durations = [];
        }
    }
    return result;
}

export function getLiveTrafficSummary(nowMs = Date.now()): {
    requestsPerMin: number;
    errorsPerMin: number;
    errorRatePercent: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
    last60Minutes: MinuteTrafficPoint[];
    dbQueryStats: {
        queriesLastMinute: number;
        avgQueryMs: number;
        p95QueryMs: number;
    };
} {
    pruneOldBuckets(nowMs);
    const oneMinuteAgo = nowMs - 60_000;
    const recent1m = recentObservations.filter((o) => o.ts >= oneMinuteAgo);
    const durations1m = recent1m.map((o) => o.durationMs).sort((a, b) => a - b);
    const errors1m = recent1m.filter((o) => o.statusCode >= 500).length;

    const last60Minutes: MinuteTrafficPoint[] = [];
    const currentMinFloor = Math.floor(nowMs / 60_000) * 60_000;
    for (let i = 59; i >= 0; i--) {
        const minuteIso = new Date(currentMinFloor - i * 60_000).toISOString();
        const gm = globalMinuteTraffic.get(minuteIso);
        if (!gm) {
            last60Minutes.push({
                minuteIso,
                requests: 0,
                errors5xx: 0,
                errors4xx: 0,
                p95Ms: 0,
                avgMs: 0,
            });
        } else {
            const sorted = [...gm.durations].sort((a, b) => a - b);
            last60Minutes.push({
                minuteIso,
                requests: gm.requests,
                errors5xx: gm.errors5xx,
                errors4xx: gm.errors4xx,
                p95Ms: percentile(sorted, 95),
                avgMs: gm.requests > 0 ? Number((gm.sumMs / gm.requests).toFixed(2)) : 0,
            });
        }
    }

    const thisMinIso = toMinuteIso(nowMs);
    const prevMinIso = toMinuteIso(nowMs - 60_000);
    const dbCur = dbQueryMinuteDurations.get(thisMinIso);
    const dbPrev = dbQueryMinuteDurations.get(prevMinIso);
    const combinedDurations = [...(dbCur?.durations ?? []), ...(dbPrev?.durations ?? [])].sort((a, b) => a - b);
    const totalDbQueries = (dbCur?.count ?? 0) + (dbPrev?.count ?? 0);
    const totalDbSumMs = (dbCur?.sumMs ?? 0) + (dbPrev?.sumMs ?? 0);

    return {
        requestsPerMin: recent1m.length,
        errorsPerMin: errors1m,
        errorRatePercent: recent1m.length > 0 ? Number(((errors1m / recent1m.length) * 100).toFixed(2)) : 0,
        p50Ms: percentile(durations1m, 50),
        p95Ms: percentile(durations1m, 95),
        p99Ms: percentile(durations1m, 99),
        last60Minutes,
        dbQueryStats: {
            queriesLastMinute: dbCur?.count ?? 0,
            avgQueryMs: totalDbQueries > 0 ? Number((totalDbSumMs / totalDbQueries).toFixed(2)) : 0,
            p95QueryMs: percentile(combinedDurations, 95),
        },
    };
}

export function getRuntimeInfrastructureSnapshot(): {
    processUptimeSeconds: number;
    nodeVersion: string;
    pid: number;
    cpuCount: number;
    loadAverage1m: number;
    loadAverage5m: number;
    loadAverage15m: number;
    osTotalMemoryBytes: number;
    osFreeMemoryBytes: number;
    osMemoryUsedPercent: number;
    processRssBytes: number;
    processHeapUsedBytes: number;
    processHeapTotalBytes: number;
    eventLoopLagMeanMs: number;
    eventLoopLagP99Ms: number;
    cpuUsagePercentEstimate: number;
    sampledAt: string;
} {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedPercent = totalMem > 0 ? Number((((totalMem - freeMem) / totalMem) * 100).toFixed(2)) : 0;
    const loads = os.loadavg();
    const cpuCount = Math.max(1, os.cpus().length);
    const load1m = loads[0] ?? 0;
    const cpuEstimate = Math.min(100, Number(((load1m / cpuCount) * 100).toFixed(2)));
    const mem = process.memoryUsage();
    const elMeanMs = Number((eventLoopHistogram.mean / 1_000_000).toFixed(2));
    const elP99Ms = Number((eventLoopHistogram.percentile(99) / 1_000_000).toFixed(2));

    return {
        processUptimeSeconds: Math.round(process.uptime()),
        nodeVersion: process.version,
        pid: process.pid,
        cpuCount,
        loadAverage1m: Number(load1m.toFixed(2)),
        loadAverage5m: Number((loads[1] ?? 0).toFixed(2)),
        loadAverage15m: Number((loads[2] ?? 0).toFixed(2)),
        osTotalMemoryBytes: totalMem,
        osFreeMemoryBytes: freeMem,
        osMemoryUsedPercent: usedPercent,
        processRssBytes: mem.rss,
        processHeapUsedBytes: mem.heapUsed,
        processHeapTotalBytes: mem.heapTotal,
        eventLoopLagMeanMs: Number.isFinite(elMeanMs) ? elMeanMs : 0,
        eventLoopLagP99Ms: Number.isFinite(elP99Ms) ? elP99Ms : 0,
        cpuUsagePercentEstimate: cpuEstimate,
        sampledAt: new Date(performance.timeOrigin + performance.now()).toISOString(),
    };
}

export function getPrometheusHttpCounters(): Array<{ method: string; namespace: string; statusClass: string; count: number }> {
    return [...httpCounterTotals.entries()].map(([key, count]) => {
        const [method = "GET", namespace = "root", statusClass = "2xx"] = key.split("|");
        return { method, namespace, statusClass, count };
    });
}

export function getDbSlowQueriesTotal(): number {
    return dbSlowQueriesTotal;
}

export function __resetTelemetryCollectorForTests(): void {
    routeBuckets.clear();
    globalMinuteTraffic.clear();
    dbQueryMinuteDurations.clear();
    recentObservations.splice(0, recentObservations.length);
    httpCounterTotals.clear();
    dbSlowQueriesTotal = 0;
}
