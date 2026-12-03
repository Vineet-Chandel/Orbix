import assert from "node:assert/strict";
import { after, afterEach, test } from "node:test";
import { pool } from "../../database/client.js";
import redis from "../../redis/client.js";
import {
    __resetTelemetryCollectorForTests,
    recordDbQueryTimingSample,
    recordHttpObservation,
} from "../adminAnalytics/telemetryCollector.js";
import { renderPrometheusMetrics } from "./prometheusMetrics.js";
import { recordSsrFailure, renderWebPrometheusMetrics } from "./webMetrics.js";

afterEach(() => {
    __resetTelemetryCollectorForTests();
});

after(async () => {
    redis.disconnect();
    await pool.end().catch(() => {});
});

test("renderWebPrometheusMetrics exposes process, HTTP, and SSR failure series with safe escaping", () => {
    recordHttpObservation({
        method: "GET",
        namespace: "public_pages",
        routeTemplate: "/events",
        statusCode: 200,
        durationMs: 18,
        databaseMs: 2,
        queries: 1,
    });
    recordHttpObservation({
        method: "GET",
        namespace: "public_pages",
        routeTemplate: "/events/broken",
        statusCode: 500,
        durationMs: 42,
        databaseMs: 0,
        queries: 0,
    });
    recordSsrFailure();

    const text = renderWebPrometheusMetrics('orbix-web"quoted');

    assert.match(text, /orbix_process_uptime_seconds\{service="orbix-web\\"quoted"\} \d+/);
    assert.match(text, /orbix_process_resident_memory_bytes\{service="orbix-web\\"quoted"\} \d+/);
    assert.match(text, /orbix_http_requests_total\{service="orbix-web\\"quoted",method="GET",namespace="public_pages",status_class="2xx"\} 1/);
    assert.match(text, /orbix_http_requests_total\{service="orbix-web\\"quoted",method="GET",namespace="public_pages",status_class="5xx"\} 1/);
    assert.match(text, /orbix_ssr_failures_total\{service="orbix-web\\"quoted"\} [1-9]\d*/);
});

test("renderPrometheusMetrics emits core backend HTTP and slow SQL metrics without requiring live DB probes", async () => {
    recordHttpObservation({
        method: "POST",
        namespace: "admin",
        routeTemplate: "/api/admin/auth/login",
        statusCode: 200,
        durationMs: 25,
        databaseMs: 5,
        queries: 1,
    });
    recordDbQueryTimingSample(650);

    const text = await renderPrometheusMetrics({
        service: "orbix-backend",
        includeDbProbes: false,
    });

    assert.match(text, /orbix_http_requests_total\{service="orbix-backend",method="POST",namespace="admin",status_class="2xx"\} 1/);
    assert.match(text, /orbix_db_queries_last_minute\{service="orbix-backend"\} 1/);
    assert.match(text, /orbix_db_slow_queries_total\{service="orbix-backend"\} [1-9]\d*/);
    assert.doesNotMatch(text, /DATABASE_URL|JWT_SECRET|password/i);
});
