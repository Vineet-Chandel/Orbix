import type { Chart, Summary } from "../../../../shared/platformManagement/contracts";
import { AdminEChart } from "../components/AdminEChart";
import type { AnalyticsChartSpec } from "../adminPhase2Api";
import { cellText } from "./managementPresentation";

function chartSpec(chart: Chart): AnalyticsChartSpec {
    const { title, type, labels, series } = chart;
    const base = { id: title, title };
    const values = series[0]?.values ?? [];
    const scalars = (points: typeof values): number[] => points.filter((value): value is number => typeof value === "number");
    const tuples = (points: typeof values): number[][] => points.filter(Array.isArray);
    const items = scalars(values).map((value, index) => ({ name: labels[index] ?? String(index + 1), value }));
    const namedSeries = series.map(({ name, values }) => ({ name, data: scalars(values), area: type === "area" }));
    if (!series.some(({ values }) => values.length)) return { ...base, kind: "line", emptyReason: "No records for this chart." };

    switch (type) {
        case "pie":
            return { ...base, kind: "donut", items };
        case "funnel":
        case "treemap":
            return { ...base, kind: type, items };
        case "line":
        case "area":
            return { ...base, kind: "line", xAxis: labels, series: namedSeries };
        case "scatter":
            return {
                ...base,
                kind: type,
                xAxis: labels.slice(0, 1),
                yAxis: labels.slice(1, 2),
                scatterSeries: series.map(({ name, values }) => ({ name, points: tuples(values) })),
            };
        case "boxplot":
            return {
                ...base,
                kind: type,
                boxplotItems: tuples(values).filter((stats): stats is [number, number, number, number, number] => stats.length === 5)
                    .map((stats, index) => ({ stats, label: labels[index] ?? series[0]?.name ?? String(index + 1) })),
            };
        case "radar":
            return {
                ...base, kind: type, series: namedSeries,
                radarIndicators: labels.map((name, index) => ({ name, max: chart.radarMaxima?.[index] ?? 1 })),
                emptyReason: chart.radarMaxima?.length === labels.length ? undefined : "The authoritative scale is unavailable.",
            };
        case "heatmap": {
            const cells = tuples(values).filter((cell): cell is [number, number, number] => cell.length === 3);
            return { ...base, kind: type, heatmapCells: cells, xAxis: labels, yAxis: chart.rowLabels ?? [] };
        }
        case "waterfall":
            return {
                ...base, kind: type,
                waterfallSteps: scalars(values).map((value, index, points) => ({
                    label: labels[index] ?? String(index + 1),
                    value,
                    kind: index === points.length - 1 ? "total" : value < 0 ? "decrease" : "increase",
                })),
            };
        case "horizontal_bar":
            return series.length > 1 ? { ...base, kind: type, xAxis: labels, series: namedSeries } : { ...base, kind: type, items };
        default:
            return { ...base, kind: "bar", stacked: type === "stacked_bar", xAxis: labels, series: namedSeries };
    }
}

export function ManagementCharts({ summary, dark, compare }: { summary: Summary; dark: boolean; compare: boolean }) {
    return (
        <section aria-label="Management analytics" className="pm-stack">
            {summary.kpis.length > 0 && (
                <div className="pm-kpis">
                    {summary.kpis.map(({ label, value, previous }) => (
                        <article className="pm-panel pm-kpi" key={label}>
                            <h2>{label}</h2>
                            <p>{cellText(value)}</p>
                            {compare && previous != null && <small>Previous period {cellText(previous)}</small>}
                        </article>
                    ))}
                </div>
            )}
            {summary.charts.length > 0 && (
                <div className="pm-charts">
                    {summary.charts.map((chart) => <ManagementChart key={chart.title} chart={chart} dark={dark} />)}
                </div>
            )}
            {Boolean(summary.unavailable?.length) && (
                <details className="pm-panel pm-quality">
                    <summary>Metric coverage</summary>
                    <ul>{summary.unavailable?.map((gap) => <li key={gap}>{gap}</li>)}</ul>
                </details>
            )}
        </section>
    );
}

function ManagementChart({ chart, dark }: { chart: Chart; dark: boolean }) {
    return <AdminEChart spec={chartSpec(chart)} dark={dark} height={245} />;
}
