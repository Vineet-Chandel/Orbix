import React, { useEffect, useState, useCallback, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
    Calendar,
    Users,
    UserCheck,
    CheckCircle2,
    CheckCheck,
    FileText,
    Ban,
    TrendingUp,
    Search,
    RefreshCw,
    ChevronRight,
    AlertCircle,
    Filter,
    X,
    Eye,
} from "lucide-react";
import {
    fetchEventTrackingOverview,
    type EventTrackingOverviewResponse,
} from "../../api/clubAnalyticsApi";
import type { ClubEvent, ClubEventFilter } from "../../store/clubEventsSlice";
import { NeoSelect } from "../../components/NeoSelect";
import { IndividualEventAnalyticsView } from "./EventTracking/IndividualEventAnalyticsView";
import {
    formatEventDateInTimezone,
    formatPercent,
    getEventStatusMeta,
} from "./EventTracking/analyticsFormatters";

interface ClubEventAnalyticsSectionProps {
    clubId?: string;
    events: ClubEvent[];
    currentFilter: ClubEventFilter;
    onSelectFilter: (filter: ClubEventFilter) => void;
}

export const ClubEventAnalyticsSection: React.FC<ClubEventAnalyticsSectionProps> = ({
    clubId,
    events = [],
    currentFilter,
    onSelectFilter,
}) => {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const selectedEventId = searchParams.get("eventId") || null;

    const [viewMode, setViewMode] = useState<"tracking" | "visual" | "table">("tracking");
    const [overviewData, setOverviewData] = useState<EventTrackingOverviewResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [statusFilter, setStatusFilter] = useState("all");
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [searchInput, setSearchInput] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(searchInput), 250);
        return () => clearTimeout(timer);
    }, [searchInput]);

    const loadOverview = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetchEventTrackingOverview({
                clubId,
                status: statusFilter,
                startDate: startDate || undefined,
                endDate: endDate || undefined,
                search: debouncedSearch || undefined,
            });
            setOverviewData(res);
        } catch (err: any) {
            setError(err?.message || "Failed to load event tracking overview.");
        } finally {
            setLoading(false);
        }
    }, [clubId, statusFilter, startDate, endDate, debouncedSearch]);

    useEffect(() => {
        void loadOverview();
    }, [loadOverview]);

    const handleSelectEvent = (eventId: string) => {
        setSearchParams((prev) => {
            const next = new URLSearchParams(prev);
            if (eventId) {
                next.set("eventId", eventId);
            } else {
                next.delete("eventId");
            }
            return next;
        });
    };

    const handleClearFilters = () => {
        setStatusFilter("all");
        setStartDate("");
        setEndDate("");
        setSearchInput("");
        setDebouncedSearch("");
    };

    const hasActiveFilters =
        statusFilter !== "all" || Boolean(startDate) || Boolean(endDate) || Boolean(debouncedSearch.trim());

    const trackedEvents = useMemo(() => overviewData?.events || [], [overviewData]);

    // Preserved Stage Counts & Last 4 Months Visual Chart Calculations
    const publishedEvents = useMemo(() => events.filter((e) => e.status === "published"), [events]);
    const completedEvents = useMemo(() => events.filter((e) => e.status === "completed"), [events]);
    const draftEvents = useMemo(() => events.filter((e) => e.status === "draft"), [events]);
    const cancelledEvents = useMemo(() => events.filter((e) => e.status === "cancelled"), [events]);

    const totalSessions = events.length;
    const publishedPct = totalSessions > 0 ? Math.round((publishedEvents.length / totalSessions) * 100) : 0;
    const completedPct = totalSessions > 0 ? Math.round((completedEvents.length / totalSessions) * 100) : 0;
    const draftPct = totalSessions > 0 ? Math.round((draftEvents.length / totalSessions) * 100) : 0;
    const cancelledPct = totalSessions > 0 ? Math.round((cancelledEvents.length / totalSessions) * 100) : 0;

    const last4MonthsData = useMemo(() => {
        const now = new Date();
        const months = [];

        for (let i = 3; i >= 0; i--) {
            const targetDate = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const year = targetDate.getFullYear();
            const monthIndex = targetDate.getMonth();
            const monthShort = targetDate.toLocaleString("default", { month: "short" });
            const monthKey = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;

            const monthEvents = events.filter((e) => {
                const dateStr = e.startsAt || e.createdAt;
                if (!dateStr) return false;
                const d = new Date(dateStr);
                return d.getFullYear() === year && d.getMonth() === monthIndex;
            });

            const sessionCount = monthEvents.length;
            const regCount = monthEvents.reduce((acc, e) => acc + (Number(e.registrationsCount) || 0), 0);
            const attCount = monthEvents.reduce((acc, e) => acc + (Number(e.attendeesCount) || 0), 0);

            months.push({
                monthKey,
                label: monthShort.toUpperCase(),
                year,
                sessionCount,
                regCount,
                attCount,
            });
        }

        const maxVal = Math.max(
            ...months.map((m) => Math.max(m.sessionCount, m.regCount, m.attCount, 1))
        );

        return { months, maxVal };
    }, [events]);

    return (
        <div className="min-w-0 space-y-6">
            {/* Page Header */}
            <header className="flex flex-col items-start justify-between gap-4 border-b-2 border-black/55 pb-5 lg:flex-row lg:items-center">
                <div className="space-y-1">
                    <div className="flex items-center gap-3">
                        <span className="orbix-page-heading-icon orbix-page-heading-icon--club-dashboard flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl border-2 border-black bg-[#38BDF8] text-black shadow-[2px_2px_0px_#000]">
                            <TrendingUp aria-hidden="true" className="h-4 w-4 sm:h-[18px] sm:w-[18px] stroke-[2.5]" />
                        </span>
                        <h1 className="text-2xl font-semibold tracking-tight text-black sm:text-3xl">
                            Event Tracking &amp; Analytics
                        </h1>
                    </div>
                    <p className="text-xs font-bold text-neutral-600">
                        Track club-wide performance, inspect individual event analytics, or explore session lifecycle charts.
                    </p>
                </div>

                {!selectedEventId && (
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <div
                            role="group"
                            aria-label="Analytics view"
                            className="inline-flex max-w-full items-center rounded-2xl border-2 border-black bg-white p-1 shadow-[2px_2px_0px_#000]"
                        >
                            {(
                                [
                                    ["tracking", "Event Tracking"],
                                    ["visual", "Visual Charts"],
                                    ["table", "Event-Wise Matrix"],
                                ] as const
                            ).map(([mode, label]) => (
                                <button
                                    key={mode}
                                    type="button"
                                    aria-pressed={viewMode === mode}
                                    onClick={() => setViewMode(mode)}
                                    className="cursor-pointer rounded-xl border-2 border-transparent px-3 py-1.5 text-xs font-black text-neutral-600 transition-colors hover:text-black aria-pressed:border-black aria-pressed:bg-[#a2ff86] aria-pressed:text-black"
                                >
                                    {label}
                                </button>
                            ))}
                        </div>

                        {trackedEvents.length > 0 && (
                            <div className="w-52">
                                <NeoSelect
                                    value=""
                                    onChange={(val) => {
                                        if (val) handleSelectEvent(val);
                                    }}
                                    placeholder="Inspect event..."
                                    size="sm"
                                    options={trackedEvents.map((ev) => ({
                                        value: ev.eventId,
                                        label: ev.title,
                                    }))}
                                />
                            </div>
                        )}

                        <button
                            type="button"
                            onClick={() => void loadOverview()}
                            disabled={loading}
                            aria-label="Refresh event tracking"
                            className="p-2 rounded-xl bg-white hover:bg-neutral-100 border-2 border-black text-black shadow-[2px_2px_0px_#000] cursor-pointer"
                        >
                            <RefreshCw className={`w-4 h-4 stroke-[2.5] ${loading ? "animate-spin" : ""}`} />
                        </button>
                    </div>
                )}
            </header>

            {selectedEventId ? (
                <IndividualEventAnalyticsView
                    eventId={selectedEventId}
                    clubId={clubId}
                    eventsList={trackedEvents}
                    onSelectEvent={handleSelectEvent}
                    onBack={() => handleSelectEvent("")}
                />
            ) : (
                <>
                    {/* Backend-Aggregated KPI Overview Strip */}
                    {loading && !overviewData ? (
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3" aria-busy="true">
                            {Array.from({ length: 5 }).map((_, i) => (
                                <div
                                    key={i}
                                    className="h-28 rounded-2xl bg-white border-2 border-black animate-pulse"
                                />
                            ))}
                        </div>
                    ) : error ? (
                        <div
                            role="alert"
                            className="p-6 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                            <div className="flex items-center gap-2 text-xs font-bold text-rose-900">
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                <span>{error}</span>
                            </div>
                            <button
                                type="button"
                                onClick={() => void loadOverview()}
                                className="px-3.5 py-2 rounded-xl bg-[#a2ff86] border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer self-start sm:self-auto"
                            >
                                Retry
                            </button>
                        </div>
                    ) : overviewData ? (
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                            <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000]">
                                <div className="flex items-center justify-between text-neutral-500">
                                    <span className="text-[10px] font-black uppercase tracking-wider">
                                        Total Events
                                    </span>
                                    <Calendar className="w-4 h-4" />
                                </div>
                                <div className="text-2xl sm:text-3xl font-black text-black mt-1.5">
                                    {overviewData.overview.totalEvents}
                                </div>
                                <p className="text-[11px] font-bold text-neutral-600 mt-1 truncate">
                                    {overviewData.overview.upcomingEvents} upcoming ·{" "}
                                    {overviewData.overview.completedEvents} completed
                                </p>
                            </div>

                            <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000]">
                                <div className="flex items-center justify-between text-sky-800">
                                    <span className="text-[10px] font-black uppercase tracking-wider">
                                        Registrations
                                    </span>
                                    <Users className="w-4 h-4 text-sky-700" />
                                </div>
                                <div className="text-2xl sm:text-3xl font-black text-black mt-1.5">
                                    {overviewData.overview.totalRegistrations}
                                </div>
                                <p className="text-[11px] font-bold text-neutral-600 mt-1 truncate">
                                    {overviewData.overview.totalCancelledRegistrations} withdrawn
                                </p>
                            </div>

                            <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000]">
                                <div className="flex items-center justify-between text-emerald-800">
                                    <span className="text-[10px] font-black uppercase tracking-wider">
                                        Confirmed
                                    </span>
                                    <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                                </div>
                                <div className="text-2xl sm:text-3xl font-black text-black mt-1.5">
                                    {overviewData.overview.totalConfirmedParticipants}
                                </div>
                                <p className="text-[11px] font-bold text-neutral-600 mt-1 truncate">
                                    Accepted &amp; checked-in
                                </p>
                            </div>

                            <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000]">
                                <div className="flex items-center justify-between text-neutral-700">
                                    <span className="text-[10px] font-black uppercase tracking-wider">
                                        Checked-In
                                    </span>
                                    <UserCheck className="w-4 h-4 text-emerald-700" />
                                </div>
                                <div className="text-2xl sm:text-3xl font-black text-black mt-1.5">
                                    {overviewData.overview.totalCheckedInParticipants}
                                </div>
                                <p className="text-[11px] font-bold text-neutral-600 mt-1 truncate">
                                    Verified attendance
                                </p>
                            </div>

                            <div className="p-4 rounded-2xl bg-[#FFE566] border-2 border-black shadow-[3px_3px_0px_#000] col-span-2 sm:col-span-1">
                                <div className="flex items-center justify-between text-black">
                                    <span className="text-[10px] font-black uppercase tracking-wider">
                                        Attendance Rate
                                    </span>
                                    <TrendingUp className="w-4 h-4" />
                                </div>
                                <div className="text-2xl sm:text-3xl font-black text-black mt-1.5">
                                    {formatPercent(overviewData.overview.overallAttendanceRate)}
                                </div>
                                <p className="text-[11px] font-bold text-neutral-800 mt-1 truncate">
                                    Across confirmed participants
                                </p>
                            </div>
                        </div>
                    ) : null}

                    {/* MODE: VISUAL CHARTS (Preserved 4-Month Trend + Session Lifecycle Breakdown) */}
                    {viewMode === "visual" && (
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                            <div className="lg:col-span-7 p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4 flex flex-col justify-between">
                                <div>
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            <div className="w-2.5 h-2.5 rounded-full bg-[#38BDF8] border border-black" />
                                            <h3 className="font-semibold text-sm text-black">
                                                Last 4 Months Activity &amp; RSVPs
                                            </h3>
                                        </div>
                                        <span className="text-[11px] font-bold text-neutral-500">
                                            {last4MonthsData.months[0]?.label} – {last4MonthsData.months[3]?.label}{" "}
                                            {last4MonthsData.months[3]?.year}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-neutral-600 font-medium mt-1">
                                        Monthly comparison of sessions organized, student registrations, and verified attendees.
                                    </p>
                                </div>

                                <div className="pt-4 pb-2">
                                    <div className="grid grid-cols-4 gap-3 sm:gap-4 items-end h-48 border-b-2 border-black px-2 sm:px-4">
                                        {last4MonthsData.months.map((m) => {
                                            const sessionHeight = Math.max(
                                                (m.sessionCount / last4MonthsData.maxVal) * 100,
                                                m.sessionCount > 0 ? 12 : 4
                                            );
                                            const regHeight = Math.max(
                                                (m.regCount / last4MonthsData.maxVal) * 100,
                                                m.regCount > 0 ? 14 : 4
                                            );
                                            const attHeight = Math.max(
                                                (m.attCount / last4MonthsData.maxVal) * 100,
                                                m.attCount > 0 ? 12 : 4
                                            );

                                            return (
                                                <div
                                                    key={m.monthKey}
                                                    className="flex flex-col items-center justify-end h-full group relative"
                                                >
                                                    <div className="opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none absolute -top-12 z-20 bg-black text-white text-[10px] font-bold px-2.5 py-1 rounded-lg shadow-lg whitespace-nowrap">
                                                        <div>{m.label} {m.year}</div>
                                                        <div className="text-[#a2ff86]">Sessions: {m.sessionCount}</div>
                                                        <div className="text-[#38BDF8]">
                                                            RSVPs: {m.regCount} · Attended: {m.attCount}
                                                        </div>
                                                    </div>

                                                    <div className="w-full flex items-end justify-center gap-1 sm:gap-1.5 h-full pb-1">
                                                        <div className="flex-1 max-w-[22px] flex flex-col items-center justify-end h-full">
                                                            <div
                                                                className="w-full bg-[#a2ff86] border-2 border-black rounded-t-md shadow-[1px_1px_0px_#000] transition-all duration-300"
                                                                style={{ height: `${sessionHeight}%` }}
                                                            />
                                                        </div>
                                                        <div className="flex-1 max-w-[22px] flex flex-col items-center justify-end h-full">
                                                            <div
                                                                className="w-full bg-[#38BDF8] border-2 border-black rounded-t-md shadow-[1px_1px_0px_#000] transition-all duration-300"
                                                                style={{ height: `${regHeight}%` }}
                                                            />
                                                        </div>
                                                        <div className="flex-1 max-w-[22px] flex flex-col items-center justify-end h-full">
                                                            <div
                                                                className="w-full bg-emerald-300 border-2 border-black rounded-t-md shadow-[1px_1px_0px_#000] transition-all duration-300"
                                                                style={{ height: `${attHeight}%` }}
                                                            />
                                                        </div>
                                                    </div>

                                                    <span className="mt-2 text-[10px] sm:text-xs font-black text-black">
                                                        {m.label}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-[11px] font-bold border-t border-black/10">
                                    <div className="flex items-center gap-4 flex-wrap">
                                        <div className="flex items-center gap-1.5">
                                            <div className="w-3 h-3 rounded-xs bg-[#a2ff86] border border-black" />
                                            <span className="text-neutral-700">Sessions</span>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <div className="w-3 h-3 rounded-xs bg-[#38BDF8] border border-black" />
                                            <span className="text-neutral-700">Registrations</span>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <div className="w-3 h-3 rounded-xs bg-emerald-300 border border-black" />
                                            <span className="text-neutral-700">Attendees</span>
                                        </div>
                                    </div>
                                    <span className="text-[10px] text-neutral-400 font-bold">
                                        Hover bar to view exact counts
                                    </span>
                                </div>
                            </div>

                            {/* Preserved Stage Comparison & Clickable Stage Filter Cards */}
                            <div className="lg:col-span-5 p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4 flex flex-col justify-between">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <div className="w-2.5 h-2.5 rounded-full bg-[#FFE566] border border-black" />
                                        <h3 className="font-semibold text-sm text-black">
                                            Session Lifecycle Breakdown
                                        </h3>
                                    </div>
                                    <p className="text-[11px] text-neutral-600 font-medium mt-1">
                                        Current distribution across all 4 stages of the session workflow.
                                    </p>
                                </div>

                                <div className="space-y-1.5">
                                    <div className="w-full h-6 rounded-xl border-2 border-black overflow-hidden flex bg-neutral-100 shadow-[1.5px_1.5px_0px_#000]">
                                        {publishedPct > 0 && (
                                            <div
                                                className="bg-emerald-300 h-full border-r border-black/40 transition-all flex items-center justify-center text-[10px] font-black text-black"
                                                style={{ width: `${publishedPct}%` }}
                                                title={`Published (Live): ${publishedEvents.length} (${publishedPct}%)`}
                                            >
                                                {publishedPct >= 15 ? `${publishedPct}%` : ""}
                                            </div>
                                        )}
                                        {completedPct > 0 && (
                                            <div
                                                className="bg-sky-300 h-full border-r border-black/40 transition-all flex items-center justify-center text-[10px] font-black text-black"
                                                style={{ width: `${completedPct}%` }}
                                                title={`Completed: ${completedEvents.length} (${completedPct}%)`}
                                            >
                                                {completedPct >= 15 ? `${completedPct}%` : ""}
                                            </div>
                                        )}
                                        {draftPct > 0 && (
                                            <div
                                                className="bg-amber-300 h-full border-r border-black/40 transition-all flex items-center justify-center text-[10px] font-black text-black"
                                                style={{ width: `${draftPct}%` }}
                                                title={`Drafts: ${draftEvents.length} (${draftPct}%)`}
                                            >
                                                {draftPct >= 15 ? `${draftPct}%` : ""}
                                            </div>
                                        )}
                                        {cancelledPct > 0 && (
                                            <div
                                                className="bg-rose-300 h-full transition-all flex items-center justify-center text-[10px] font-black text-black"
                                                style={{ width: `${cancelledPct}%` }}
                                                title={`Cancelled: ${cancelledEvents.length} (${cancelledPct}%)`}
                                            >
                                                {cancelledPct >= 15 ? `${cancelledPct}%` : ""}
                                            </div>
                                        )}
                                        {totalSessions === 0 && (
                                            <div className="w-full h-full flex items-center justify-center text-[10px] font-bold text-neutral-400">
                                                No sessions scheduled yet
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => onSelectFilter(currentFilter === "published" ? "all" : "published")}
                                        className={`p-3 rounded-xl border-2 text-left cursor-pointer transition-all ${
                                            currentFilter === "published"
                                                ? "bg-emerald-300 border-black shadow-[2.5px_2.5px_0px_#000] font-black"
                                                : "bg-emerald-50/80 hover:bg-emerald-100/80 border-black/40 shadow-[1px_1px_0px_#000]"
                                        }`}
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-black uppercase text-emerald-900">
                                                Live Stage
                                            </span>
                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 stroke-[2.5]" />
                                        </div>
                                        <div className="flex items-baseline justify-between mt-1.5">
                                            <span className="text-xl font-black text-black">{publishedEvents.length}</span>
                                            <span className="text-[10px] font-bold text-emerald-800">{publishedPct}%</span>
                                        </div>
                                        <div className="text-[9px] font-bold text-emerald-900/70 mt-0.5 truncate">
                                            Open for RSVP
                                        </div>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => onSelectFilter(currentFilter === "completed" ? "all" : "completed")}
                                        className={`p-3 rounded-xl border-2 text-left cursor-pointer transition-all ${
                                            currentFilter === "completed"
                                                ? "bg-sky-300 border-black shadow-[2.5px_2.5px_0px_#000] font-black"
                                                : "bg-sky-50/80 hover:bg-sky-100/80 border-black/40 shadow-[1px_1px_0px_#000]"
                                        }`}
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-black uppercase text-sky-900">
                                                Completed
                                            </span>
                                            <CheckCheck className="w-3.5 h-3.5 text-sky-700 stroke-[2.5]" />
                                        </div>
                                        <div className="flex items-baseline justify-between mt-1.5">
                                            <span className="text-xl font-black text-black">{completedEvents.length}</span>
                                            <span className="text-[10px] font-bold text-sky-800">{completedPct}%</span>
                                        </div>
                                        <div className="text-[9px] font-bold text-sky-900/70 mt-0.5 truncate">
                                            Past &amp; recorded
                                        </div>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => onSelectFilter(currentFilter === "draft" ? "all" : "draft")}
                                        className={`p-3 rounded-xl border-2 text-left cursor-pointer transition-all ${
                                            currentFilter === "draft"
                                                ? "bg-amber-300 border-black shadow-[2.5px_2.5px_0px_#000] font-black"
                                                : "bg-amber-50/80 hover:bg-amber-100/80 border-black/40 shadow-[1px_1px_0px_#000]"
                                        }`}
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-black uppercase text-amber-900">
                                                Drafts
                                            </span>
                                            <FileText className="w-3.5 h-3.5 text-amber-700 stroke-[2.5]" />
                                        </div>
                                        <div className="flex items-baseline justify-between mt-1.5">
                                            <span className="text-xl font-black text-black">{draftEvents.length}</span>
                                            <span className="text-[10px] font-bold text-amber-800">{draftPct}%</span>
                                        </div>
                                        <div className="text-[9px] font-bold text-amber-900/70 mt-0.5 truncate">
                                            Internal review
                                        </div>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => onSelectFilter(currentFilter === "cancelled" ? "all" : "cancelled")}
                                        className={`p-3 rounded-xl border-2 text-left cursor-pointer transition-all ${
                                            currentFilter === "cancelled"
                                                ? "bg-rose-300 border-black shadow-[2.5px_2.5px_0px_#000] font-black"
                                                : "bg-rose-50/80 hover:bg-rose-100/80 border-black/40 shadow-[1px_1px_0px_#000]"
                                        }`}
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-black uppercase text-rose-900">
                                                Cancelled
                                            </span>
                                            <Ban className="w-3.5 h-3.5 text-rose-700 stroke-[2.5]" />
                                        </div>
                                        <div className="flex items-baseline justify-between mt-1.5">
                                            <span className="text-xl font-black text-black">{cancelledEvents.length}</span>
                                            <span className="text-[10px] font-bold text-rose-800">{cancelledPct}%</span>
                                        </div>
                                        <div className="text-[9px] font-bold text-rose-900/70 mt-0.5 truncate">
                                            Archived cancelled
                                        </div>
                                    </button>
                                </div>

                                <div className="text-[10px] text-neutral-500 font-bold text-center">
                                    Tip: Click any stage card to filter the event schedule.
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Overall Registration Trend in Event Tracking Overview */}
                    {viewMode === "tracking" && overviewData && overviewData.trend && overviewData.trend.some((t) => t.registrationsCount > 0 || t.eventsCount > 0) && (
                        <div className="p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-black/10">
                                <div>
                                    <h2 className="text-sm font-semibold text-black">
                                        Club Registration &amp; Attendance Trend (Filtered Events)
                                    </h2>
                                    <p className="text-[11px] font-medium text-neutral-600">
                                        6-month registrations, confirmed participants, and verified check-ins across matching events.
                                    </p>
                                </div>
                                <div className="flex items-center gap-3 text-[11px] font-bold text-neutral-700">
                                    <span className="inline-flex items-center gap-1">
                                        <span className="w-2.5 h-2.5 rounded-xs bg-[#38BDF8] border border-black" />
                                        Registered
                                    </span>
                                    <span className="inline-flex items-center gap-1">
                                        <span className="w-2.5 h-2.5 rounded-xs bg-[#a2ff86] border border-black" />
                                        Attended
                                    </span>
                                </div>
                            </div>

                            {(() => {
                                const maxTrend = Math.max(
                                    ...overviewData.trend.map((t) => Math.max(t.registrationsCount, t.attendeesCount)),
                                    1
                                );
                                return (
                                    <div
                                        className="grid grid-cols-6 gap-2 sm:gap-3 items-end h-32 pt-3 pb-1 px-1 border-b-2 border-black"
                                        role="img"
                                        aria-label="Overall registration and attendance trend"
                                    >
                                        {overviewData.trend.map((m) => {
                                            const regH = Math.max((m.registrationsCount / maxTrend) * 100, m.registrationsCount > 0 ? 12 : 4);
                                            const attH = Math.max((m.attendeesCount / maxTrend) * 100, m.attendeesCount > 0 ? 10 : 4);
                                            return (
                                                <div key={m.monthKey} className="flex flex-col items-center justify-end h-full">
                                                    <div className="w-full flex items-end justify-center gap-1 h-full pb-1">
                                                        <div
                                                            className="flex-1 max-w-[18px] bg-[#38BDF8] border border-black rounded-t-sm"
                                                            style={{ height: `${regH}%` }}
                                                            title={`${m.label} ${m.year}: ${m.registrationsCount} registrations (${m.eventsCount} events)`}
                                                        />
                                                        <div
                                                            className="flex-1 max-w-[18px] bg-[#a2ff86] border border-black rounded-t-sm"
                                                            style={{ height: `${attH}%` }}
                                                            title={`${m.label} ${m.year}: ${m.attendeesCount} attended`}
                                                        />
                                                    </div>
                                                    <span className="text-[10px] font-black text-black mt-1">
                                                        {m.label.toUpperCase()}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                );
                            })()}
                        </div>
                    )}

                    {/* Filter Bar (Shown in Event Tracking & Event-Wise Matrix views) */}
                    {(viewMode === "tracking" || viewMode === "table") && (
                        <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 text-xs font-black text-black">
                                    <Filter className="w-3.5 h-3.5" />
                                    <span>Filter Events</span>
                                </div>
                                {hasActiveFilters && (
                                    <button
                                        type="button"
                                        onClick={handleClearFilters}
                                        className="text-xs font-black text-rose-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                    >
                                        <X className="w-3 h-3" />
                                        <span>Clear Filters</span>
                                    </button>
                                )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                                <div className="relative lg:col-span-4">
                                    <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 stroke-[2.5]" />
                                    <input
                                        type="text"
                                        aria-label="Search events"
                                        value={searchInput}
                                        onChange={(e) => setSearchInput(e.target.value)}
                                        placeholder="Search event title or venue..."
                                        className="w-full pl-9 pr-3 py-2 rounded-xl border-2 border-black bg-[#FAF6EE] focus:bg-white text-xs font-bold text-black focus:outline-none"
                                    />
                                </div>

                                <div className="lg:col-span-3">
                                    <NeoSelect
                                        value={statusFilter}
                                        onChange={setStatusFilter}
                                        size="sm"
                                        options={[
                                            { value: "all", label: "All Event Statuses" },
                                            { value: "published", label: "Published (Live)" },
                                            { value: "completed", label: "Completed" },
                                            { value: "draft", label: "Draft" },
                                            { value: "cancelled", label: "Cancelled" },
                                        ]}
                                    />
                                </div>

                                <div className="lg:col-span-2">
                                    <input
                                        type="date"
                                        aria-label="Filter from start date"
                                        value={startDate}
                                        onChange={(e) => setStartDate(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border-2 border-black bg-[#FAF6EE] focus:bg-white text-xs font-bold text-black focus:outline-none"
                                    />
                                </div>

                                <div className="lg:col-span-3">
                                    <input
                                        type="date"
                                        aria-label="Filter to end date"
                                        value={endDate}
                                        onChange={(e) => setEndDate(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border-2 border-black bg-[#FAF6EE] focus:bg-white text-xs font-bold text-black focus:outline-none"
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Tracked Events & Event-by-Event Performance Matrix */}
                    {(viewMode === "tracking" || viewMode === "table") && loading && !overviewData && (
                        <div className="p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-3" aria-busy="true">
                            <div className="h-5 w-48 bg-neutral-200 rounded animate-pulse" />
                            {Array.from({ length: 4 }).map((_, idx) => (
                                <div key={idx} className="h-12 bg-neutral-100 rounded-xl border border-black/15 animate-pulse" />
                            ))}
                        </div>
                    )}
                    {(viewMode === "tracking" || viewMode === "table") && overviewData && (
                        <div className="p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4">
                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-black/10">
                                <div>
                                    <h2 className="text-base font-semibold text-black">
                                        {viewMode === "table"
                                            ? `Event-by-Event Performance Matrix (${trackedEvents.length})`
                                            : `Tracked Events (${trackedEvents.length})`}
                                    </h2>
                                    <p className="text-xs font-medium text-neutral-600">
                                        Inspect detailed registration, attendance, and form analytics or jump directly to the event roster.
                                    </p>
                                </div>
                            </div>

                            {trackedEvents.length === 0 ? (
                                <div className="p-10 rounded-xl border-2 border-dashed border-neutral-300 text-center space-y-2">
                                    <Calendar className="w-8 h-8 text-neutral-400 mx-auto" />
                                    <h3 className="text-sm font-semibold text-black">No events to track</h3>
                                    <p className="text-xs font-medium text-neutral-500 max-w-sm mx-auto">
                                        {hasActiveFilters
                                            ? "No events match your current status or date range filters."
                                            : "Publish or schedule your first club event to begin tracking registrations and attendance."}
                                    </p>
                                </div>
                            ) : (
                                <div className="overflow-x-auto rounded-xl border-2 border-black">
                                    <table className="w-full text-left text-xs border-collapse">
                                        <thead>
                                            <tr className="bg-[#FAF6EE] border-b-2 border-black">
                                                <th className="py-2.5 px-3 font-black text-black">Event</th>
                                                <th className="py-2.5 px-3 font-black text-black">Status</th>
                                                <th className="py-2.5 px-3 font-black text-black text-center">
                                                    Registered
                                                </th>
                                                <th className="py-2.5 px-3 font-black text-black text-center">
                                                    Confirmed
                                                </th>
                                                <th className="py-2.5 px-3 font-black text-black text-center">
                                                    Checked-In
                                                </th>
                                                <th className="py-2.5 px-3 font-black text-black text-center">
                                                    Withdrawn / Rej
                                                </th>
                                                <th className="py-2.5 px-3 font-black text-black text-center">
                                                    Attendance
                                                </th>
                                                <th className="py-2.5 px-3 font-black text-black text-center">
                                                    Capacity
                                                </th>
                                                <th className="py-2.5 px-3 font-black text-black text-right">
                                                    Actions
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-black/10 font-medium">
                                            {trackedEvents.map((ev) => {
                                                const st = getEventStatusMeta(ev.status);
                                                return (
                                                    <tr
                                                        key={ev.eventId}
                                                        onClick={() => handleSelectEvent(ev.eventId)}
                                                        className="hover:bg-[#FAF6EE]/70 transition-colors cursor-pointer group"
                                                    >
                                                        <td className="py-3 px-3">
                                                            <div className="font-black text-black group-hover:underline max-w-xs truncate">
                                                                {ev.title}
                                                            </div>
                                                            <div className="text-[11px] text-neutral-500 mt-0.5">
                                                                {formatEventDateInTimezone(ev.startsAt, ev.timezone, false)}
                                                                {ev.venueOrLocation ? ` · ${ev.venueOrLocation}` : ""}
                                                            </div>
                                                        </td>
                                                        <td className="py-3 px-3 whitespace-nowrap">
                                                            <span
                                                                className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border border-black ${st.bgClass}`}
                                                            >
                                                                {st.label}
                                                            </span>
                                                        </td>
                                                        <td className="py-3 px-3 text-center font-black text-black tabular-nums">
                                                            {ev.totalRegistrations}
                                                        </td>
                                                        <td className="py-3 px-3 text-center font-black text-sky-900 tabular-nums">
                                                            {ev.confirmedParticipants}
                                                        </td>
                                                        <td className="py-3 px-3 text-center font-black text-emerald-900 tabular-nums">
                                                            {ev.checkedInParticipants}
                                                        </td>
                                                        <td className="py-3 px-3 text-center font-black text-rose-800 tabular-nums">
                                                            {ev.cancelledCount + ev.rejectedCount}
                                                        </td>
                                                        <td className="py-3 px-3 text-center">
                                                            <span className="px-2 py-0.5 rounded-md bg-[#FAF6EE] border border-black text-[11px] font-black text-black">
                                                                {formatPercent(ev.attendanceRate)}
                                                            </span>
                                                        </td>
                                                        <td className="py-3 px-3 text-center text-[11px] font-bold text-neutral-700">
                                                            {ev.capacity !== null
                                                                ? `${ev.occupiedSeats ?? ev.totalRegistrations}/${ev.capacity} (${formatPercent(ev.capacityUtilizationPct)})`
                                                                : "Unlimited"}
                                                        </td>
                                                        <td className="py-3 px-3 text-right whitespace-nowrap">
                                                            <div className="inline-flex items-center gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        handleSelectEvent(ev.eventId);
                                                                    }}
                                                                    className="px-2.5 py-1 rounded-lg bg-[#a2ff86] hover:bg-[#8ee673] border border-black text-[11px] font-black text-black shadow-[1px_1px_0px_#000] inline-flex items-center gap-1 cursor-pointer"
                                                                >
                                                                    <span>Track</span>
                                                                    <ChevronRight className="w-3 h-3" />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        navigate(`/club/events/${ev.eventId}`);
                                                                    }}
                                                                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-neutral-100 border border-black text-[11px] font-black text-black shadow-[1px_1px_0px_#000] inline-flex items-center gap-1 cursor-pointer"
                                                                >
                                                                    <Eye className="w-3 h-3 stroke-[2.5]" />
                                                                    <span>Roster</span>
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}
                </>
            )}
        </div>
    );
};
