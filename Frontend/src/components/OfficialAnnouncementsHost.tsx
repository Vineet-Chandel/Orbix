import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { AlertTriangle, Bell, ExternalLink, Info, ShieldAlert, SlidersHorizontal, X } from "lucide-react";
import { buildApiUrl } from "../api/apiClient";

export type OfficialViewerAudience = "personal" | "club" | "educator";

interface OfficialAnnouncementItem {
    id: string;
    sourceBadge: string;
    title: string;
    bodyHtml: string;
    announcementType: string;
    severity: "info" | "warning" | "critical";
    communicationClass: "essential" | "product" | "marketing";
    channels: string[];
    ctaLabel: string | null;
    ctaUrl: string | null;
    dismissible: boolean;
    priority: number;
    publishedAt: string | null;
    isRead: boolean;
    isDismissed: boolean;
}

interface OfficialPrefs {
    marketingEmailsEnabled: boolean;
    productUpdatesEnabled: boolean;
    inAppBannersEnabled: boolean;
    maxWeeklyMarketingNotices: number;
}

function SafeOfficialBody({ html }: { html: string }) {
    const clean = useMemo(() => {
        if (typeof window === "undefined") return html;
        return DOMPurify.sanitize(html, {
            ALLOWED_TAGS: ["p", "h3", "h4", "strong", "em", "code", "ul", "ol", "li", "a", "br"],
            ALLOWED_ATTR: ["href", "target", "rel"],
            ALLOW_ARIA_ATTR: false,
            ALLOW_DATA_ATTR: false,
            KEEP_CONTENT: false,
        });
    }, [html]);

    return (
        <div
            className="text-xs leading-relaxed [&_a]:underline [&_a]:font-bold [&_ul]:list-disc [&_ul]:pl-4"
            dangerouslySetInnerHTML={{ __html: clean }}
        />
    );
}

/**
 * Displays Official Orbix Platform Communications (banners, modals, feed drawer, and opt-out prefs)
 * inside Personal, Club, and Educator workspaces without ever mixing with club_announcements.
 */
export function OfficialAnnouncementsHost({ audience }: { audience: OfficialViewerAudience }) {
    const [banners, setBanners] = useState<OfficialAnnouncementItem[]>([]);
    const [modals, setModals] = useState<OfficialAnnouncementItem[]>([]);
    const [announcements, setAnnouncements] = useState<OfficialAnnouncementItem[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [prefs, setPrefs] = useState<OfficialPrefs>({
        marketingEmailsEnabled: true,
        productUpdatesEnabled: true,
        inAppBannersEnabled: true,
        maxWeeklyMarketingNotices: 3,
    });
    const [feedOpen, setFeedOpen] = useState(false);
    const [prefsOpen, setPrefsOpen] = useState(false);

    const modalRef = useRef<HTMLDialogElement | null>(null);
    const activeModal = modals[0] ?? null;

    const apiPath = useCallback(
        (suffix: string) =>
            audience === "educator"
                ? buildApiUrl(`/announcements/official${suffix}`)
                : `/api/announcements/official${suffix}`,
        [audience],
    );

    const requestHeaders = useMemo(
        () => ({
            "Content-Type": "application/json",
            ...(audience === "educator" ? { "X-Orbix-Educator": "1" } : {}),
        }),
        [audience],
    );

    const loadAnnouncements = useCallback(async () => {
        try {
            const res = await fetch(apiPath(""), {
                method: "GET",
                credentials: "include",
                headers: requestHeaders,
            });
            if (!res.ok) return;
            const data = await res.json();
            if (!data?.success) return;
            setBanners(Array.isArray(data.banners) ? data.banners : []);
            setModals(Array.isArray(data.modals) ? data.modals : []);
            setAnnouncements(Array.isArray(data.announcements) ? data.announcements : []);
            setUnreadCount(Number(data.unreadCount ?? 0));
            if (data.preferences) setPrefs(data.preferences);
        } catch {
            // Non-blocking platform notice bar
        }
    }, [apiPath, requestHeaders]);

    useEffect(() => {
        void loadAnnouncements();
    }, [loadAnnouncements]);

    useEffect(() => {
        const dialog = modalRef.current;
        if (!dialog) return;
        if (activeModal && !dialog.open) dialog.showModal();
        else if (!activeModal && dialog.open) dialog.close();
    }, [activeModal]);

    const recordEvent = async (id: string, eventType: "impression" | "read" | "dismiss" | "cta_click", channel: string) => {
        try {
            await fetch(apiPath(`/${encodeURIComponent(id)}/event`), {
                method: "POST",
                credentials: "include",
                headers: requestHeaders,
                body: JSON.stringify({ eventType, channel }),
            });
        } catch {
            // ignore non-critical telemetry failure
        }
        if (eventType === "dismiss") {
            setBanners((prev) => prev.filter((b) => b.id !== id));
            setModals((prev) => prev.filter((m) => m.id !== id));
            setAnnouncements((prev) => prev.map((a) => (a.id === id ? { ...a, isDismissed: true, isRead: true } : a)));
            setUnreadCount((c) => Math.max(0, c - 1));
        } else if (eventType === "read") {
            setAnnouncements((prev) => prev.map((a) => (a.id === id ? { ...a, isRead: true } : a)));
            setUnreadCount((c) => Math.max(0, c - 1));
        }
    };

    const savePrefs = async (next: OfficialPrefs) => {
        setPrefs(next);
        try {
            await fetch(apiPath("/preferences"), {
                method: "PUT",
                credentials: "include",
                headers: requestHeaders,
                body: JSON.stringify(next),
            });
        } catch {
            // ignore
        }
    };

    if (banners.length === 0 && modals.length === 0 && announcements.length === 0) {
        return null;
    }

    const severityStyle = (sev: OfficialAnnouncementItem["severity"]) => {
        if (sev === "critical") return "bg-rose-100 border-black text-rose-950";
        if (sev === "warning") return "bg-[#FFE566] border-black text-black";
        return "bg-sky-100 border-black text-sky-950";
    };

    return (
        <div className="px-3 pt-2.5 sm:px-5 space-y-2 shrink-0">
            {/* Compact Official Communications Status Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-black bg-white px-3 py-1.5 shadow-[2px_2px_0px_#000] text-xs">
                <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-md bg-black px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#FFE566]">
                        <Bell className="h-3 w-3" aria-hidden="true" />
                        Orbix Official
                    </span>
                    <span className="font-bold text-neutral-800">
                        {announcements.length} platform notice{announcements.length === 1 ? "" : "s"}
                        {unreadCount > 0 ? ` (${unreadCount} unread)` : ""}
                    </span>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setPrefsOpen((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg border border-black bg-[#FAF6EE] px-2 py-0.5 text-[11px] font-bold hover:bg-neutral-100 cursor-pointer"
                    >
                        <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                        Preferences
                    </button>
                    <button
                        type="button"
                        onClick={() => setFeedOpen((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg border border-black bg-[#FFE566] px-2.5 py-0.5 text-[11px] font-black hover:bg-[#ffe043] cursor-pointer"
                    >
                        {feedOpen ? "Hide Notices" : "View All Official Notices"}
                    </button>
                </div>
            </div>

            {/* Active Platform Banners */}
            {banners.map((b) => (
                <div
                    key={b.id}
                    className={`rounded-xl border-2 p-3 shadow-[3px_3px_0px_#000] flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${severityStyle(b.severity)}`}
                    role="region"
                    aria-label={b.title}
                >
                    <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                            {b.severity === "critical" ? (
                                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                            ) : b.severity === "warning" ? (
                                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            ) : (
                                <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
                            )}
                            <span className="px-1.5 py-0.2 rounded bg-black text-white text-[9px] font-mono uppercase">
                                {b.sourceBadge}
                            </span>
                            <strong className="text-xs sm:text-sm font-black truncate">{b.title}</strong>
                        </div>
                        <SafeOfficialBody html={b.bodyHtml} />
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        {b.ctaLabel && b.ctaUrl && (
                            <a
                                href={b.ctaUrl}
                                onClick={() => void recordEvent(b.id, "cta_click", "platform_banner")}
                                className="inline-flex items-center gap-1 rounded-lg border-2 border-black bg-white px-2.5 py-1 text-xs font-black text-black hover:bg-neutral-100"
                            >
                                {b.ctaLabel}
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                        )}
                        {b.dismissible && (
                            <button
                                type="button"
                                aria-label={`Dismiss ${b.title}`}
                                onClick={() => void recordEvent(b.id, "dismiss", "platform_banner")}
                                className="rounded-lg border-2 border-black bg-white p-1 hover:bg-neutral-100 cursor-pointer"
                            >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                </div>
            ))}

            {/* Preferences Panel */}
            {prefsOpen && (
                <div className="rounded-xl border-2 border-black bg-white p-3.5 shadow-[3px_3px_0px_#000] text-xs space-y-2">
                    <div className="flex items-center justify-between">
                        <strong className="font-black uppercase tracking-wide text-[11px]">Official Communication Preferences ({audience})</strong>
                        <button type="button" onClick={() => setPrefsOpen(false)} className="underline font-bold cursor-pointer">Close</button>
                    </div>
                    <div className="flex flex-wrap gap-4">
                        <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                            <input
                                type="checkbox"
                                checked={prefs.marketingEmailsEnabled}
                                onChange={(e) => void savePrefs({ ...prefs, marketingEmailsEnabled: e.target.checked })}
                            />
                            Product & Marketplace emails
                        </label>
                        <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                            <input
                                type="checkbox"
                                checked={prefs.productUpdatesEnabled}
                                onChange={(e) => void savePrefs({ ...prefs, productUpdatesEnabled: e.target.checked })}
                            />
                            Platform release notices
                        </label>
                        <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                            <input
                                type="checkbox"
                                checked={prefs.inAppBannersEnabled}
                                onChange={(e) => void savePrefs({ ...prefs, inAppBannersEnabled: e.target.checked })}
                            />
                            Non-essential workspace banners
                        </label>
                    </div>
                    <p className="text-[11px] text-neutral-600">Essential security alerts and service incident advisories remain delivered for account safety.</p>
                </div>
            )}

            {/* Full Official Feed Drawer */}
            {feedOpen && (
                <div className="rounded-xl border-2 border-black bg-[#FAF6EE] p-3.5 shadow-[3px_3px_0px_#000] space-y-2.5 max-h-72 overflow-y-auto">
                    {announcements.map((a) => (
                        <div key={a.id} className="rounded-lg border-2 border-black bg-white p-3 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <span className="px-1.5 py-0.5 rounded bg-black text-[#FFE566] text-[9px] font-black uppercase">Orbix Official</span>
                                    <strong className="text-xs font-black">{a.title}</strong>
                                </div>
                                <div className="flex items-center gap-2 text-[11px]">
                                    {!a.isRead && (
                                        <button
                                            type="button"
                                            onClick={() => void recordEvent(a.id, "read", "official_feed")}
                                            className="px-2 py-0.5 rounded border border-black bg-[#a2ff86] font-bold cursor-pointer"
                                        >
                                            Mark read
                                        </button>
                                    )}
                                    <span className="font-mono text-neutral-500">
                                        {a.publishedAt ? new Date(a.publishedAt).toLocaleDateString() : ""}
                                    </span>
                                </div>
                            </div>
                            <SafeOfficialBody html={a.bodyHtml} />
                        </div>
                    ))}
                </div>
            )}

            {/* High-Priority Modal Notice */}
            <dialog
                ref={modalRef}
                className="m-auto w-[min(92vw,34rem)] rounded-2xl border-2 border-black bg-white p-5 shadow-[6px_6px_0px_#000] overscroll-contain backdrop:bg-black/50"
                onClose={() => {
                    if (activeModal?.dismissible) void recordEvent(activeModal.id, "dismiss", "announcement_modal");
                }}
            >
                {activeModal && (
                    <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <span className="px-2 py-0.5 rounded bg-black text-[#FFE566] text-[10px] font-black uppercase">
                                {activeModal.sourceBadge} · {activeModal.announcementType.replace(/_/g, " ")}
                            </span>
                            {activeModal.dismissible && (
                                <button
                                    type="button"
                                    onClick={() => void recordEvent(activeModal.id, "dismiss", "announcement_modal")}
                                    className="rounded-lg border-2 border-black p-1 cursor-pointer"
                                    aria-label="Close official announcement modal"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>
                        <h3 className="text-lg font-semibold text-black">{activeModal.title}</h3>
                        <SafeOfficialBody html={activeModal.bodyHtml} />
                        <div className="flex justify-end gap-2 pt-2">
                            {activeModal.ctaLabel && activeModal.ctaUrl && (
                                <a
                                    href={activeModal.ctaUrl}
                                    onClick={() => void recordEvent(activeModal.id, "cta_click", "announcement_modal")}
                                    className="px-3 py-1.5 rounded-xl border-2 border-black bg-[#FFE566] text-xs font-black text-black"
                                >
                                    {activeModal.ctaLabel}
                                </a>
                            )}
                            {activeModal.dismissible && (
                                <button
                                    type="button"
                                    onClick={() => void recordEvent(activeModal.id, "dismiss", "announcement_modal")}
                                    className="px-3 py-1.5 rounded-xl border-2 border-black bg-white text-xs font-black text-black cursor-pointer"
                                >
                                    Acknowledge
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </dialog>
        </div>
    );
}
