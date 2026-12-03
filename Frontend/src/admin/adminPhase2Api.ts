import {
    clearInMemoryAdminCsrf,
    ensureAdminCsrfToken,
    AdminApiRequestError,
} from "./adminAuthApi";
import type {
    AdminTimezone,
    AnalyticsQueryWindow,
    AnalyticsSectionSlug,
    AttentionItemDTO,
    DateRangePreset,
    DependencyHealthDTO,
    HealthState,
    KpiCardDTO,
    LiveActivityEventDTO,
    LiveSummaryDTO,
    MetricStatus,
    MetricUnit,
} from "../../../shared/adminAnalytics/contracts";
import type { DomainCoverageEntry } from "../../../shared/adminAnalytics/coverageMatrix";
import type { MetricDefinition } from "../../../shared/adminAnalytics/metricRegistry";

const API_BASE = (((import.meta as { env?: { VITE_API_BASE_URL?: string } }).env?.VITE_API_BASE_URL) || "/api").replace(/\/$/, "");
const REQUEST_TIMEOUT_MS = 18_000;

export interface AnalyticsFilterQuery {
    range: DateRangePreset;
    from?: string;
    to?: string;
    compare: boolean;
    timezone: AdminTimezone;
}

export interface AnalyticsChartSeries {
    name: string;
    data: Array<number | null>;
    color?: string;
    area?: boolean;
}

export interface AnalyticsChartSpec {
    id: string;
    title: string;
    subtitle?: string;
    kind:
        | "line"
        | "bar"
        | "horizontal_bar"
        | "donut"
        | "radar"
        | "heatmap"
        | "funnel"
        | "sankey"
        | "waterfall"
        | "boxplot"
        | "scatter"
        | "treemap";
    unit?: MetricUnit;
    stacked?: boolean;
    scatterSeries?: Array<{ name: string; points: number[][] }>;
    xAxis?: string[];
    yAxis?: string[];
    series?: AnalyticsChartSeries[];
    items?: Array<{ name: string; value: number; category?: string }>;
    radarIndicators?: Array<{ name: string; max: number }>;
    heatmapCells?: Array<[number, number, number | null]>;
    sankeyNodes?: Array<{ name: string }>;
    sankeyLinks?: Array<{ source: string; target: string; value: number }>;
    waterfallSteps?: Array<{ label: string; value: number; kind: "increase" | "decrease" | "total" | "unavailable" }>;
    boxplotItems?: Array<{ label: string; stats: [number, number, number, number, number] }>;
    emptyReason?: string;
}

export interface AnalyticsTableSpec {
    id: string;
    title: string;
    columns: Array<{ key: string; label: string; align?: "left" | "right" }>;
    rows: Array<Record<string, string | number | boolean | null>>;
    emptyMessage?: string;
}

export interface DomainAnalyticsPayload {
    section: AnalyticsSectionSlug;
    title: string;
    summary: string;
    status: MetricStatus;
    statusNote: string;
    authoritativeSources: readonly string[];
    generatedAt: string;
    window: AnalyticsQueryWindow;
    kpis: KpiCardDTO[];
    charts: AnalyticsChartSpec[];
    tables: AnalyticsTableSpec[];
    gapsAndCaveats: string[];
}

export interface DashboardOverviewDTO {
    generatedAt: string;
    window: AnalyticsQueryWindow;
    overallStatus: HealthState;
    kpis: KpiCardDTO[];
    growthTimeseries: Array<{
        bucket: string;
        newAccounts: number;
        activeUsers: number;
        revenuePaise: number;
        orders: number;
    }>;
    accountDistribution: Array<{ id: string; label: string; count: number }>;
    featureEngagement: Array<{ id: string; label: string; users: number; adoptionPercent: number }>;
    orbixScoreSummary: { scoredUsers: number; meanScore: number; topScore: number; version: string };
    infrastructure: {
        cpuUsagePercent: number;
        memoryUsedPercent: number;
        diskUsedPercent: number | null;
        redisHitRatePercent: number | null;
        apiP95Ms: number;
        httpErrorRatePercent: number;
        uptime30dPercent: number | null;
        uptimeStatus: MetricStatus;
        uptimeHistoryDays: number;
    };
}

export interface DashboardHealthDTO {
    checkedAt: string;
    overallState: HealthState;
    dependencies: DependencyHealthDTO[];
    runtime: {
        processUptimeSeconds: number;
        nodeVersion: string;
        pid: number;
        cpuCount: number;
        loadAverage1m: number;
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
    };
    traffic: {
        requestsPerMin: number;
        errorsPerMin: number;
        errorRatePercent: number;
        p50Ms: number;
        p95Ms: number;
        p99Ms: number;
        last60Minutes: Array<{
            minuteIso: string;
            requests: number;
            errors5xx: number;
            errors4xx: number;
            p95Ms: number;
            avgMs: number;
        }>;
        dbQueryStats: {
            queriesLastMinute: number;
            avgQueryMs: number;
            p95QueryMs: number;
        };
    };
    recentNonOperationalSnapshots: Array<{
        dependency_id: string;
        state: string;
        latency_ms: number | null;
        summary: string;
        checked_at: string;
    }>;
}

export interface FunnelsDTO {
    generatedAt: string;
    window: AnalyticsQueryWindow;
    funnels: Array<{
        id: string;
        title: string;
        steps: Array<{
            step: string;
            count: number;
            overallConversionPct: number;
            stepConversionPct: number;
        }>;
    }>;
}

export interface PathsDTO {
    generatedAt: string;
    window: AnalyticsQueryWindow;
    hasRumPaths: boolean;
    nodes: Array<{ name: string }>;
    links: Array<{ source: string; target: string; value: number }>;
    note: string;
}

export interface AnomaliesDTO {
    generatedAt: string;
    window: AnalyticsQueryWindow;
    baseline: { daysObserved: number; meanDaily5xx: number; stdDev5xx: number };
    dailyAnomalies: Array<{
        day: string;
        requests: number;
        errors5xx: number;
        avgP95Ms: number;
        zScore5xx: number;
        isAnomaly: boolean;
    }>;
    recentAlerts: Array<{
        sequence_id: number;
        event_name: string;
        category: string;
        severity: string;
        title: string;
        subtitle: string;
        occurred_at: string;
    }>;
}

function buildQueryParams(filters: AnalyticsFilterQuery): string {
    const qs = new URLSearchParams();
    qs.set("range", filters.range);
    qs.set("timezone", filters.timezone);
    qs.set("compare", String(filters.compare));
    if (filters.range === "custom" && filters.from && filters.to) {
        qs.set("from", filters.from);
        qs.set("to", filters.to);
    }
    return qs.toString();
}

async function fetchAdminJson<T>(path: string, externalSignal?: AbortSignal): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("Request timeout")), REQUEST_TIMEOUT_MS);
    const onExternalAbort = () => controller.abort(externalSignal?.reason);
    if (externalSignal) {
        if (externalSignal.aborted) {
            clearTimeout(timer);
            controller.abort(externalSignal.reason);
        } else {
            externalSignal.addEventListener("abort", onExternalAbort, { once: true });
        }
    }

    try {
        const res = await fetch(`${API_BASE}${path}`, {
            method: "GET",
            credentials: "include",
            cache: "no-store",
            headers: { Accept: "application/json" },
            signal: controller.signal,
        });

        const body = await res.json().catch(() => null) as { success?: boolean; data?: T; message?: string; code?: string } | null;
        if (!res.ok || !body?.success) {
            if (res.status === 401) {
                clearInMemoryAdminCsrf();
            }
            throw new AdminApiRequestError(
                body?.message || "Unable to load administrative analytics.",
                res.status,
                body?.code || "REQUEST_FAILED",
            );
        }
        return body.data as T;
    } finally {
        clearTimeout(timer);
        if (externalSignal) {
            externalSignal.removeEventListener("abort", onExternalAbort);
        }
    }
}

export async function fetchDashboardOverview(filters: AnalyticsFilterQuery, signal?: AbortSignal): Promise<DashboardOverviewDTO> {
    return fetchAdminJson<DashboardOverviewDTO>(`/admin/dashboard/overview?${buildQueryParams(filters)}`, signal);
}

export async function fetchDashboardHealth(signal?: AbortSignal): Promise<DashboardHealthDTO> {
    return fetchAdminJson<DashboardHealthDTO>("/admin/dashboard/health", signal);
}

export async function fetchDashboardAttention(signal?: AbortSignal): Promise<{ generatedAt: string; items: AttentionItemDTO[] }> {
    return fetchAdminJson<{ generatedAt: string; items: AttentionItemDTO[] }>("/admin/dashboard/attention", signal);
}

export async function fetchLiveSummary(signal?: AbortSignal): Promise<LiveSummaryDTO> {
    return fetchAdminJson<LiveSummaryDTO>("/admin/live/summary", signal);
}

export async function fetchLiveEvents(
    params: { limit?: number; afterSequenceId?: number; category?: string; severity?: string; search?: string },
    signal?: AbortSignal,
): Promise<{ events: LiveActivityEventDTO[] }> {
    const qs = new URLSearchParams();
    if (params.limit) qs.set("limit", String(params.limit));
    if (params.afterSequenceId) qs.set("afterSequenceId", String(params.afterSequenceId));
    if (params.category && params.category !== "all") qs.set("category", params.category);
    if (params.severity && params.severity !== "all") qs.set("severity", params.severity);
    if (params.search && params.search.trim()) qs.set("search", params.search.trim());
    return fetchAdminJson<{ events: LiveActivityEventDTO[] }>(`/admin/live/events?${qs.toString()}`, signal);
}

export function buildLiveStreamUrl(params: { category?: string; severity?: string; afterSequenceId?: number }): string {
    const qs = new URLSearchParams();
    if (params.category && params.category !== "all") qs.set("category", params.category);
    if (params.severity && params.severity !== "all") qs.set("severity", params.severity);
    if (params.afterSequenceId) qs.set("afterSequenceId", String(params.afterSequenceId));
    const queryStr = qs.toString();
    return `${API_BASE}/admin/live/stream${queryStr ? `?${queryStr}` : ""}`;
}

export async function fetchAnalyticsCatalog(signal?: AbortSignal): Promise<{
    coverageMatrix: DomainCoverageEntry[];
    metricDictionaryVersion: string;
    metrics: MetricDefinition[];
}> {
    return fetchAdminJson("/admin/analytics/catalog", signal);
}

export async function fetchDomainAnalytics(
    section: AnalyticsSectionSlug,
    filters: AnalyticsFilterQuery,
    signal?: AbortSignal,
): Promise<DomainAnalyticsPayload> {
    return fetchAdminJson<DomainAnalyticsPayload>(`/admin/analytics/${section}/overview?${buildQueryParams(filters)}`, signal);
}

export async function fetchFunnelsAnalysis(filters: AnalyticsFilterQuery, signal?: AbortSignal): Promise<FunnelsDTO> {
    return fetchAdminJson<FunnelsDTO>(`/admin/analytics/funnels?${buildQueryParams(filters)}`, signal);
}

export async function fetchPathsAnalysis(filters: AnalyticsFilterQuery, signal?: AbortSignal): Promise<PathsDTO> {
    return fetchAdminJson<PathsDTO>(`/admin/analytics/paths?${buildQueryParams(filters)}`, signal);
}

export async function fetchAnomaliesAnalysis(filters: AnalyticsFilterQuery, signal?: AbortSignal): Promise<AnomaliesDTO> {
    return fetchAdminJson<AnomaliesDTO>(`/admin/analytics/anomalies?${buildQueryParams(filters)}`, signal);
}

export async function downloadAnalyticsExport(
    section: AnalyticsSectionSlug,
    format: "csv" | "json",
    filters: AnalyticsFilterQuery,
): Promise<void> {
    const csrf = await ensureAdminCsrfToken(false);
    const res = await fetch(`${API_BASE}/admin/analytics/export?${buildQueryParams(filters)}`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: {
            "Content-Type": "application/json",
            "x-admin-csrf-token": csrf,
        },
        body: JSON.stringify({ section, format }),
    });

    if (!res.ok) {
        const errBody = await res.json().catch(() => null) as { message?: string } | null;
        throw new AdminApiRequestError(errBody?.message || "Export failed.", res.status);
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `orbix-analytics-${section}-${filters.range}.${format}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
