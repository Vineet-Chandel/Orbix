import type {
    AnalyticsQueryWindow,
    AnalyticsSectionSlug,
    KpiCardDTO,
    MetricStatus,
    MetricUnit,
} from "../../../../shared/adminAnalytics/contracts.js";
import { computePeriodDelta, formatMetricValue } from "../../../../shared/adminAnalytics/contracts.js";

export type AnalyticsChartKind =
    | "line"
    | "bar"
    | "horizontal_bar"
    | "donut"
    | "radar"
    | "heatmap"
    | "funnel"
    | "sankey"
    | "waterfall"
    | "boxplot";

export interface AnalyticsChartSeries {
    name: string;
    data: Array<number | null>;
    color?: string | undefined;
    area?: boolean | undefined;
}

export interface AnalyticsChartSpec {
    id: string;
    title: string;
    subtitle?: string | undefined;
    kind: AnalyticsChartKind;
    unit?: MetricUnit | undefined;
    xAxis?: string[] | undefined;
    yAxis?: string[] | undefined;
    series?: AnalyticsChartSeries[] | undefined;
    items?: Array<{ name: string; value: number; category?: string | undefined }> | undefined;
    radarIndicators?: Array<{ name: string; max: number }> | undefined;
    heatmapCells?: Array<[number, number, number | null]> | undefined;
    sankeyNodes?: Array<{ name: string }> | undefined;
    sankeyLinks?: Array<{ source: string; target: string; value: number }> | undefined;
    waterfallSteps?: Array<{ label: string; value: number; kind: "increase" | "decrease" | "total" | "unavailable" }> | undefined;
    boxplotItems?: Array<{ label: string; stats: [number, number, number, number, number] }> | undefined;
    emptyReason?: string | undefined;
}

export interface AnalyticsTableSpec {
    id: string;
    title: string;
    columns: Array<{ key: string; label: string; align?: "left" | "right" | undefined }>;
    rows: Array<Record<string, string | number | boolean | null>>;
    emptyMessage?: string | undefined;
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

export function buildKpi(params: {
    id: string;
    metricId: string;
    label: string;
    current: number | null;
    previous?: number | null;
    unit: MetricUnit;
    status?: MetricStatus;
    footnote?: string;
    higherIsBetter?: boolean;
}): KpiCardDTO {
    return {
        id: params.id,
        metricId: params.metricId,
        label: params.label,
        value: params.current,
        formattedValue: formatMetricValue(params.current, params.unit),
        unit: params.unit,
        status: params.status ?? "implemented_and_verified",
        delta: computePeriodDelta(params.current, params.previous ?? null),
        ...(params.footnote ? { footnote: params.footnote } : {}),
        ...(params.higherIsBetter !== undefined ? { higherIsBetter: params.higherIsBetter } : {}),
    };
}
