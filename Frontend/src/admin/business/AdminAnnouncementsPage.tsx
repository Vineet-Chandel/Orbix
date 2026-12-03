import { useCallback, useEffect, useMemo, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { Download, Mail, Megaphone, Monitor, Send, Smartphone, Sparkles, Sun, Moon, Users } from "lucide-react";
import {
    OFFICIAL_ANNOUNCEMENT_TYPES,
    type OfficialAnnouncementChannel,
    type OfficialAnnouncementSeverity,
    type OfficialAnnouncementType,
    type PublicAccountType,
} from "../../../../shared/adminBusiness/contracts";
import { useAdminFilters } from "../adminFilterState";
import { AdminKpiCard } from "../components/AdminKpiCard";
import {
    approveAnnouncementBroadcastApi,
    estimateAnnouncementAudienceApi,
    exportAnnouncementsCsvFile,
    fetchAnnouncementDetailApi,
    fetchAnnouncementsOverview,
    publishOrScheduleAnnouncementApi,
    reauthenticateAnnouncementPublish,
    saveAnnouncementDraftApi,
    sendAnnouncementTestPreviewApi,
    transitionAnnouncementApi,
} from "../adminBusinessApi";
import { BusinessChartCard } from "./BusinessChartCard";
import { AdminMfaConfirmDialog, BusinessPageHeader, BusinessStatusBadge, SafeOfficialHtml } from "./BusinessSharedUi";
import "./business.css";

type AnnouncementView = "overview" | "directory" | "composer";

export default function AdminAnnouncementsPage() {
    const { "*": splat = "" } = useParams();
    const { filters, resolvedDark, refreshTick } = useAdminFilters();
    const activeView: AnnouncementView =
        splat === "composer" ? "composer" : splat === "directory" || splat === "calendar" ? "directory" : "overview";

    const [overview, setOverview] = useState<any>(null);
    const [detail, setDetail] = useState<any>(null);
    const [editingId, setEditingId] = useState<string | undefined>(undefined);

    const [form, setForm] = useState({
        internalName: "",
        title: "",
        bodyMarkdown: "",
        announcementType: "platform_update" as OfficialAnnouncementType,
        severity: "info" as OfficialAnnouncementSeverity,
        accountTypes: ["personal", "club", "educator"] as PublicAccountType[],
        verifiedOnly: false,
        marketplaceBuyersOnly: false,
        channels: ["in_app_notification", "official_feed", "platform_banner"] as OfficialAnnouncementChannel[],
        ctaLabel: "",
        ctaUrl: "",
        dismissible: true,
        scheduledFor: "",
        expiresAt: "",
    });
    const [audienceEstimate, setAudienceEstimate] = useState<{ eligibleCount: number; suppressedCount: number; byAccountType: Record<PublicAccountType, number> } | null>(null);
    const [previewViewport, setPreviewViewport] = useState<"desktop" | "mobile">("desktop");
    const [previewDark, setPreviewDark] = useState(resolvedDark);
    const [mfaPublishId, setMfaPublishId] = useState<{ id: string; mode: "publish_now" | "schedule"; scheduledFor?: string } | null>(null);
    const [mfaBusy, setMfaBusy] = useState(false);
    const [mfaError, setMfaError] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [banner, setBanner] = useState<string | null>(null);

    const loadData = useCallback(async (signal?: AbortSignal) => {
        setError(null);
        try {
            const data = await fetchAnnouncementsOverview(filters, signal);
            setOverview(data);
        } catch (err) {
            if (!signal?.aborted) setError(err instanceof Error ? err.message : "Failed to load official announcements.");
        }
    }, [filters]);

    useEffect(() => {
        const ctrl = new AbortController();
        void loadData(ctrl.signal);
        return () => ctrl.abort();
    }, [loadData, refreshTick]);

    const previewHtml = useMemo(() => {
        const escaped = form.bodyMarkdown
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
            .replace(/\n/g, "<br/>");
        return escaped || "<em>Start typing your official Orbix notice…</em>";
    }, [form.bodyMarkdown]);

    const handleEstimate = async () => {
        try {
            const est = await estimateAnnouncementAudienceApi(
                { accountTypes: form.accountTypes, verifiedOnly: form.verifiedOnly, marketplaceBuyersOnly: form.marketplaceBuyersOnly },
                form.announcementType,
            );
            setAudienceEstimate(est);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Audience estimate failed.");
        }
    };

    const handleSaveDraft = async () => {
        setError(null);
        try {
            const res = await saveAnnouncementDraftApi(editingId, {
                internalName: form.internalName || form.title,
                title: form.title,
                bodyMarkdown: form.bodyMarkdown,
                announcementType: form.announcementType,
                severity: form.severity,
                audienceRules: {
                    accountTypes: form.accountTypes,
                    verifiedOnly: form.verifiedOnly,
                    marketplaceBuyersOnly: form.marketplaceBuyersOnly,
                },
                channels: form.channels,
                ctaLabel: form.ctaLabel || null,
                ctaUrl: form.ctaUrl || null,
                dismissible: form.dismissible,
                expiresAt: form.expiresAt || null,
            });
            setEditingId(res.announcement.id);
            setBanner(`Saved revision ${res.announcement.current_revision} (${res.totalEligible} eligible accounts).`);
            await loadData();
            return res.announcement;
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to save draft.");
            return null;
        }
    };

    const handlePublishOrSchedule = async (mode: "publish_now" | "schedule") => {
        const saved = await handleSaveDraft();
        if (!saved) return;
        const requiresMfaOrFourEyes = form.channels.includes("email") && ((audienceEstimate?.eligibleCount ?? 0) >= 100 || form.accountTypes.length === 3);
        if (requiresMfaOrFourEyes) {
            setMfaPublishId({ id: saved.id, mode, scheduledFor: form.scheduledFor || undefined });
            return;
        }
        try {
            const pub = await publishOrScheduleAnnouncementApi(saved.id, {
                mode,
                scheduledFor: mode === "schedule" ? form.scheduledFor : undefined,
            });
            setBanner(`Official announcement status: ${pub.status}`);
            await loadData();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Publication failed.");
        }
    };

    const handleMfaConfirmPublish = async (password: string, code: string) => {
        if (!mfaPublishId) return;
        setMfaBusy(true);
        setMfaError(null);
        try {
            const proof = await reauthenticateAnnouncementPublish(mfaPublishId.id, password, code);
            const pub = await publishOrScheduleAnnouncementApi(mfaPublishId.id, {
                mode: mfaPublishId.mode,
                scheduledFor: mfaPublishId.scheduledFor,
                proof,
            });
            setBanner(`Verified & processed broadcast (${pub.status}).`);
            setMfaPublishId(null);
            await loadData();
        } catch (err) {
            setMfaError(err instanceof Error ? err.message : "Verification or peer approval required.");
        } finally {
            setMfaBusy(false);
        }
    };

    const toggleAccountType = (t: PublicAccountType) => {
        setForm((prev) => ({
            ...prev,
            accountTypes: prev.accountTypes.includes(t)
                ? prev.accountTypes.filter((x) => x !== t)
                : [...prev.accountTypes, t],
        }));
    };

    const toggleChannel = (c: OfficialAnnouncementChannel) => {
        setForm((prev) => ({
            ...prev,
            channels: prev.channels.includes(c) ? prev.channels.filter((x) => x !== c) : [...prev.channels, c],
        }));
    };

    return (
        <div className="pm-workspace pm-stack" data-dark={resolvedDark}>
            <BusinessPageHeader
                title="Official Announcements"
                subtitle="Orbix official broadcast center — strictly separated from club announcements across Personal, Club and Creator accounts."
                demoDataPresent={overview?.demoDataPresent}
                onRefresh={() => void loadData()}
                actions={
                    <button type="button" className="pm-button" onClick={() => void exportAnnouncementsCsvFile()}>
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Export CSV
                    </button>
                }
            />

            <nav className="ob-subnav" aria-label="Announcements sections">
                <NavLink to="/admin/announcements" end>Dashboard & Analytics</NavLink>
                <NavLink to="/admin/announcements/directory">Directory & Calendar</NavLink>
                <NavLink to="/admin/announcements/composer">Composer & Audience Builder</NavLink>
            </nav>

            {banner && (
                <div className="pm-panel ob-badge-ok px-4 py-2.5 text-xs flex justify-between items-center" role="status">
                    <span>{banner}</span>
                    <button type="button" className="pm-button" onClick={() => setBanner(null)}>Dismiss</button>
                </div>
            )}
            {error && <div className="pm-panel pm-message pm-error" role="alert">{error}</div>}

            {/* DASHBOARD + ALL 14 ANALYTICS */}
            {activeView === "overview" && overview && (
                <>
                    <section className="pm-kpis">
                        {overview.kpis.map((k: any) => <AdminKpiCard key={k.id} kpi={k} dark={resolvedDark} />)}
                    </section>

                    <article className="pm-panel pm-stack">
                        <div className="flex justify-between items-center">
                            <h2>Campaign Performance Comparative Table</h2>
                            <NavLink to="/admin/announcements/composer" className="pm-button ob-btn-primary">
                                <Megaphone className="h-3.5 w-3.5" /> New Official Broadcast
                            </NavLink>
                        </div>
                        <div className="ob-table-scroll" tabIndex={0} role="region" aria-label="Campaign performance table">
                            <table className="ob-table">
                                <thead>
                                    <tr>
                                        <th>Title</th><th>Type</th><th>Severity</th><th>Status</th>
                                        <th className="num">Delivered</th><th className="num">Read Rate</th><th className="num">CTR</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {(overview.campaignPerformanceTable ?? []).map((row: any) => (
                                        <tr key={row.id}>
                                            <td className="font-semibold">{row.title}</td>
                                            <td>{row.announcementType}</td>
                                            <td><BusinessStatusBadge status={row.severity} /></td>
                                            <td><BusinessStatusBadge status={row.status} /></td>
                                            <td className="num">{row.delivered}</td>
                                            <td className="num">{row.readRatePct}%</td>
                                            <td className="num">{row.ctrPct}%</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </article>

                    <section className="pm-charts">
                        {(overview.charts ?? []).map((c: any) => <BusinessChartCard key={c.id} bundle={c} dark={resolvedDark} />)}
                    </section>
                </>
            )}

            {/* DIRECTORY & SCHEDULE CALENDAR */}
            {activeView === "directory" && overview && (
                <section className="pm-stack">
                    <div className="ob-table-scroll" tabIndex={0} role="region" aria-label="Official announcements directory">
                        <table className="ob-table">
                            <thead>
                                <tr>
                                    <th>Title</th><th>Type / Class</th><th>Targets</th><th className="num">Est. Reach</th>
                                    <th>Status</th><th>Timing</th><th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(overview.announcements ?? []).map((a: any) => (
                                    <tr key={a.id}>
                                        <td>
                                            <strong>{a.title}</strong>
                                            {a.is_demo && <span className="ml-1.5 ob-demo-pill">Demo</span>}
                                            <div className="text-[11px] opacity-65">{a.internal_name}</div>
                                        </td>
                                        <td>{a.announcement_type} · <span className="opacity-70">{a.communication_class}</span></td>
                                        <td>{(a.audience_rules?.accountTypes ?? []).join(", ")}</td>
                                        <td className="num">{a.estimated_recipients}</td>
                                        <td><BusinessStatusBadge status={a.status} /></td>
                                        <td className="text-xs">
                                            {a.scheduled_for ? `Sched: ${new Date(a.scheduled_for).toLocaleString()}` : a.published_at ? `Pub: ${new Date(a.published_at).toLocaleString()}` : "Draft"}
                                        </td>
                                        <td>
                                            <div className="flex flex-wrap gap-1.5">
                                                <button type="button" className="pm-button" onClick={() => void fetchAnnouncementDetailApi(a.id).then(setDetail)}>
                                                    Inspect
                                                </button>
                                                {a.status === "scheduled" && (
                                                    <button type="button" className="pm-button ob-btn-danger" onClick={() => void transitionAnnouncementApi(a.id, "cancel").then(() => loadData())}>
                                                        Cancel Pending
                                                    </button>
                                                )}
                                                {["published", "partially_delivered", "expired"].includes(a.status) && (
                                                    <button type="button" className="pm-button" onClick={() => void transitionAnnouncementApi(a.id, "archive").then(() => loadData())}>
                                                        Archive
                                                    </button>
                                                )}
                                                {["partially_delivered", "failed"].includes(a.status) && (
                                                    <button type="button" className="pm-button" onClick={() => void transitionAnnouncementApi(a.id, "retry").then(() => loadData())}>
                                                        Retry Failed
                                                    </button>
                                                )}
                                                {!a.approved_by_admin_id && (
                                                    <button type="button" className="pm-button" onClick={() => void approveAnnouncementBroadcastApi(a.id).then(() => { setBanner("Peer approval recorded."); void loadData(); }).catch((e) => setError(e.message))}>
                                                        Peer Approve
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {detail && (
                        <article className="pm-panel pm-stack text-xs">
                            <div className="flex justify-between items-center">
                                <h2>Delivery Diagnostics — {detail.announcement?.title}</h2>
                                <button type="button" className="pm-button" onClick={() => setDetail(null)}>Close</button>
                            </div>
                            <p className="opacity-75">
                                Note: Archiving hides active banners/feed cards cleanly; previously sent email broadcasts cannot be recalled.
                            </p>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div>
                                    <strong>Channel Breakdown</strong>
                                    <ul className="mt-1 space-y-1">
                                        {(detail.deliveryBreakdown ?? []).map((b: any, idx: number) => (
                                            <li key={idx}>{b.channel} · {b.status}: <strong>{b.cnt}</strong></li>
                                        ))}
                                    </ul>
                                </div>
                                <div>
                                    <strong>Revision History</strong>
                                    <ul className="mt-1 space-y-1">
                                        {(detail.revisions ?? []).map((r: any) => (
                                            <li key={r.id}>Rev {r.revision_number} — {new Date(r.created_at).toLocaleString()}</li>
                                        ))}
                                    </ul>
                                </div>
                            </div>
                        </article>
                    )}
                </section>
            )}

            {/* 2-COLUMN COMPOSER & LIVE PREVIEW STUDIO */}
            {activeView === "composer" && (
                <section className="ob-composer-grid">
                    <div className="pm-panel pm-stack">
                        <div className="flex items-center justify-between">
                            <h2>Compose Official Orbix Notice</h2>
                            <select
                                defaultValue=""
                                onChange={(e) => {
                                    const tpl = (overview?.templates ?? []).find((t: any) => t.slug === e.target.value);
                                    if (tpl) {
                                        setForm((p) => ({
                                            ...p,
                                            title: tpl.title_template,
                                            bodyMarkdown: tpl.body_markdown_template,
                                            announcementType: tpl.announcement_type,
                                            severity: tpl.severity,
                                        }));
                                    }
                                }}
                                className="px-2 py-1 text-xs"
                            >
                                <option value="">Load official template…</option>
                                {(overview?.templates ?? []).map((t: any) => <option key={t.slug} value={t.slug}>{t.name}</option>)}
                            </select>
                        </div>

                        <div className="ob-form-grid">
                            <label className="ob-field">
                                <span>Announcement Type</span>
                                <select value={form.announcementType} onChange={(e) => setForm({ ...form, announcementType: e.target.value as OfficialAnnouncementType })}>
                                    {OFFICIAL_ANNOUNCEMENT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                                </select>
                            </label>
                            <label className="ob-field">
                                <span>Severity</span>
                                <select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value as OfficialAnnouncementSeverity })}>
                                    <option value="info">Info</option>
                                    <option value="warning">Warning / Maintenance</option>
                                    <option value="critical">Critical / Security Alert</option>
                                </select>
                            </label>
                        </div>

                        <label className="ob-field">
                            <span>Headline</span>
                            <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Official Orbix Security & Score Engine Update" />
                        </label>

                        <label className="ob-field">
                            <span>Message Body (Markdown — sanitized strictly before render)</span>
                            <textarea required rows={6} value={form.bodyMarkdown} onChange={(e) => setForm({ ...form, bodyMarkdown: e.target.value })} placeholder="Write Markdown using headings, lists and safe https:// links…" />
                        </label>

                        <div className="ob-form-grid">
                            <label className="ob-field"><span>CTA Button Label (Optional)</span><input value={form.ctaLabel} onChange={(e) => setForm({ ...form, ctaLabel: e.target.value })} placeholder="Review Security Settings" /></label>
                            <label className="ob-field"><span>CTA URL (/internal or https://)</span><input value={form.ctaUrl} onChange={(e) => setForm({ ...form, ctaUrl: e.target.value })} placeholder="/settings" /></label>
                        </div>

                        <div className="pm-panel space-y-2 text-xs">
                            <div className="flex justify-between items-center">
                                <span className="font-semibold flex items-center gap-1.5"><Users className="h-3.5 w-3.5" /> Audience Targeting (All 3 Account Types)</span>
                                <button type="button" className="pm-button" onClick={() => void handleEstimate()}>Estimate Reach</button>
                            </div>
                            <div className="flex flex-wrap gap-3">
                                {(["personal", "club", "educator"] as const).map((t) => (
                                    <label key={t} className="flex items-center gap-1.5">
                                        <input type="checkbox" checked={form.accountTypes.includes(t)} onChange={() => toggleAccountType(t)} />
                                        <span className="capitalize">{t === "educator" ? "Creator / Educator" : t}</span>
                                    </label>
                                ))}
                                <label className="flex items-center gap-1.5">
                                    <input type="checkbox" checked={form.verifiedOnly} onChange={(e) => setForm({ ...form, verifiedOnly: e.target.checked })} />
                                    Verified accounts only
                                </label>
                                <label className="flex items-center gap-1.5">
                                    <input type="checkbox" checked={form.marketplaceBuyersOnly} onChange={(e) => setForm({ ...form, marketplaceBuyersOnly: e.target.checked })} />
                                    Marketplace buyers
                                </label>
                            </div>
                            {audienceEstimate && (
                                <div className="ob-badge-accent px-2.5 py-1.5 rounded text-xs">
                                    Estimated reach: <strong>{audienceEstimate.eligibleCount}</strong> eligible ({audienceEstimate.byAccountType.personal} personal · {audienceEstimate.byAccountType.club} club · {audienceEstimate.byAccountType.educator} creator) · {audienceEstimate.suppressedCount} suppressed by user prefs/caps.
                                </div>
                            )}
                        </div>

                        <div className="pm-panel space-y-2 text-xs">
                            <span className="font-semibold block">Delivery Channels</span>
                            <div className="flex flex-wrap gap-3">
                                {(["in_app_notification", "official_feed", "platform_banner", "announcement_modal", "email"] as const).map((ch) => (
                                    <label key={ch} className="flex items-center gap-1.5">
                                        <input type="checkbox" checked={form.channels.includes(ch)} onChange={() => toggleChannel(ch)} />
                                        {ch.replace(/_/g, " ")}
                                    </label>
                                ))}
                            </div>
                        </div>

                        <div className="ob-form-grid">
                            <label className="ob-field"><span>Schedule For (Optional UTC/Local ISO)</span><input type="datetime-local" value={form.scheduledFor} onChange={(e) => setForm({ ...form, scheduledFor: e.target.value })} /></label>
                            <label className="ob-field"><span>Expires At (Optional)</span><input type="datetime-local" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} /></label>
                        </div>

                        <div className="flex flex-wrap gap-2 justify-end pt-2">
                            <button type="button" className="pm-button" onClick={() => void handleSaveDraft()}>Save Draft Revision</button>
                            {editingId && (
                                <button type="button" className="pm-button" onClick={() => void sendAnnouncementTestPreviewApi(editingId).then((r) => setBanner(r.note || "Test preview sent to admin inbox."))}>
                                    <Mail className="h-3.5 w-3.5" /> Test Email Preview
                                </button>
                            )}
                            {form.scheduledFor && (
                                <button type="button" className="pm-button" onClick={() => void handlePublishOrSchedule("schedule")}>
                                    Schedule Broadcast
                                </button>
                            )}
                            <button type="button" className="pm-button ob-btn-primary" onClick={() => void handlePublishOrSchedule("publish_now")}>
                                <Send className="h-3.5 w-3.5" /> Publish Now
                            </button>
                        </div>
                    </div>

                    {/* LIVE DESKTOP / MOBILE LIGHT / DARK PREVIEW */}
                    <aside className="pm-panel pm-stack">
                        <div className="flex items-center justify-between gap-2">
                            <h2>Live Sanitized Preview</h2>
                            <div className="flex gap-1.5">
                                <button type="button" className="pm-button" onClick={() => setPreviewViewport((v) => (v === "desktop" ? "mobile" : "desktop"))}>
                                    {previewViewport === "desktop" ? <Smartphone className="h-3.5 w-3.5" /> : <Monitor className="h-3.5 w-3.5" />}
                                    {previewViewport === "desktop" ? "Mobile" : "Desktop"}
                                </button>
                                <button type="button" className="pm-button" onClick={() => setPreviewDark((d) => !d)}>
                                    {previewDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                                    {previewDark ? "Light" : "Dark"}
                                </button>
                            </div>
                        </div>

                        <div className="ob-preview-frame" data-viewport={previewViewport} data-theme={previewDark ? "dark" : "light"}>
                            <div className="flex items-center justify-between gap-2 mb-2">
                                <span className="ob-badge ob-badge-accent"><Sparkles className="h-3 w-3" /> Orbix Official Notice</span>
                                <BusinessStatusBadge status={form.severity} />
                            </div>
                            <h3 className="text-base font-bold mb-2">{form.title || "Official Platform Headline"}</h3>
                            <SafeOfficialHtml html={previewHtml} className="text-xs opacity-90" />
                            {form.ctaLabel && (
                                <div className="mt-4">
                                    <span className="inline-block rounded-md px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white">
                                        {form.ctaLabel}
                                    </span>
                                </div>
                            )}
                        </div>
                    </aside>
                </section>
            )}

            <AdminMfaConfirmDialog
                open={Boolean(mfaPublishId)}
                title="Authorize Broad Official Broadcast"
                description="Sending external emails to broad platform audiences requires peer approval on the current revision plus password and TOTP confirmation."
                confirmLabel="Confirm & Broadcast"
                busy={mfaBusy}
                error={mfaError}
                onClose={() => { setMfaPublishId(null); setMfaError(null); }}
                onSubmit={(pw, code) => void handleMfaConfirmPublish(pw, code)}
            />
        </div>
    );
}
