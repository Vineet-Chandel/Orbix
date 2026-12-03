import {
    getLiveTrafficSummary,
    getPrometheusHttpCounters,
    getRuntimeInfrastructureSnapshot,
} from "../adminAnalytics/telemetryCollector.js";

let ssrFailuresTotal = 0;

export function recordSsrFailure(): void {
    ssrFailuresTotal += 1;
}

export function getSsrFailuresTotal(): number {
    return ssrFailuresTotal;
}

function escapeLabel(value: string): string {
    return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "");
}

export function renderWebPrometheusMetrics(service = "orbix-web"): string {
    const svc = escapeLabel(service);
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
    lines.push(`orbix_ssr_failures_total{service="${svc}"} ${ssrFailuresTotal}`);

    return lines.join("\n") + "\n";
}
