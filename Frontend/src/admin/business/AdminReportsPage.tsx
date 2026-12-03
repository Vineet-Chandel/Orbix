import { useCallback, useEffect, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { CalendarClock, Download, FileSpreadsheet, FileText, Play, Plus } from "lucide-react";
import {
    REPORT_BUILDER_SECTIONS,
    REPORT_CATALOG,
    type ReportBuilderSectionId,
    type ReportOutputFormat,
    type ReportPeriodPreset,
} from "../../../../shared/adminBusiness/contracts";
import { useAdminFilters } from "../adminFilterState";
import { AdminKpiCard } from "../components/AdminKpiCard";
import {
    cancelReportJobApi,
    downloadReportArtifactFile,
    fetchReportsOverview,
    requestReportJobApi,
    runReportJobNowApi,
    saveReportScheduleApi,
} from "../adminBusinessApi";
import { BusinessChartCard } from "./BusinessChartCard";
import { BusinessPageHeader, BusinessStatusBadge } from "./BusinessSharedUi";
import "./business.css";

type ReportsView = "overview" | "builder" | "history" | "schedules";

export default function AdminReportsPage() {
    const { "*": splat = "" } = useParams();
    const { filters, resolvedDark, refreshTick } = useAdminFilters();
    const activeView: ReportsView =
        splat === "builder" ? "builder" : splat === "history" ? "history" : splat === "schedules" ? "schedules" : "overview";

    const [overview, setOverview] = useState<any>(null);
    const [catalogSearch, setCatalogSearch] = useState("");
    const [quickPeriod, setQuickPeriod] = useState<ReportPeriodPreset>("previous_month");
    const [quickFormat, setQuickFormat] = useState<ReportOutputFormat>("pdf");

    const [builderForm, setBuilderForm] = useState({
        name: "Orbix Monthly Executive & Financial Snapshot",
        periodPreset: "previous_month" as ReportPeriodPreset,
        customFrom: "",
        customTo: "",
        outputFormat: "pdf" as ReportOutputFormat,
        timezone: "Asia/Kolkata" as "Asia/Kolkata" | "UTC",
        sections: ["executive_summary", "finance_transactions", "customer_support", "announcements", "data_quality"] as ReportBuilderSectionId[],
        narrativeNotes: "",
    });

    const [schedForm, setSchedForm] = useState({
        name: "Monthly Executive Statement",
        templateSlug: "executive_business",
        frequency: "monthly" as "daily" | "weekly" | "monthly" | "quarterly" | "annual",
        outputFormat: "pdf" as ReportOutputFormat,
        status: "paused" as "active" | "paused",
    });

    const [building, setBuilding] = useState(false);
    const [banner, setBanner] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const loadOverview = useCallback(async (signal?: AbortSignal) => {
        setError(null);
        try {
            setOverview(await fetchReportsOverview(filters, signal));
        } catch (err) {
            if (!signal?.aborted) setError(err instanceof Error ? err.message : "Failed to load reports overview.");
        }
    }, [filters]);

    useEffect(() => {
        const ctrl = new AbortController();
        void loadOverview(ctrl.signal);
        return () => ctrl.abort();
    }, [loadOverview, refreshTick]);

    const handleQuickGenerate = async (templateSlug: string, label: string) => {
        setBuilding(true);
        setError(null);
        try {
            const res = await requestReportJobApi({
                templateSlug,
                name: `${label} (${quickPeriod})`,
                periodPreset: quickPeriod,
                outputFormat: quickFormat,
                runImmediately: true,
            });
            setBanner(`Report ${res.request.report_ref} generated and verified.`);
            await loadOverview();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Report generation failed.");
        } finally {
            setBuilding(false);
        }
    };

    const handleCustomBuild = async (e: React.FormEvent) => {
        e.preventDefault();
        setBuilding(true);
        setError(null);
        try {
            const res = await requestReportJobApi({
                templateSlug: "custom",
                name: builderForm.name,
                sections: builderForm.sections,
                periodPreset: builderForm.periodPreset,
                customFrom: builderForm.customFrom || undefined,
                customTo: builderForm.customTo || undefined,
                outputFormat: builderForm.outputFormat,
                timezone: builderForm.timezone,
                narrativeNotes: builderForm.narrativeNotes || undefined,
                runImmediately: true,
            });
            setBanner(`Custom report ${res.request.report_ref} ready for download.`);
            await loadOverview();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Custom report build failed.");
        } finally {
            setBuilding(false);
        }
    };

    const toggleBuilderSection = (id: ReportBuilderSectionId) => {
        setBuilderForm((prev) => ({
            ...prev,
            sections: prev.sections.includes(id) ? prev.sections.filter((s) => s !== id) : [...prev.sections, id],
        }));
    };

    const filteredCatalog = REPORT_CATALOG.filter(
        (c) => !catalogSearch.trim() || c.label.toLowerCase().includes(catalogSearch.toLowerCase()) || c.domain.includes(catalogSearch.toLowerCase()),
    );

    return (
        <div className="pm-workspace pm-stack" data-dark={resolvedDark}>
            <BusinessPageHeader
                title="Reports & Business Intelligence"
                subtitle="Reproducible point-in-time documents (PDF, XLSX, CSV, JSON) served exclusively from authenticated private storage."
                demoDataPresent={overview?.demoDataPresent}
                onRefresh={() => void loadOverview()}
            />

            <nav className="ob-subnav" aria-label="Reports navigation">
                <NavLink to="/admin/reports" end>Dashboard & 24 Catalog Templates</NavLink>
                <NavLink to="/admin/reports/builder">Custom Report Builder</NavLink>
                <NavLink to="/admin/reports/history">Generated History</NavLink>
                <NavLink to="/admin/reports/schedules">Scheduled Reports</NavLink>
            </nav>

            {banner && (
                <div className="pm-panel ob-badge-ok px-4 py-2.5 text-xs flex justify-between items-center" role="status">
                    <span>{banner}</span>
                    <button type="button" className="pm-button" onClick={() => setBanner(null)}>Dismiss</button>
                </div>
            )}
            {error && <div className="pm-panel pm-message pm-error" role="alert">{error}</div>}

            {/* OVERVIEW + QUICK TEMPLATES + 24 CATALOG + 10 CHARTS */}
            {activeView === "overview" && overview && (
                <>
                    <section className="pm-kpis">
                        {overview.kpis.map((k: any) => <AdminKpiCard key={k.id} kpi={k} dark={resolvedDark} />)}
                    </section>

                    <article className="pm-panel pm-stack">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h2>24 Report Catalog Templates</h2>
                            <div className="flex flex-wrap gap-2 text-xs">
                                <input
                                    type="search"
                                    placeholder="Filter 24 templates…"
                                    value={catalogSearch}
                                    onChange={(e) => setCatalogSearch(e.target.value)}
                                    className="px-2.5 py-1"
                                />
                                <select value={quickPeriod} onChange={(e) => setQuickPeriod(e.target.value as ReportPeriodPreset)} className="px-2 py-1">
                                    <option value="today">Today</option>
                                    <option value="last_7d">Last 7 days</option>
                                    <option value="last_30d">Last 30 days</option>
                                    <option value="previous_month">Previous Month</option>
                                    <option value="previous_quarter">Previous Quarter</option>
                                    <option value="year_to_date">Year to Date</option>
                                </select>
                                <select value={quickFormat} onChange={(e) => setQuickFormat(e.target.value as ReportOutputFormat)} className="px-2 py-1">
                                    <option value="pdf">PDF (Executive Multi-Page)</option>
                                    <option value="xlsx">XLSX (Multi-Sheet Workbook)</option>
                                    <option value="csv">CSV</option>
                                    <option value="json">JSON Snapshot</option>
                                </select>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                            {filteredCatalog.map((tpl) => (
                                <article key={tpl.id} className="rounded-lg border border-[var(--pm-border)] p-3 flex flex-col justify-between gap-2">
                                    <div>
                                        <div className="flex items-center justify-between gap-1">
                                            <strong className="text-xs">{tpl.label}</strong>
                                            <span className="ob-badge ob-badge-muted">{tpl.domain}</span>
                                        </div>
                                        <p className="text-[11px] opacity-75 mt-1">{tpl.description}</p>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={building}
                                        className="pm-button ob-btn-primary self-start"
                                        onClick={() => void handleQuickGenerate(tpl.id, tpl.label)}
                                    >
                                        <Play className="h-3 w-3" /> Generate {quickFormat.toUpperCase()}
                                    </button>
                                </article>
                            ))}
                        </div>
                    </article>

                    <section className="pm-charts">
                        {(overview.charts ?? []).map((c: any) => <BusinessChartCard key={c.id} bundle={c} dark={resolvedDark} />)}
                    </section>
                </>
            )}

            {/* CUSTOM REPORT BUILDER */}
            {activeView === "builder" && (
                <form className="pm-panel pm-stack" onSubmit={handleCustomBuild}>
                    <h2>Custom Business Intelligence Builder</h2>
                    <div className="ob-form-grid">
                        <label className="ob-field"><span>Report Title</span><input required value={builderForm.name} onChange={(e) => setBuilderForm({ ...builderForm, name: e.target.value })} /></label>
                        <label className="ob-field"><span>Period</span>
                            <select value={builderForm.periodPreset} onChange={(e) => setBuilderForm({ ...builderForm, periodPreset: e.target.value as ReportPeriodPreset })}>
                                <option value="today">Today</option><option value="yesterday">Yesterday</option><option value="last_7d">Last 7 days</option>
                                <option value="last_30d">Last 30 days</option><option value="previous_month">Previous Month</option>
                                <option value="previous_quarter">Previous Quarter</option><option value="year_to_date">Year to Date</option><option value="custom">Custom Range</option>
                            </select>
                        </label>
                        <label className="ob-field"><span>Output Format</span>
                            <select value={builderForm.outputFormat} onChange={(e) => setBuilderForm({ ...builderForm, outputFormat: e.target.value as ReportOutputFormat })}>
                                <option value="pdf">Branded Multi-Page PDF</option>
                                <option value="xlsx">Multi-Sheet XLSX Workbook</option>
                                <option value="csv">Formula-Safe CSV</option>
                                <option value="json">Structured JSON v1</option>
                            </select>
                        </label>
                        <label className="ob-field"><span>Timezone</span>
                            <select value={builderForm.timezone} onChange={(e) => setBuilderForm({ ...builderForm, timezone: e.target.value as "Asia/Kolkata" | "UTC" })}>
                                <option value="Asia/Kolkata">Asia/Kolkata (IST)</option><option value="UTC">UTC</option>
                            </select>
                        </label>
                    </div>

                    {builderForm.periodPreset === "custom" && (
                        <div className="ob-form-grid">
                            <label className="ob-field"><span>From</span><input type="datetime-local" required value={builderForm.customFrom} onChange={(e) => setBuilderForm({ ...builderForm, customFrom: e.target.value })} /></label>
                            <label className="ob-field"><span>To</span><input type="datetime-local" required value={builderForm.customTo} onChange={(e) => setBuilderForm({ ...builderForm, customTo: e.target.value })} /></label>
                        </div>
                    )}

                    <div className="pm-panel space-y-2 text-xs">
                        <strong className="block">Included Intelligence Sections (14 Domains)</strong>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                            {REPORT_BUILDER_SECTIONS.map((sec) => (
                                <label key={sec.id} className="flex items-center gap-1.5">
                                    <input type="checkbox" checked={builderForm.sections.includes(sec.id)} onChange={() => toggleBuilderSection(sec.id)} />
                                    {sec.label}
                                </label>
                            ))}
                        </div>
                    </div>

                    <label className="ob-field">
                        <span>Executive Commentary / Review Notes</span>
                        <textarea rows={3} value={builderForm.narrativeNotes} onChange={(e) => setBuilderForm({ ...builderForm, narrativeNotes: e.target.value })} placeholder="Add business review observations appended to report cover…" />
                    </label>

                    <div className="flex justify-end">
                        <button type="submit" disabled={building} className="pm-button ob-btn-primary">
                            {builderForm.outputFormat === "xlsx" ? <FileSpreadsheet className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
                            {building ? "Generating Snapshot…" : `Generate ${builderForm.outputFormat.toUpperCase()} Report`}
                        </button>
                    </div>
                </form>
            )}

            {/* GENERATED HISTORY & AUTHENTICATED PRIVATE DOWNLOADS */}
            {activeView === "history" && overview && (
                <div className="ob-table-scroll" tabIndex={0} role="region" aria-label="Generated reports history">
                    <table className="ob-table">
                        <thead>
                            <tr><th>Ref / Report Name</th><th>Format</th><th>Status</th><th>Rows / Size</th><th>SHA-256 Digest</th><th>Actions</th></tr>
                        </thead>
                        <tbody>
                            {(overview.reports ?? []).map((r: any) => (
                                <tr key={r.id}>
                                    <td>
                                        <strong>{r.name}</strong>
                                        {r.isDemo && <span className="ml-1.5 ob-demo-pill">Demo</span>}
                                        <div className="text-[11px] opacity-65">{r.reportRef} · {r.templateSlug}</div>
                                    </td>
                                    <td className="uppercase text-xs">{r.outputFormat}</td>
                                    <td><BusinessStatusBadge status={r.status} /></td>
                                    <td className="text-xs">
                                        {r.artifact ? `${r.artifact.pageOrSheetCount} pages/sheets · ${Math.max(1, Math.round(r.artifact.byteSize / 1024))} KB` : r.progressStage}
                                    </td>
                                    <td className="font-mono text-[11px] opacity-70">{r.artifact ? `${r.artifact.sha256Hash.slice(0, 12)}…` : "—"}</td>
                                    <td>
                                        <div className="flex gap-1.5">
                                            {r.artifact && (
                                                <button type="button" className="pm-button ob-btn-primary" onClick={() => void downloadReportArtifactFile(r.id, r.artifact.fileName)}>
                                                    <Download className="h-3.5 w-3.5" /> Download
                                                </button>
                                            )}
                                            {r.status === "queued" && (
                                                <>
                                                    <button type="button" className="pm-button" onClick={() => void runReportJobNowApi(r.id).then(() => loadOverview())}>Build Now</button>
                                                    <button type="button" className="pm-button ob-btn-danger" onClick={() => void cancelReportJobApi(r.id).then(() => loadOverview())}>Cancel</button>
                                                </>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {/* SCHEDULED REPORTS (INACTIVE BY DEFAULT) */}
            {activeView === "schedules" && overview && (
                <section className="pm-stack">
                    <form
                        className="pm-panel pm-stack"
                        onSubmit={(e) => {
                            e.preventDefault();
                            void saveReportScheduleApi({ ...schedForm, emailDeliveryEnabled: false, deliveryMode: "in_console_only" }).then(() => {
                                setBanner("Recurring schedule definition saved.");
                                void loadOverview();
                            });
                        }}
                    >
                        <h2>Configure Recurring Report Schedule</h2>
                        <p className="text-xs opacity-75">
                            Scheduled jobs store private reports in the admin console (`in_console_only`). Email delivery stays disabled by default until explicitly authorized.
                        </p>
                        <div className="ob-form-grid">
                            <label className="ob-field"><span>Schedule Name</span><input required value={schedForm.name} onChange={(e) => setSchedForm({ ...schedForm, name: e.target.value })} /></label>
                            <label className="ob-field"><span>Template</span>
                                <select value={schedForm.templateSlug} onChange={(e) => setSchedForm({ ...schedForm, templateSlug: e.target.value })}>
                                    {REPORT_CATALOG.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                                </select>
                            </label>
                            <label className="ob-field"><span>Frequency</span>
                                <select value={schedForm.frequency} onChange={(e) => setSchedForm({ ...schedForm, frequency: e.target.value as any })}>
                                    <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="annual">Annual</option>
                                </select>
                            </label>
                            <label className="ob-field"><span>Initial State</span>
                                <select value={schedForm.status} onChange={(e) => setSchedForm({ ...schedForm, status: e.target.value as any })}>
                                    <option value="paused">Paused (Recommended until tested)</option>
                                    <option value="active">Active (In-console only)</option>
                                </select>
                            </label>
                        </div>
                        <div className="flex justify-end"><button type="submit" className="pm-button ob-btn-primary"><Plus className="h-3.5 w-3.5" /> Save Schedule</button></div>
                    </form>

                    <div className="ob-table-scroll">
                        <table className="ob-table">
                            <thead><tr><th>Name</th><th>Template</th><th>Cadence</th><th>Format</th><th>Status</th><th>Next Run</th></tr></thead>
                            <tbody>
                                {(overview.schedules ?? []).map((sc: any) => (
                                    <tr key={sc.id}>
                                        <td><strong>{sc.name}</strong></td>
                                        <td>{sc.template_slug}</td>
                                        <td><CalendarClock className="inline h-3.5 w-3.5 mr-1" />{sc.cron_label}</td>
                                        <td className="uppercase">{sc.output_format}</td>
                                        <td><BusinessStatusBadge status={sc.status} /></td>
                                        <td className="text-xs">{new Date(sc.next_run_at).toLocaleString()}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>
            )}
        </div>
    );
}
