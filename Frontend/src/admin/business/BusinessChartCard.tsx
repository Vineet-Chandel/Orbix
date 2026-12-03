import { useState } from "react";
import { Table2, BarChart3 } from "lucide-react";
import type { FinanceChartBundle } from "../../../../shared/adminBusiness/contracts";
import { AdminEChart } from "../components/AdminEChart";
import type { AnalyticsChartSpec } from "../adminPhase2Api";

function toAnalyticsChartSpec(bundle: FinanceChartBundle): AnalyticsChartSpec {
    if (bundle.kind === "area") {
        return {
            id: bundle.id,
            title: bundle.title,
            subtitle: bundle.subtitle,
            kind: "line",
            unit: bundle.unit,
            stacked: bundle.stacked,
            xAxis: bundle.xAxis,
            yAxis: bundle.yAxis,
            series: (bundle.series ?? []).map((s) => ({ ...s, area: true })),
            emptyReason: bundle.emptyReason,
        };
    }
    return {
        id: bundle.id,
        title: bundle.title,
        subtitle: bundle.subtitle,
        kind: bundle.kind === "gauge" ? "donut" : bundle.kind,
        unit: bundle.unit,
        stacked: bundle.stacked,
        xAxis: bundle.xAxis,
        yAxis: bundle.yAxis,
        series: bundle.series,
        items: bundle.items,
        waterfallSteps: bundle.waterfallSteps,
        boxplotItems: bundle.boxplotItems,
        scatterSeries: bundle.scatterSeries,
        heatmapCells: bundle.heatmapCells,
        sankeyNodes: bundle.sankeyNodes,
        sankeyLinks: bundle.sankeyLinks,
        emptyReason: bundle.emptyReason,
    };
}

export function BusinessChartCard({ bundle, dark }: { bundle: FinanceChartBundle; dark: boolean }) {
    const [showGaugeTable, setShowGaugeTable] = useState(false);

    if (bundle.kind === "gauge") {
        const pctItem = bundle.items?.[0];
        const value = Math.max(0, Math.min(100, Number(pctItem?.value ?? 0)));
        const strokeColor = value >= 90 ? "#10b981" : value >= 75 ? "#f59e0b" : "#f43f5e";

        return (
            <article className="pm-panel flex flex-col justify-between gap-3">
                <div className="flex items-start justify-between gap-2">
                    <div>
                        <h3 className="text-sm font-semibold">{bundle.title}</h3>
                        {bundle.subtitle && <p className="text-xs opacity-70 mt-0.5">{bundle.subtitle}</p>}
                    </div>
                    <button
                        type="button"
                        className="pm-button"
                        onClick={() => setShowGaugeTable((v) => !v)}
                        aria-label={showGaugeTable ? "Show visual gauge" : "Show metric table"}
                    >
                        {showGaugeTable ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
                    </button>
                </div>

                {showGaugeTable ? (
                    <div className="ob-table-scroll">
                        <table className="ob-table">
                            <tbody>
                                {(bundle.items ?? []).map((it) => (
                                    <tr key={it.name}>
                                        <td>{it.name}</td>
                                        <td className="num font-semibold">{it.value}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <div className="flex flex-col items-center justify-center py-4 gap-2">
                        <svg viewBox="0 0 180 100" className="w-48 h-28" role="img" aria-label={`${bundle.title}: ${value}%`}>
                            <path
                                d="M 20 88 A 70 70 0 0 1 160 88"
                                fill="none"
                                stroke={dark ? "#27272a" : "#e2e8f0"}
                                strokeWidth="14"
                                strokeLinecap="round"
                            />
                            <path
                                d="M 20 88 A 70 70 0 0 1 160 88"
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth="14"
                                strokeLinecap="round"
                                strokeDasharray={`${Math.round((value / 100) * 220)} 220`}
                            />
                            <text
                                x="90"
                                y="82"
                                textAnchor="middle"
                                fontSize="22"
                                fontWeight="700"
                                fill={dark ? "#f4f4f5" : "#0f172a"}
                            >
                                {value}%
                            </text>
                        </svg>
                        <div className="flex gap-4 text-xs opacity-75">
                            {(bundle.items ?? []).map((it) => (
                                <span key={it.name}>
                                    {it.name}: <strong>{it.value}</strong>
                                </span>
                            ))}
                        </div>
                    </div>
                )}
            </article>
        );
    }

    return <AdminEChart spec={toAnalyticsChartSpec(bundle)} dark={dark} height={280} />;
}
