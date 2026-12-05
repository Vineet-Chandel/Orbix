import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Table2, BarChart3 } from "lucide-react";
import { formatMetricValue } from "../../../../shared/adminAnalytics/contracts";
import type { AnalyticsChartSpec } from "../adminPhase2Api";

const PALETTE = ["#60a5fa", "#34d399", "#f59e0b", "#a78bfa", "#f472b6", "#38bdf8", "#fb7185"];

function buildChartOption(spec: AnalyticsChartSpec, dark: boolean, reducedMotion: boolean) {
    const textColor = dark ? "#a1a1aa" : "#475569";
    const titleColor = dark ? "#f4f4f5" : "#0f172a";
    const splitLineColor = dark ? "rgba(255,255,255,0.07)" : "rgba(15,23,42,0.08)";
    const tooltipBg = dark ? "#18181b" : "#ffffff";
    const tooltipBorder = dark ? "#27272a" : "#e2e8f0";

    const baseTooltip = {
        trigger: ["donut", "funnel", "sankey", "scatter", "treemap"].includes(spec.kind) ? "item" : "axis",
        renderMode: "richText",
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        textStyle: { color: titleColor, fontSize: 12 },
    };

    const animProps = reducedMotion ? { animation: false } : { animationDuration: 350 };

    if (spec.kind === "line") {
        return {
            ...animProps,
            color: PALETTE,
            tooltip: baseTooltip,
            legend: { bottom: 0, textStyle: { color: textColor, fontSize: 11 } },
            grid: { left: 48, right: 20, top: 20, bottom: 40 },
            xAxis: {
                type: "category",
                data: spec.xAxis || [],
                axisLabel: { color: textColor, fontSize: 10 },
                axisLine: { lineStyle: { color: splitLineColor } },
            },
            yAxis: {
                type: "value",
                axisLabel: { color: textColor, fontSize: 10 },
                splitLine: { lineStyle: { color: splitLineColor } },
            },
            series: (spec.series || []).map((s, idx) => ({
                name: s.name,
                type: "line",
                smooth: 0.25,
                showSymbol: (spec.xAxis?.length || 0) <= 35,
                data: s.data,
                itemStyle: { color: s.color || PALETTE[idx % PALETTE.length] },
                ...(s.area ? { areaStyle: { opacity: 0.14 } } : {}),
            })),
        };
    }

    if (spec.kind === "bar") {
        return {
            ...animProps,
            color: PALETTE,
            tooltip: baseTooltip,
            legend: (spec.series?.length || 0) > 1 ? { bottom: 0, textStyle: { color: textColor, fontSize: 11 } } : undefined,
            grid: { left: 48, right: 16, top: 20, bottom: (spec.series?.length || 0) > 1 ? 42 : 28 },
            xAxis: {
                type: "category",
                data: spec.xAxis || [],
                axisLabel: { color: textColor, fontSize: 10, rotate: (spec.xAxis?.length || 0) > 8 ? 20 : 0 },
                axisLine: { lineStyle: { color: splitLineColor } },
            },
            yAxis: {
                type: "value",
                axisLabel: { color: textColor, fontSize: 10 },
                splitLine: { lineStyle: { color: splitLineColor } },
            },
            series: (spec.series || []).map((s, idx) => ({
                name: s.name,
                type: "bar",
                stack: spec.stacked ? "total" : undefined,
                barMaxWidth: 32,
                itemStyle: { borderRadius: [4, 4, 0, 0], color: s.color || PALETTE[idx % PALETTE.length] },
                data: s.data,
            })),
        };
    }

    if (spec.kind === "horizontal_bar") {
        const items = [...(spec.items || [])].reverse();
        const grouped = Boolean(spec.xAxis?.length && spec.series?.length);
        const labels = grouped ? [...spec.xAxis!].reverse() : items.map((item) => item.name);
        return {
            ...animProps,
            color: PALETTE,
            tooltip: baseTooltip,
            legend: grouped ? { bottom: 0, textStyle: { color: textColor, fontSize: 11 } } : undefined,
            grid: { left: 130, right: 24, top: 12, bottom: grouped ? 44 : 24 },
            xAxis: {
                type: "value",
                axisLabel: { color: textColor, fontSize: 10 },
                splitLine: { lineStyle: { color: splitLineColor } },
            },
            yAxis: {
                type: "category",
                data: labels,
                axisLabel: { color: textColor, fontSize: 11, width: 115, overflow: "truncate" },
            },
            series: (grouped ? spec.series! : [{ name: spec.title, data: items.map((item) => item.value) }])
                .map(({ name, data, color }, index) => ({
                    name,
                    type: "bar",
                    barMaxWidth: 20,
                    itemStyle: { borderRadius: [0, 4, 4, 0], color: color || PALETTE[index % PALETTE.length] },
                    data: grouped ? [...data].reverse() : data,
                })),
        };
    }

    if (spec.kind === "donut") {
        return {
            ...animProps,
            color: PALETTE,
            tooltip: baseTooltip,
            legend: { bottom: 0, textStyle: { color: textColor, fontSize: 11 } },
            series: [
                {
                    type: "pie",
                    radius: ["50%", "74%"],
                    center: ["50%", "44%"],
                    label: { show: false },
                    itemStyle: { borderRadius: 4, borderColor: dark ? "#111114" : "#ffffff", borderWidth: 2 },
                    data: (spec.items || []).map((i) => ({ name: i.name, value: i.value })),
                },
            ],
        };
    }

    if (spec.kind === "radar") {
        return {
            ...animProps,
            color: PALETTE,
            tooltip: { trigger: "item", backgroundColor: tooltipBg, borderColor: tooltipBorder, textStyle: { color: titleColor } },
            radar: {
                indicator: spec.radarIndicators || [],
                axisName: { color: textColor, fontSize: 10 },
                splitLine: { lineStyle: { color: splitLineColor } },
                splitArea: { show: false },
            },
            series: [
                {
                    type: "radar",
                    data: (spec.series || []).map((s) => ({
                        name: s.name,
                        value: s.data.map((v) => v ?? 0),
                        areaStyle: { opacity: 0.18 },
                    })),
                },
            ],
        };
    }

    if (spec.kind === "heatmap") {
        const cleanData = (spec.heatmapCells || [])
            .filter(([, , val]) => val !== null)
            .map(([x, y, val]) => [x, y, val]);
        return {
            ...animProps,
            tooltip: {
                position: "top",
                backgroundColor: tooltipBg,
                borderColor: tooltipBorder,
                textStyle: { color: titleColor },
            },
            grid: { left: 120, right: 20, top: 16, bottom: 52 },
            xAxis: { type: "category", data: spec.xAxis || [], axisLabel: { color: textColor, fontSize: 10 } },
            yAxis: { type: "category", data: spec.yAxis || [], axisLabel: { color: textColor, fontSize: 10 } },
            visualMap: {
                min: 0,
                max: 100,
                orient: "horizontal",
                left: "center",
                bottom: 0,
                textStyle: { color: textColor, fontSize: 10 },
                inRange: { color: dark ? ["#1e293b", "#3b82f6", "#10b981"] : ["#eff6ff", "#60a5fa", "#059669"] },
            },
            series: [
                {
                    type: "heatmap",
                    data: cleanData,
                    label: { show: true, fontSize: 10, color: dark ? "#f8fafc" : "#0f172a" },
                },
            ],
        };
    }

    if (spec.kind === "funnel") {
        return {
            ...animProps,
            color: PALETTE,
            tooltip: baseTooltip,
            series: [
                {
                    type: "funnel",
                    left: "8%",
                    top: 16,
                    bottom: 16,
                    width: "84%",
                    minSize: "12%",
                    maxSize: "100%",
                    sort: "none",
                    gap: 4,
                    label: { show: true, position: "inside", color: "#ffffff", fontSize: 11 },
                    data: (spec.items || []).map((i) => ({ name: i.name, value: i.value })),
                },
            ],
        };
    }

    if (spec.kind === "sankey") {
        return {
            ...animProps,
            tooltip: baseTooltip,
            series: [
                {
                    type: "sankey",
                    emphasis: { focus: "adjacency" },
                    nodeAlign: "left",
                    label: { color: textColor, fontSize: 11 },
                    lineStyle: { color: "gradient", curveness: 0.45 },
                    data: spec.sankeyNodes || [],
                    links: spec.sankeyLinks || [],
                },
            ],
        };
    }

    if (spec.kind === "scatter" || spec.kind === "boxplot") {
        const isScatter = spec.kind === "scatter";
        const labels = spec.boxplotItems?.map((item) => item.label) || [];
        return {
            ...animProps,
            color: PALETTE,
            tooltip: baseTooltip,
            grid: { left: 56, right: 20, top: 20, bottom: 54 },
            xAxis: {
                type: isScatter ? "value" : "category",
                data: isScatter ? undefined : labels,
                name: isScatter ? spec.xAxis?.[0] : undefined,
                nameLocation: "middle",
                nameGap: 28,
                axisLabel: { color: textColor },
            },
            yAxis: {
                type: "value",
                name: isScatter ? spec.yAxis?.[0] : undefined,
                nameLocation: "middle",
                nameGap: 38,
                axisLabel: { color: textColor },
                splitLine: { lineStyle: { color: splitLineColor } },
            },
            series: isScatter
                ? (spec.scatterSeries || []).map(({name, points}) => ({ name, type: "scatter", data: points, symbolSize: 7 }))
                : [{ type: "boxplot", data: spec.boxplotItems?.map((item) => item.stats) ?? [] }],
        };
    }

    if (spec.kind === "treemap") {
        return {
            ...animProps,
            color: PALETTE,
            tooltip: baseTooltip,
            series: [{
                type: "treemap",
                data: spec.items || [],
                roam: false,
                nodeClick: false,
                label: { color: "#0f172a", overflow: "truncate" },
                breadcrumb: { show: false },
                itemStyle: { gapWidth: 3, borderWidth: 2, borderColor: dark ? "#111114" : "#fff" },
            }],
        };
    }

    if (spec.kind === "waterfall") {
        const steps = spec.waterfallSteps || [];
        let running = 0;
        const placeholders: number[] = [];
        const increases: Array<number | "-"> = [];
        const decreases: Array<number | "-"> = [];

        for (const st of steps) {
            if (st.kind === "total") {
                placeholders.push(0);
                increases.push(st.value >= 0 ? st.value : "-");
                decreases.push(st.value < 0 ? Math.abs(st.value) : "-");
            } else if (st.value >= 0) {
                placeholders.push(running);
                increases.push(st.value);
                decreases.push("-");
                running += st.value;
            } else {
                const abs = Math.abs(st.value);
                running = Math.max(0, running - abs);
                placeholders.push(running);
                increases.push("-");
                decreases.push(abs);
            }
        }

        return {
            ...animProps,
            tooltip: baseTooltip,
            grid: { left: 60, right: 20, top: 20, bottom: 32 },
            xAxis: { type: "category", data: steps.map((s) => s.label), axisLabel: { color: textColor, fontSize: 10 } },
            yAxis: { type: "value", axisLabel: { color: textColor, fontSize: 10 }, splitLine: { lineStyle: { color: splitLineColor } } },
            series: [
                { name: "Base", type: "bar", stack: "wf", silent: true, itemStyle: { color: "transparent" }, data: placeholders },
                { name: "Inflow / Total", type: "bar", stack: "wf", itemStyle: { color: "#10b981", borderRadius: [4, 4, 0, 0] }, data: increases },
                { name: "Refunds", type: "bar", stack: "wf", itemStyle: { color: "#f43f5e", borderRadius: [4, 4, 0, 0] }, data: decreases },
            ],
        };
    }

    return { tooltip: baseTooltip, series: [] };
}

export function AdminEChart({
    spec,
    dark,
    heightClass = "h-72",
    height,
}: {
    spec: AnalyticsChartSpec;
    dark: boolean;
    heightClass?: string;
    height?: number;
}) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const headingId = useId();
    const [showTable, setShowTable] = useState(false);

    const reducedMotion = useMemo(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
        return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }, []);

    useEffect(() => {
        if (showTable || spec.emptyReason) return;
        const el = containerRef.current;
        if (!el || typeof window === "undefined") return;

        let disposed = false;
        let chart: { setOption: (opt: unknown) => void; resize: () => void; dispose: () => void } | null = null;
        let ro: ResizeObserver | null = null;

        void Promise.all([import("./adminEchartsRuntime"), document.fonts.ready]).then(([echarts]) => {
            if (disposed || !containerRef.current) return;
            chart = echarts.init(containerRef.current, undefined, { renderer: "canvas" });
            chart.setOption({ ...buildChartOption(spec, dark, reducedMotion), textStyle: { fontFamily: getComputedStyle(el).fontFamily } });

            if (typeof ResizeObserver !== "undefined") {
                ro = new ResizeObserver(() => chart?.resize());
                ro.observe(containerRef.current);
            }
        });

        return () => {
            disposed = true;
            ro?.disconnect();
            chart?.dispose();
        };
    }, [spec, dark, reducedMotion, showTable]);

    const fallbackRows = useMemo(() => {
        if (spec.items?.length) {
            return spec.items.map((item) => ({
                label: item.name,
                value: spec.unit ? formatMetricValue(item.value, spec.unit) : String(item.value),
            }));
        }
        if (spec.xAxis?.length && spec.series?.length) {
            return spec.xAxis.map((x, idx) => ({
                label: x,
                value: spec.series!.map((s) => `${s.name}: ${s.data[idx] ?? "—"}`).join(" · "),
            }));
        }
        if (spec.boxplotItems?.length) {
            return spec.boxplotItems.map((item) => ({ label: item.label, value: item.stats.join(" / ") }));
        }
        if (spec.scatterSeries?.length) {
            return spec.scatterSeries.flatMap(({ name, points }) => points.map((point) => ({
                label: name,
                value: point.join(" / "),
            })));
        }
        if (spec.heatmapCells?.length) {
            return spec.heatmapCells.map(([x, y, value]) => ({
                label: `${spec.yAxis?.[y] ?? y} · ${spec.xAxis?.[x] ?? x}`,
                value: value === null ? "—" : String(value),
            }));
        }
        if (spec.radarIndicators?.length && spec.series?.length) {
            return spec.radarIndicators.map(({ name }, idx) => ({
                label: name,
                value: spec.series!.map((series) => `${series.name}: ${series.data[idx] ?? "—"}`).join(" · "),
            }));
        }
        if (spec.waterfallSteps?.length) {
            return spec.waterfallSteps.map((w) => ({
                label: w.label,
                value: spec.unit ? formatMetricValue(w.value, spec.unit) : String(w.value),
            }));
        }
        return [];
    }, [spec]);

    return (
        <article
            className={`rounded-xl border p-4 flex flex-col ${
                dark ? "border-zinc-800/90 bg-[#111114]" : "border-slate-200 bg-white shadow-sm"
            }`}
        >
            <header className="mb-3 flex items-start justify-between gap-2">
                <div>
                    <h3
                        id={headingId}
                        className={`text-sm font-semibold tracking-tight ${dark ? "text-zinc-100" : "text-slate-900"}`}
                    >
                        {spec.title}
                    </h3>
                    {spec.subtitle && (
                        <p className={`text-[11px] mt-0.5 ${dark ? "text-zinc-500" : "text-slate-500"}`}>
                            {spec.subtitle}
                        </p>
                    )}
                </div>
                {fallbackRows.length > 0 && !spec.emptyReason && (
                    <button
                        type="button"
                        onClick={() => setShowTable((v) => !v)}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                            dark
                                ? "border-zinc-800 text-zinc-300 hover:bg-zinc-800"
                                : "border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                        {showTable ? <BarChart3 aria-hidden="true" className="w-3 h-3" /> : <Table2 aria-hidden="true" className="w-3 h-3" />}
                        <span>{showTable ? "Chart" : "Table"}</span>
                    </button>
                )}
            </header>

            {spec.emptyReason ? (
                <div className={`flex flex-1 min-h-[180px] items-center justify-center rounded-lg border border-dashed px-4 text-center text-xs ${
                    dark ? "border-zinc-800 text-zinc-500" : "border-slate-200 text-slate-500"
                }`}>
                    {spec.emptyReason}
                </div>
            ) : showTable ? (
                <div className="max-h-72 overflow-y-auto text-xs">
                    <table className="w-full text-left">
                        <tbody>
                            {fallbackRows.map((r, idx) => (
                                <tr key={idx} className={`border-b ${dark ? "border-zinc-800/70" : "border-slate-100"}`}>
                                    <td className={`py-1.5 pr-3 ${dark ? "text-zinc-300" : "text-slate-700"}`}>{r.label}</td>
                                    <td className={`py-1.5 text-right tabular-nums ${dark ? "text-zinc-100" : "text-slate-900"}`}>{r.value}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <div
                    ref={containerRef}
                    role="img"
                    aria-labelledby={headingId}
                    style={height ? { height } : undefined}
                    className={height ? "w-full" : `w-full ${heightClass}`}
                />
            )}
        </article>
    );
}
