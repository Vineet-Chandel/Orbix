import type { LiveActivityEventDTO } from "../../../../shared/adminAnalytics/contracts.js";
import { query } from "../../database/client.js";
import { publishLiveEvent, recordAnalyticsEvent } from "./analyticsEventService.js";
import { recordDependencySnapshotCycle } from "./dependencyHealthService.js";
import { drainPendingRouteBuckets } from "./telemetryCollector.js";

let flushTimer: NodeJS.Timeout | null = null;
let rollupTimer: NodeJS.Timeout | null = null;
let healthProbeTimer: NodeJS.Timeout | null = null;
let runningCycle = false;

async function updateWatermark(
    pipelineName: string,
    opts: { lastSequenceId?: number | undefined; status: string; lagSeconds?: number | undefined; error?: string | null | undefined },
): Promise<void> {
    try {
        await query(
            `INSERT INTO orbix_analytics.analytics_watermarks (pipeline_name, last_sequence_id, last_bucket_at, lag_seconds, status, last_error, updated_at)
             VALUES ($1, COALESCE($2, 0), NOW(), COALESCE($3, 0), $4, $5, NOW())
             ON CONFLICT (pipeline_name) DO UPDATE SET
                last_sequence_id = CASE WHEN $2 IS NOT NULL THEN GREATEST(orbix_analytics.analytics_watermarks.last_sequence_id, $2) ELSE orbix_analytics.analytics_watermarks.last_sequence_id END,
                last_bucket_at = NOW(),
                lag_seconds = COALESCE($3, 0),
                status = $4,
                last_error = $5,
                updated_at = NOW()`,
            [
                pipelineName,
                opts.lastSequenceId ?? null,
                opts.lagSeconds ?? 0,
                opts.status,
                opts.error ? String(opts.error).slice(0, 240) : null,
            ],
        );
    } catch {
        // Non-blocking
    }
}

export async function flushApiLatencyHistograms(): Promise<number> {
    const buckets = drainPendingRouteBuckets();
    if (buckets.length === 0) {
        await updateWatermark("api_histogram_flush", { status: "healthy", lagSeconds: 0, error: null });
        return 0;
    }

    try {
        for (const b of buckets) {
            await query(
                `INSERT INTO orbix_analytics.api_latency_histograms (
                    bucket_minute, method, namespace, route_template,
                    request_count, error_4xx_count, error_5xx_count,
                    duration_sum_ms, duration_max_ms, p50_ms, p95_ms, p99_ms,
                    db_duration_sum_ms, db_query_sum, updated_at
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW())
                ON CONFLICT (bucket_minute, method, namespace, route_template) DO UPDATE SET
                    request_count = orbix_analytics.api_latency_histograms.request_count + EXCLUDED.request_count,
                    error_4xx_count = orbix_analytics.api_latency_histograms.error_4xx_count + EXCLUDED.error_4xx_count,
                    error_5xx_count = orbix_analytics.api_latency_histograms.error_5xx_count + EXCLUDED.error_5xx_count,
                    duration_sum_ms = orbix_analytics.api_latency_histograms.duration_sum_ms + EXCLUDED.duration_sum_ms,
                    duration_max_ms = GREATEST(orbix_analytics.api_latency_histograms.duration_max_ms, EXCLUDED.duration_max_ms),
                    p50_ms = GREATEST(orbix_analytics.api_latency_histograms.p50_ms, EXCLUDED.p50_ms),
                    p95_ms = GREATEST(orbix_analytics.api_latency_histograms.p95_ms, EXCLUDED.p95_ms),
                    p99_ms = GREATEST(orbix_analytics.api_latency_histograms.p99_ms, EXCLUDED.p99_ms),
                    db_duration_sum_ms = orbix_analytics.api_latency_histograms.db_duration_sum_ms + EXCLUDED.db_duration_sum_ms,
                    db_query_sum = orbix_analytics.api_latency_histograms.db_query_sum + EXCLUDED.db_query_sum,
                    updated_at = NOW()`,
                [
                    b.bucketMinuteIso,
                    b.method,
                    b.namespace,
                    b.routeTemplate,
                    b.requestCount,
                    b.error4xxCount,
                    b.error5xxCount,
                    b.durationSumMs,
                    b.durationMaxMs,
                    b.p50Ms,
                    b.p95Ms,
                    b.p99Ms,
                    b.dbDurationSumMs,
                    b.dbQuerySum,
                ],
            );
        }
        await updateWatermark("api_histogram_flush", { status: "healthy", lagSeconds: 0, error: null });
        return buckets.length;
    } catch (err) {
        await updateWatermark("api_histogram_flush", {
            status: "error",
            error: err instanceof Error ? err.message : "flush_failed",
        });
        return 0;
    }
}

export async function dispatchPendingEventOutbox(): Promise<number> {
    try {
        const res = await query(
            `UPDATE orbix_analytics.event_outbox
             SET status = 'processing', attempts = attempts + 1
             WHERE id IN (
                 SELECT id FROM orbix_analytics.event_outbox
                 WHERE status = 'pending' AND next_attempt_at <= NOW()
                 ORDER BY created_at ASC
                 LIMIT 50
                 FOR UPDATE SKIP LOCKED
             )
             RETURNING id, payload`,
        );

        for (const row of res.rows) {
            try {
                const dto = row.payload as LiveActivityEventDTO;
                publishLiveEvent(dto);
                await query(
                    `UPDATE orbix_analytics.event_outbox SET status = 'processed', processed_at = NOW() WHERE id = $1`,
                    [row.id],
                );
            } catch (err) {
                await query(
                    `UPDATE orbix_analytics.event_outbox
                     SET status = CASE WHEN attempts >= 5 THEN 'dead_letter' ELSE 'pending' END,
                         next_attempt_at = NOW() + INTERVAL '30 seconds',
                         last_error = $2
                     WHERE id = $1`,
                    [row.id, err instanceof Error ? err.message.slice(0, 200) : "dispatch_error"],
                );
            }
        }
        return res.rowCount ?? 0;
    } catch {
        return 0;
    }
}

export async function runIncrementalEventRollups(): Promise<{ processedEvents: number }> {
    if (runningCycle) return { processedEvents: 0 };
    runningCycle = true;
    const started = performance.now();

    try {
        const wmRes = await query(
            `SELECT last_sequence_id FROM orbix_analytics.analytics_watermarks WHERE pipeline_name = 'hourly_event_rollup'`,
        );
        const lastSeq = Number(wmRes.rows[0]?.last_sequence_id ?? 0);

        const eventsRes = await query(
            `SELECT sequence_id, event_name, category, severity, occurred_at
             FROM orbix_analytics.analytics_events
             WHERE sequence_id > $1
             ORDER BY sequence_id ASC
             LIMIT 2000`,
            [lastSeq],
        );

        if (eventsRes.rows.length === 0) {
            await updateWatermark("hourly_event_rollup", { status: "healthy", lagSeconds: 0, error: null });
            await updateWatermark("daily_event_rollup", { status: "healthy", lagSeconds: 0, error: null });
            return { processedEvents: 0 };
        }

        const hourlyCounts = new Map<string, { bucket: string; metric: string; dimKey: string; dimVal: string; count: number }>();
        const dailyCounts = new Map<string, { date: string; metric: string; dimKey: string; dimVal: string; count: number }>();
        let maxSeq = lastSeq;

        for (const ev of eventsRes.rows) {
            const seq = Number(ev.sequence_id);
            if (seq > maxSeq) maxSeq = seq;
            const occurred = new Date(ev.occurred_at);
            const hourIso = new Date(Math.floor(occurred.getTime() / 3_600_000) * 3_600_000).toISOString();
            const dayIso = occurred.toISOString().slice(0, 10);

            const hKey1 = `${hourIso}|event_count|event_name|${ev.event_name}`;
            const existingH1 = hourlyCounts.get(hKey1);
            if (existingH1) existingH1.count += 1;
            else hourlyCounts.set(hKey1, { bucket: hourIso, metric: "event_count", dimKey: "event_name", dimVal: ev.event_name, count: 1 });

            const hKey2 = `${hourIso}|category_count|category|${ev.category}`;
            const existingH2 = hourlyCounts.get(hKey2);
            if (existingH2) existingH2.count += 1;
            else hourlyCounts.set(hKey2, { bucket: hourIso, metric: "category_count", dimKey: "category", dimVal: ev.category, count: 1 });

            const dKey1 = `${dayIso}|event_count|event_name|${ev.event_name}`;
            const existingD1 = dailyCounts.get(dKey1);
            if (existingD1) existingD1.count += 1;
            else dailyCounts.set(dKey1, { date: dayIso, metric: "event_count", dimKey: "event_name", dimVal: ev.event_name, count: 1 });
        }

        for (const h of hourlyCounts.values()) {
            await query(
                `INSERT INTO orbix_analytics.rollup_hourly (bucket_start, metric_key, dimension_key, dimension_value, metric_value, sample_count, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $5, NOW())
                 ON CONFLICT (bucket_start, metric_key, dimension_key, dimension_value) DO UPDATE SET
                    metric_value = orbix_analytics.rollup_hourly.metric_value + EXCLUDED.metric_value,
                    sample_count = orbix_analytics.rollup_hourly.sample_count + EXCLUDED.sample_count,
                    updated_at = NOW()`,
                [h.bucket, h.metric, h.dimKey, h.dimVal, h.count],
            );
        }

        for (const d of dailyCounts.values()) {
            await query(
                `INSERT INTO orbix_analytics.rollup_daily (bucket_date, metric_key, dimension_key, dimension_value, metric_value, sample_count, updated_at)
                 VALUES ($1::date, $2, $3, $4, $5, $5, NOW())
                 ON CONFLICT (bucket_date, metric_key, dimension_key, dimension_value) DO UPDATE SET
                    metric_value = orbix_analytics.rollup_daily.metric_value + EXCLUDED.metric_value,
                    sample_count = orbix_analytics.rollup_daily.sample_count + EXCLUDED.sample_count,
                    updated_at = NOW()`,
                [d.date, d.metric, d.dimKey, d.dimVal, d.count],
            );
        }

        await updateWatermark("hourly_event_rollup", { lastSequenceId: maxSeq, status: "healthy", lagSeconds: 0, error: null });
        await updateWatermark("daily_event_rollup", { lastSequenceId: maxSeq, status: "healthy", lagSeconds: 0, error: null });

        const durationMs = Math.round(performance.now() - started);
        const meaningfulEvents = eventsRes.rows.filter((ev: any) => ev.event_name !== "job.rollup.completed").length;
        if (meaningfulEvents > 0) {
            void recordAnalyticsEvent({
                eventName: "job.rollup.completed",
                subtitle: `${meaningfulEvents} telemetry events aggregated in ${durationMs} ms`,
                source: "worker",
                durationMs,
                metadata: { eventsProcessed: meaningfulEvents, durationMs },
            });
        }
        return { processedEvents: meaningfulEvents };
    } catch (err) {
        await updateWatermark("hourly_event_rollup", {
            status: "error",
            error: err instanceof Error ? err.message : "rollup_failed",
        });
        return { processedEvents: 0 };
    } finally {
        runningCycle = false;
    }
}

export async function pruneExpiredRawTelemetry(): Promise<void> {
    try {
        await query(`DELETE FROM orbix_analytics.analytics_events WHERE occurred_at < NOW() - INTERVAL '90 days'`);
        await query(`DELETE FROM orbix_analytics.rum_vitals WHERE occurred_at < NOW() - INTERVAL '90 days'`);
        await query(`DELETE FROM orbix_analytics.api_latency_histograms WHERE bucket_minute < NOW() - INTERVAL '90 days'`);
        await query(`DELETE FROM orbix_analytics.dependency_health_snapshots WHERE checked_at < NOW() - INTERVAL '90 days'`);
        await query(`DELETE FROM orbix_analytics.event_outbox WHERE status = 'processed' AND processed_at < NOW() - INTERVAL '14 days'`);
        await updateWatermark("retention_pruner", { status: "healthy", lagSeconds: 0, error: null });
    } catch (err) {
        await updateWatermark("retention_pruner", {
            status: "error",
            error: err instanceof Error ? err.message : "prune_failed",
        });
    }
}

export function startAdminAnalyticsWorker(): void {
    if (process.env.NODE_ENV === "test") return;

    flushTimer = setInterval(() => {
        void flushApiLatencyHistograms();
        void dispatchPendingEventOutbox();
    }, 15_000);
    flushTimer.unref();

    rollupTimer = setInterval(() => {
        void runIncrementalEventRollups();
    }, 60_000);
    rollupTimer.unref();

    healthProbeTimer = setInterval(() => {
        void (async () => {
            await recordDependencySnapshotCycle();
            await updateWatermark("dependency_health_probe", { status: "healthy", lagSeconds: 0, error: null });
            await pruneExpiredRawTelemetry();
        })();
    }, 60_000);
    healthProbeTimer.unref();

    // Seed initial health probe snapshot shortly after startup
    setTimeout(() => {
        void recordDependencySnapshotCycle();
    }, 3_000).unref();
}

export async function stopAdminAnalyticsWorker(): Promise<void> {
    if (flushTimer) {
        clearInterval(flushTimer);
        flushTimer = null;
    }
    if (rollupTimer) {
        clearInterval(rollupTimer);
        rollupTimer = null;
    }
    if (healthProbeTimer) {
        clearInterval(healthProbeTimer);
        healthProbeTimer = null;
    }
    await flushApiLatencyHistograms();
}
