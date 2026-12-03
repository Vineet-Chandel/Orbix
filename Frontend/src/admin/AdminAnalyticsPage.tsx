import { useEffect, useState } from "react";
import { NavLink, useNavigate, useParams } from "react-router-dom";
import {
    BookOpen,
    Database,
    Download,
    GitBranch,
    Layers,
    Sparkles,
    Zap,
} from "lucide-react";
import {
    ANALYTICS_SECTIONS,
    isValidAnalyticsSection,
    type AnalyticsSectionSlug,
} from "../../../shared/adminAnalytics/contracts";
import type { DomainCoverageEntry } from "../../../shared/adminAnalytics/coverageMatrix";
import type { MetricDefinition } from "../../../shared/adminAnalytics/metricRegistry";
import { AdminApiRequestError } from "./adminAuthApi";
import { useAdminAuth } from "./adminAuthState";
import { useAdminFilters } from "./adminFilterState";
import {
    downloadAnalyticsExport,
    fetchAnalyticsCatalog,
    fetchAnomaliesAnalysis,
    fetchDomainAnalytics,
    fetchFunnelsAnalysis,
    fetchPathsAnalysis,
    type AnomaliesDTO,
    type DomainAnalyticsPayload,
    type FunnelsDTO,
    type PathsDTO,
} from "./adminPhase2Api";
import { AdminKpiCard } from "./components/AdminKpiCard";
import { AdminEChart } from "./components/AdminEChart";
import { AdminDataTable } from "./components/AdminDataTable";
import { AdminDetailDrawer } from "./components/AdminDetailDrawer";

type ExplorerMode = "domain" | "funnels" | "paths" | "anomalies" | "coverage";

export default function AdminAnalyticsPage() {
    const { section: rawParam } = useParams<{ section?: string }>();
    const navigate = useNavigate();
    const { refreshSession } = useAdminAuth();
    const { filters, resolvedDark, refreshTick, markRefreshed } = useAdminFilters();

    const activeSection: AnalyticsSectionSlug = isValidAnalyticsSection(rawParam) ? rawParam : "overview";
    const unknownSlug = Boolean(rawParam && !isValidAnalyticsSection(rawParam));

    const [mode, setMode] = useState<ExplorerMode>("domain");
    const [domainData, setDomainData] = useState<DomainAnalyticsPayload | null>(null);
    const [funnels, setFunnels] = useState<FunnelsDTO | null>(null);
    const [paths, setPaths] = useState<PathsDTO | null>(null);
    const [anomalies, setAnomalies] = useState<AnomaliesDTO | null>(null);
    const [catalog, setCatalog] = useState<{
        coverageMatrix: DomainCoverageEntry[];
        metricDictionaryVersion: string;
        metrics: MetricDefinition[];
    } | null>(null);
    const [dictionaryOpen, setDictionaryOpen] = useState(false);
    const [loading, setLoading] = useState(true);
    const [exporting, setExporting] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        let active = true;

        const run = async () => {
            try {
                if (mode === "domain") {
                    const data = await fetchDomainAnalytics(activeSection, filters, controller.signal);
                    if (!active) return;
                    setDomainData(data);
                    markRefreshed(data.generatedAt);
                } else if (mode === "funnels") {
                    const data = await fetchFunnelsAnalysis(filters, controller.signal);
                    if (!active) return;
                    setFunnels(data);
                    markRefreshed(data.generatedAt);
                } else if (mode === "paths") {
                    const data = await fetchPathsAnalysis(filters, controller.signal);
                    if (!active) return;
                    setPaths(data);
                    markRefreshed(data.generatedAt);
                } else if (mode === "anomalies") {
                    const data = await fetchAnomaliesAnalysis(filters, controller.signal);
                    if (!active) return;
                    setAnomalies(data);
                    markRefreshed(data.generatedAt);
                } else if (mode === "coverage" || !catalog) {
                    const data = await fetchAnalyticsCatalog(controller.signal);
                    if (!active) return;
                    setCatalog(data);
                }
                setError(null);
                setLoading(false);
            } catch (err) {
                if (!active || controller.signal.aborted) return;
                if (err instanceof AdminApiRequestError && err.status === 401) {
                    void refreshSession().then(() => navigate("/admin/signin", { replace: true }));
                    return;
                }
                setError(err instanceof Error ? err.message : "Failed to load analytics.");
                setLoading(false);
            }
        };

        void run();
        return () => {
            active = false;
            controller.abort();
        };
    }, [mode, activeSection, filters, refreshTick, catalog, markRefreshed, refreshSession, navigate]);

    const openDictionary = () => {
        setDictionaryOpen(true);
        if (!catalog) {
            void fetchAnalyticsCatalog().then(setCatalog).catch(() => {});
        }
    };

    const handleExport = async (format: "csv" | "json") => {
        setExporting(format);
        try {
            await downloadAnalyticsExport(activeSection, format, filters);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to generate export.");
        } finally {
            setExporting(null);
        }
    };

    const border = resolvedDark ? "border-zinc-800/90" : "border-zinc-200";
    const card = resolvedDark ? "bg-[#111114] text-zinc-100" : "bg-white text-zinc-900 shadow-sm";
    const muted = resolvedDark ? "text-zinc-400" : "text-zinc-500";

    const sectionInfo = ANALYTICS_SECTIONS.find((s) => s.slug === activeSection)!;

    return (
        <div className="space-y-6">
            {unknownSlug && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-300">
                    Unknown section "{rawParam}" requested — displaying Executive Overview instead.
                </div>
            )}

            {/* Analytics Header + Mode Tabs + Export */}
            <section className={`rounded-2xl border ${border} ${card} p-5 space-y-4`}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <div className="flex items-center gap-2.5 flex-wrap">
                            <h1 className="text-xl font-semibold tracking-tight">{sectionInfo.label}</h1>
                            {domainData && mode === "domain" && (
                                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                                    domainData.status === "implemented_and_verified"
                                        ? "bg-emerald-500/15 text-emerald-400"
                                        : "bg-amber-500/15 text-amber-400"
                                }`}>
                                    {domainData.status.replace(/_/g, " ")}
                                </span>
                            )}
                        </div>
                        <p className={`mt-1 text-xs ${muted}`}>{domainData?.summary || sectionInfo.summary}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <button
                            type="button"
                            onClick={openDictionary}
                            className={`inline-flex items-center gap-1.5 rounded-lg border ${border} px-3 py-1.5 font-medium ${resolvedDark ? "hover:bg-zinc-800" : "hover:bg-zinc-100"}`}
                        >
                            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Metric Dictionary</span>
                        </button>
                        <button
                            type="button"
                            disabled={exporting !== null}
                            onClick={() => void handleExport("csv")}
                            className={`inline-flex items-center gap-1.5 rounded-lg border ${border} px-3 py-1.5 font-medium ${resolvedDark ? "hover:bg-zinc-800" : "hover:bg-zinc-100"}`}
                        >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{exporting === "csv" ? "Exporting..." : "Export CSV"}</span>
                        </button>
                        <button
                            type="button"
                            disabled={exporting !== null}
                            onClick={() => void handleExport("json")}
                            className={`inline-flex items-center gap-1.5 rounded-lg border ${border} px-3 py-1.5 font-medium ${resolvedDark ? "hover:bg-zinc-800" : "hover:bg-zinc-100"}`}
                        >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>JSON</span>
                        </button>
                    </div>
                </div>

                {/* Cross-Cutting Analysis Modes */}
                <div className={`flex flex-wrap items-center gap-1.5 border-t ${border} pt-3.5 text-xs`}>
                    {[
                        { id: "domain" as const, label: "Domain Explorer", Icon: Layers },
                        { id: "funnels" as const, label: "Conversion Funnels", Icon: Zap },
                        { id: "paths" as const, label: "Path Analysis (Sankey)", Icon: GitBranch },
                        { id: "anomalies" as const, label: "Anomalies & Correlations", Icon: Sparkles },
                        { id: "coverage" as const, label: "Coverage Matrix (24)", Icon: Database },
                    ].map(({ id, label, Icon }) => (
                        <button
                            key={id}
                            type="button"
                            onClick={() => setMode(id)}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors ${
                                mode === id
                                    ? resolvedDark
                                        ? "bg-zinc-800 text-white"
                                        : "bg-zinc-900 text-white"
                                    : `${muted} ${resolvedDark ? "hover:bg-zinc-900 hover:text-zinc-100" : "hover:bg-zinc-100 hover:text-zinc-900"}`
                            }`}
                        >
                            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{label}</span>
                        </button>
                    ))}
                </div>

                {/* Quick 24-Domain Chip Switcher */}
                {mode === "domain" && (
                    <div className={`flex flex-wrap gap-1.5 border-t ${border} pt-3`}>
                        {ANALYTICS_SECTIONS.map((sec) => (
                            <NavLink
                                key={sec.slug}
                                to={`/admin/analytics/${sec.slug}`}
                                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                    sec.slug === activeSection
                                        ? "bg-blue-600 text-white"
                                        : resolvedDark
                                            ? "bg-zinc-900 text-zinc-400 hover:text-zinc-100"
                                            : "bg-zinc-100 text-zinc-600 hover:text-zinc-900"
                                }`}
                            >
                                {sec.label}
                            </NavLink>
                        ))}
                    </div>
                )}
            </section>

            {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-300">
                    {error}
                </div>
            )}

            {/* Mode: 24-Domain Deep View */}
            {mode === "domain" && (
                <>
                    {loading && !domainData ? (
                        <div className={`h-64 rounded-xl border ${border} ${card} motion-safe:animate-pulse`} />
                    ) : domainData ? (
                        <div className="space-y-6">
                            {/* Authoritative sources */}
                            <div className={`flex flex-wrap items-center gap-2 text-[11px] ${muted}`}>
                                <span className="font-semibold uppercase tracking-wider">Sources:</span>
                                {domainData.authoritativeSources.map((src) => (
                                    <code key={src} className={`rounded border ${border} px-2 py-0.5 font-mono`}>
                                        {src}
                                    </code>
                                ))}
                            </div>

                            {/* Domain KPIs */}
                            {domainData.kpis.length > 0 && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                    {domainData.kpis.map((kpi) => (
                                        <AdminKpiCard key={kpi.id} kpi={kpi} dark={resolvedDark} />
                                    ))}
                                </div>
                            )}

                            {/* Domain Charts */}
                            {domainData.charts.length > 0 && (
                                <div className={`grid grid-cols-1 ${domainData.charts.length > 1 ? "xl:grid-cols-2" : ""} gap-5`}>
                                    {domainData.charts.map((chart) => (
                                        <AdminEChart key={chart.id} spec={chart} dark={resolvedDark} height={310} />
                                    ))}
                                </div>
                            )}

                            {/* Domain Tables */}
                            {domainData.tables.map((tbl) => (
                                <AdminDataTable key={tbl.id} table={tbl} dark={resolvedDark} />
                            ))}

                            {/* Honest Gaps & Caveats */}
                            {domainData.gapsAndCaveats.length > 0 && (
                                <aside className={`rounded-xl border ${border} ${card} p-4 text-xs`}>
                                    <h3 className="font-semibold">Methodology & Honesty Notes</h3>
                                    <ul className={`mt-2 list-disc pl-4 space-y-1 ${muted}`}>
                                        {domainData.gapsAndCaveats.map((note, idx) => (
                                            <li key={idx}>{note}</li>
                                        ))}
                                    </ul>
                                </aside>
                            )}
                        </div>
                    ) : null}
                </>
            )}

            {/* Mode: Conversion Funnels */}
            {mode === "funnels" && funnels && (
                <div className="space-y-5">
                    {funnels.funnels.map((f) => (
                        <div key={f.id} className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                            <AdminEChart
                                dark={resolvedDark}
                                height={260}
                                spec={{
                                    id: `funnel-${f.id}`,
                                    title: f.title,
                                    kind: "funnel",
                                    items: f.steps.map((s) => ({ name: s.step, value: s.count })),
                                }}
                            />
                            <AdminDataTable
                                dark={resolvedDark}
                                table={{
                                    id: `funnel-tbl-${f.id}`,
                                    title: `${f.title} — Conversion Steps`,
                                    columns: [
                                        { key: "step", label: "Stage" },
                                        { key: "count", label: "Count", align: "right" },
                                        { key: "stepPct", label: "Step Conv %", align: "right" },
                                        { key: "overallPct", label: "Overall %", align: "right" },
                                    ],
                                    rows: f.steps.map((s) => ({
                                        step: s.step,
                                        count: s.count,
                                        stepPct: `${s.stepConversionPct}%`,
                                        overallPct: `${s.overallConversionPct}%`,
                                    })),
                                }}
                            />
                        </div>
                    ))}
                </div>
            )}

            {/* Mode: Sankey Path Analysis */}
            {mode === "paths" && paths && (
                <AdminEChart
                    dark={resolvedDark}
                    height={380}
                    spec={{
                        id: "analytics-sankey-paths",
                        title: "Visitor Navigation Paths (Public RUM Transitions)",
                        subtitle: paths.note,
                        kind: "sankey",
                        sankeyNodes: paths.nodes,
                        sankeyLinks: paths.links,
                        emptyReason: paths.hasRumPaths ? undefined : paths.note,
                    }}
                />
            )}

            {/* Mode: Anomalies & Correlations */}
            {mode === "anomalies" && anomalies && (
                <div className="space-y-5">
                    <AdminEChart
                        dark={resolvedDark}
                        height={280}
                        spec={{
                            id: "analytics-anomaly-z",
                            title: `Daily 5xx Error Baseline (mean ${anomalies.baseline.meanDaily5xx}, σ ${anomalies.baseline.stdDev5xx})`,
                            kind: "line",
                            xAxis: anomalies.dailyAnomalies.map((d) => d.day),
                            series: [
                                { name: "5xx Errors", color: "#f43f5e", data: anomalies.dailyAnomalies.map((d) => d.errors5xx) },
                                { name: "Avg p95 Latency (ms)", color: "#3b82f6", data: anomalies.dailyAnomalies.map((d) => d.avgP95Ms) },
                            ],
                            emptyReason: anomalies.dailyAnomalies.length === 0 ? "No API histogram days logged in this window yet." : undefined,
                        }}
                    />
                    <AdminDataTable
                        dark={resolvedDark}
                        table={{
                            id: "anomalies-recent-alerts",
                            title: "Correlated Warning, Error & Critical Operational Events",
                            columns: [
                                { key: "occurredAt", label: "Time" },
                                { key: "category", label: "Category" },
                                { key: "severity", label: "Severity" },
                                { key: "title", label: "Title" },
                                { key: "subtitle", label: "Details" },
                            ],
                            rows: anomalies.recentAlerts.map((r) => ({
                                occurredAt: new Date(r.occurred_at).toISOString(),
                                category: r.category,
                                severity: r.severity,
                                title: r.title,
                                subtitle: r.subtitle,
                            })),
                            emptyMessage: "No warning/error events logged in this range.",
                        }}
                    />
                </div>
            )}

            {/* Mode: 24-Domain Coverage Matrix */}
            {mode === "coverage" && catalog && (
                <AdminDataTable
                    dark={resolvedDark}
                    table={{
                        id: "analytics-coverage-matrix",
                        title: `Orbix 24-Domain Coverage Matrix (Metric Dictionary v${catalog.metricDictionaryVersion})`,
                        columns: [
                            { key: "title", label: "Domain" },
                            { key: "status", label: "Classification" },
                            { key: "sources", label: "Authoritative Tables / Stores" },
                            { key: "notes", label: "Implementation Notes" },
                        ],
                        rows: catalog.coverageMatrix.map((c) => ({
                            title: c.title,
                            status: c.status,
                            sources: c.authoritativeSources.join(", "),
                            notes: c.notes,
                        })),
                    }}
                />
            )}

            {/* Metric Dictionary Slide-Over Drawer */}
            <AdminDetailDrawer
                open={dictionaryOpen}
                onClose={() => setDictionaryOpen(false)}
                title="Orbix Metric Dictionary"
                subtitle={catalog ? `Version ${catalog.metricDictionaryVersion} · Authoritative definitions & caveats` : "Loading definitions..."}
                dark={resolvedDark}
            >
                {catalog ? (
                    <div className="space-y-3">
                        {catalog.metrics.map((m) => (
                            <article key={m.id} className={`rounded-xl border ${border} p-3.5 space-y-1`}>
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold">{m.name}</span>
                                    <span className={`rounded-full px-2 py-0.5 text-[10px] ${resolvedDark ? "bg-zinc-800 text-zinc-300" : "bg-zinc-100 text-zinc-700"}`}>
                                        {m.status.replace(/_/g, " ")}
                                    </span>
                                </div>
                                <p className={muted}>{m.formula}</p>
                                <div className={`text-[11px] ${muted}`}>
                                    <span>SLA: {m.freshnessSla}</span> · <span>Sources: {m.sourceTables.join(", ")}</span>
                                </div>
                                {m.caveat && <p className="text-[11px] text-amber-400">{m.caveat}</p>}
                            </article>
                        ))}
                    </div>
                ) : (
                    <p className={muted}>Loading metric definitions...</p>
                )}
            </AdminDetailDrawer>
        </div>
    );
}
