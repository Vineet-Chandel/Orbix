import React, { useEffect, useState, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import {
    Calendar,
    CalendarDays,
    Users,
    UserCheck,
    TrendingUp,
    AlertTriangle,
    Clock,
    Activity,
    ArrowRight,
    RefreshCw,
    CheckCircle2,
    AlertCircle,
    Radio,
} from "lucide-react";
import {
    fetchClubDashboardIntelligence,
    type ClubDashboardIntelligenceResponse,
} from "../../api/clubAnalyticsApi";
import {
    formatEventDateInTimezone,
    formatPercent,
    formatPeriodDelta,
    formatPointDelta,
    getEventStatusMeta,
} from "./EventTracking/analyticsFormatters";

interface ClubDashboardIntelligenceProps {
    clubId: string;
}

export const ClubDashboardIntelligence: React.FC<ClubDashboardIntelligenceProps> = ({ clubId }) => {
    const [data, setData] = useState<ClubDashboardIntelligenceResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [perfSort, setPerfSort] = useState<"recent" | "top_turnout" | "low_turnout">("recent");

    const loadDashboard = useCallback(async () => {
        if (!clubId) return;
        setLoading(true);
        setError(null);
        try {
            const res = await fetchClubDashboardIntelligence(clubId);
            setData(res);
        } catch (err: any) {
            setError(err?.message || "Failed to load club intelligence metrics.");
        } finally {
            setLoading(false);
        }
    }, [clubId]);

    useEffect(() => {
        void loadDashboard();
    }, [loadDashboard]);

    const sortedPerformance = useMemo(() => {
        const list = [...(data?.eventPerformance || [])];
        if (perfSort === "top_turnout") {
            return list
                .filter((e) => e.attendanceRate !== null)
                .sort((a, b) => (b.attendanceRate ?? -1) - (a.attendanceRate ?? -1))
                .slice(0, 6);
        }
        if (perfSort === "low_turnout") {
            return list
                .filter((e) => e.confirmedCount > 0 || e.status === "published" || e.status === "completed")
                .sort((a, b) => (a.attendanceRate ?? 101) - (b.attendanceRate ?? 101))
                .slice(0, 6);
        }
        return list.slice(0, 6);
    }, [data?.eventPerformance, perfSort]);

    if (loading && !data) {
        return (
            <div className="space-y-5" aria-busy="true" aria-label="Loading club intelligence">
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                    {Array.from({ length: 6 }).map((_, idx) => (
                        <div
                            key={idx}
                            className="h-28 rounded-2xl bg-white border-2 border-black animate-pulse"
                        />
                    ))}
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <div className="lg:col-span-7 h-72 rounded-2xl bg-white border-2 border-black animate-pulse" />
                    <div className="lg:col-span-5 h-72 rounded-2xl bg-white border-2 border-black animate-pulse" />
                </div>
            </div>
        );
    }

    if (error || !data) {
        return (
            <div
                role="alert"
                className="p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
                <div className="flex items-center gap-2 text-xs font-bold text-rose-900">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error || "Club intelligence data could not be loaded."}</span>
                </div>
                <button
                    type="button"
                    onClick={() => void loadDashboard()}
                    className="px-3.5 py-2 rounded-xl bg-[#a2ff86] border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer self-start sm:self-auto"
                >
                    Retry
                </button>
            </div>
        );
    }

    const { kpis, trends, upcomingEvents, attentionRequired, recentActivity } = data;

    const eventsDelta = formatPeriodDelta(kpis.comparisons.eventsOrganizedChangePct);
    const regsDelta = formatPeriodDelta(kpis.comparisons.registrationsChangePct);
    const attDelta = formatPeriodDelta(kpis.comparisons.attendeesChangePct);
    const rateDelta = formatPointDelta(kpis.comparisons.attendanceRateDeltaPts);

    const maxTrendCount = Math.max(
        ...trends.map((t) => Math.max(t.registrationsCount, t.attendeesCount, t.eventsCount)),
        1
    );

    return (
        <div className="space-y-6">
            {/* Section Header + Refresh + Event Tracking Shortcut */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="text-lg font-semibold text-black tracking-tight">
                        Club Intelligence Overview
                    </h2>
                    <p className="text-xs font-medium text-neutral-600">
                        Live registration, attendance, and event readiness metrics aggregated from club records.
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <Link
                        to="/club/analytics"
                        className="px-3.5 py-2 rounded-xl bg-[#FFE566] hover:bg-[#f2d64b] text-black text-xs font-black border-2 border-black shadow-[2px_2px_0px_#000] inline-flex items-center gap-1.5"
                    >
                        <span>Open Event Tracking</span>
                        <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
                    </Link>

                    <button
                        type="button"
                        onClick={() => void loadDashboard()}
                        aria-label="Refresh dashboard intelligence"
                        className="p-2 rounded-xl bg-white hover:bg-neutral-100 border-2 border-black text-black shadow-[2px_2px_0px_#000] cursor-pointer"
                    >
                        <RefreshCw className={`w-4 h-4 stroke-[2.5] ${loading ? "animate-spin" : ""}`} />
                    </button>
                </div>
            </div>

            {/* A. 6-Card KPI Overview Grid */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] flex flex-col justify-between">
                    <div className="flex items-center justify-between text-neutral-500">
                        <span className="text-[10px] font-black uppercase tracking-wider">Events Organized</span>
                        <Calendar className="w-3.5 h-3.5" />
                    </div>
                    <div className="text-2xl font-black text-black mt-1.5">{kpis.totalEventsOrganized}</div>
                    <div className="text-[10px] font-bold text-neutral-600 mt-1">
                        {eventsDelta ?? `${kpis.completedEvents} completed · ${kpis.draftEvents} draft`}
                    </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] flex flex-col justify-between">
                    <div className="flex items-center justify-between text-sky-800">
                        <span className="text-[10px] font-black uppercase tracking-wider">Registrations</span>
                        <Users className="w-3.5 h-3.5 text-sky-700" />
                    </div>
                    <div className="text-2xl font-black text-black mt-1.5">{kpis.totalRegistrations}</div>
                    <div className="text-[10px] font-bold text-neutral-600 mt-1">
                        {regsDelta ?? `${kpis.confirmedParticipants} confirmed`}
                    </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] flex flex-col justify-between">
                    <div className="flex items-center justify-between text-emerald-800">
                        <span className="text-[10px] font-black uppercase tracking-wider">Actual Attendees</span>
                        <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                    </div>
                    <div className="text-2xl font-black text-black mt-1.5">{kpis.totalActualAttendees}</div>
                    <div className="text-[10px] font-bold text-neutral-600 mt-1">
                        {attDelta ?? "Verified check-ins"}
                    </div>
                </div>

                <div className="p-4 rounded-2xl bg-[#FFE566] border-2 border-black shadow-[3px_3px_0px_#000] flex flex-col justify-between">
                    <div className="flex items-center justify-between text-black">
                        <span className="text-[10px] font-black uppercase tracking-wider">Avg Attendance</span>
                        <TrendingUp className="w-3.5 h-3.5" />
                    </div>
                    <div className="text-2xl font-black text-black mt-1.5">
                        {formatPercent(kpis.averageAttendanceRate)}
                    </div>
                    <div className="text-[10px] font-bold text-neutral-800 mt-1">
                        {rateDelta ??
                            (kpis.confirmedParticipants > 0 ? "Check-in / confirmed" : "No confirmed data yet")}
                    </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] flex flex-col justify-between">
                    <div className="flex items-center justify-between text-neutral-500">
                        <span className="text-[10px] font-black uppercase tracking-wider">Upcoming</span>
                        <CalendarDays className="w-3.5 h-3.5 text-sky-700" />
                    </div>
                    <div className="text-2xl font-black text-black mt-1.5">{kpis.upcomingEvents}</div>
                    <div className="text-[10px] font-bold text-neutral-600 mt-1">
                        Scheduled published
                    </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] flex flex-col justify-between">
                    <div className="flex items-center justify-between text-neutral-500">
                        <span className="text-[10px] font-black uppercase tracking-wider">Active Events</span>
                        <Radio className="w-3.5 h-3.5 text-emerald-700" />
                    </div>
                    <div className="text-2xl font-black text-black mt-1.5">{kpis.activeEvents}</div>
                    <div className="text-[10px] font-bold text-neutral-600 mt-1">
                        {kpis.liveNowEvents > 0
                            ? `${kpis.liveNowEvents} in progress now`
                            : `${kpis.pendingReviews} pending review`}
                    </div>
                </div>
            </div>

            {/* B. Registration & Participation Trends + D. Attention Required */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* 6-Month Registration & Attendance Trends */}
                <div className="lg:col-span-7 p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] flex flex-col justify-between space-y-4">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-black/10">
                        <div>
                            <h3 className="text-sm font-semibold text-black">
                                Registration &amp; Participation Trends (Last 6 Months)
                            </h3>
                            <p className="text-[11px] font-medium text-neutral-600">
                                Monthly comparison of active registrations, confirmed participants, and verified check-ins.
                            </p>
                        </div>
                    </div>

                    {trends.every((t) => t.registrationsCount === 0 && t.eventsCount === 0) ? (
                        <div className="py-12 text-center text-xs font-bold text-neutral-500">
                            No registration or event activity recorded in the last 6 months.
                        </div>
                    ) : (
                        <div
                            className="grid grid-cols-6 gap-2 sm:gap-3 items-end h-48 pt-4 pb-1 px-1 border-b-2 border-black"
                            role="img"
                            aria-label="6-month registration and attendance trend chart"
                        >
                            {trends.map((m) => {
                                const regH = Math.max(
                                    (m.registrationsCount / maxTrendCount) * 100,
                                    m.registrationsCount > 0 ? 12 : 4
                                );
                                const confH = Math.max(
                                    (m.confirmedCount / maxTrendCount) * 100,
                                    m.confirmedCount > 0 ? 10 : 4
                                );
                                const attH = Math.max(
                                    (m.attendeesCount / maxTrendCount) * 100,
                                    m.attendeesCount > 0 ? 10 : 4
                                );

                                return (
                                    <div
                                        key={m.monthKey}
                                        className="flex flex-col items-center justify-end h-full group relative"
                                    >
                                        <div className="opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none absolute -top-12 z-20 bg-black text-white text-[10px] font-bold px-2.5 py-1 rounded-lg whitespace-nowrap">
                                            <div>{m.label} {m.year} ({m.eventsCount} events)</div>
                                            <div>Reg: {m.registrationsCount} · Conf: {m.confirmedCount} · Att: {m.attendeesCount}</div>
                                        </div>

                                        <div className="w-full flex items-end justify-center gap-1 h-full pb-1">
                                            <div
                                                className="flex-1 max-w-[16px] bg-[#38BDF8] border border-black rounded-t-sm"
                                                style={{ height: `${regH}%` }}
                                                title={`${m.label}: ${m.registrationsCount} registrations`}
                                            />
                                            <div
                                                className="flex-1 max-w-[16px] bg-[#FFE566] border border-black rounded-t-sm"
                                                style={{ height: `${confH}%` }}
                                                title={`${m.label}: ${m.confirmedCount} confirmed`}
                                            />
                                            <div
                                                className="flex-1 max-w-[16px] bg-[#a2ff86] border border-black rounded-t-sm"
                                                style={{ height: `${attH}%` }}
                                                title={`${m.label}: ${m.attendeesCount} attended`}
                                            />
                                        </div>
                                        <span className="text-[10px] font-black text-black mt-1.5">
                                            {m.label.toUpperCase()}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold text-neutral-700 pt-1">
                        <span className="inline-flex items-center gap-1.5">
                            <span className="w-3 h-3 rounded-xs bg-[#38BDF8] border border-black" />
                            Active Registrations
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="w-3 h-3 rounded-xs bg-[#FFE566] border border-black" />
                            Confirmed
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="w-3 h-3 rounded-xs bg-[#a2ff86] border border-black" />
                            Actual Attendees
                        </span>
                    </div>
                </div>

                {/* D. Upcoming Events & Attention Required */}
                <div className="lg:col-span-5 p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4">
                    <div className="flex items-center justify-between pb-2 border-b border-black/10">
                        <div className="flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-600 stroke-[2.5]" />
                            <h3 className="text-sm font-semibold text-black">Attention Required &amp; Upcoming</h3>
                        </div>
                        {attentionRequired.length > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-[#FFE566] border border-black text-[10px] font-black text-black">
                                {attentionRequired.length} item{attentionRequired.length === 1 ? "" : "s"}
                            </span>
                        )}
                    </div>

                    {attentionRequired.length === 0 ? (
                        <div className="p-4 rounded-xl bg-[#FAF6EE] border border-black/20 flex items-center gap-2.5 text-xs font-bold text-neutral-700">
                            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                            <span>No urgent reconciliation, capacity, or pending review actions right now.</span>
                        </div>
                    ) : (
                        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                            {attentionRequired.map((item) => (
                                <Link
                                    key={item.id}
                                    to={item.actionRoute}
                                    className={`block p-3 rounded-xl border-2 border-black transition-colors ${
                                        item.severity === "high"
                                            ? "bg-rose-50 hover:bg-rose-100"
                                            : item.severity === "medium"
                                            ? "bg-amber-50 hover:bg-amber-100"
                                            : "bg-[#FAF6EE] hover:bg-neutral-100"
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-black text-black truncate">
                                            {item.eventTitle}
                                        </span>
                                        <span className="px-2 py-0.5 rounded-md bg-white border border-black text-[10px] font-black shrink-0">
                                            {item.metricLabel}
                                        </span>
                                    </div>
                                    <p className="text-[11px] font-medium text-neutral-700 mt-1">
                                        {item.message}
                                    </p>
                                </Link>
                            ))}
                        </div>
                    )}

                    {/* Compact Upcoming Schedule */}
                    <div className="pt-2 border-t border-black/10 space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-black uppercase tracking-wider text-neutral-500">
                                Next Upcoming Events
                            </span>
                            <Link to="/club/events" className="text-[11px] font-black text-black hover:underline">
                                View schedule
                            </Link>
                        </div>

                        {upcomingEvents.length === 0 ? (
                            <p className="text-xs font-medium text-neutral-500">
                                No upcoming published events scheduled.
                            </p>
                        ) : (
                            <div className="space-y-1.5">
                                {upcomingEvents.slice(0, 3).map((ev) => (
                                    <Link
                                        key={ev.eventId}
                                        to={`/club/analytics?eventId=${ev.eventId}`}
                                        className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#FAF6EE] hover:bg-neutral-100 border border-black/25 text-xs"
                                    >
                                        <div className="min-w-0">
                                            <div className="font-black text-black truncate">{ev.title}</div>
                                            <div className="text-[10px] font-bold text-neutral-500">
                                                {formatEventDateInTimezone(ev.startsAt, ev.timezone, true)}
                                            </div>
                                        </div>
                                        <span className="text-[11px] font-black text-sky-900 shrink-0">
                                            {ev.registrationsCount}
                                            {ev.capacity ? `/${ev.capacity}` : ""} reg
                                        </span>
                                    </Link>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* C. Event Performance Overview + E. Recent Club Activity */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* C. Compact Event Performance Table */}
                <div className="lg:col-span-7 p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-black/10">
                        <div>
                            <h3 className="text-sm font-semibold text-black">Event Performance Overview</h3>
                            <p className="text-[11px] font-medium text-neutral-600">
                                Click any event to open its detailed Event Tracking analytics.
                            </p>
                        </div>

                        <div
                            role="group"
                            aria-label="Sort event performance"
                            className="inline-flex items-center rounded-xl border-2 border-black bg-[#FAF6EE] p-0.5 text-[11px] font-black"
                        >
                            {(
                                [
                                    ["recent", "Recent"],
                                    ["top_turnout", "Top Turnout"],
                                    ["low_turnout", "Low Turnout"],
                                ] as const
                            ).map(([mode, label]) => (
                                <button
                                    key={mode}
                                    type="button"
                                    onClick={() => setPerfSort(mode)}
                                    className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                                        perfSort === mode
                                            ? "bg-[#a2ff86] text-black border border-black"
                                            : "text-neutral-600 hover:text-black"
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {sortedPerformance.length === 0 ? (
                        <div className="py-10 text-center text-xs font-bold text-neutral-500">
                            No event performance data available yet.
                        </div>
                    ) : (
                        <div className="overflow-x-auto rounded-xl border-2 border-black">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-[#FAF6EE] border-b-2 border-black">
                                        <th className="py-2.5 px-3 font-black text-black">Event</th>
                                        <th className="py-2.5 px-3 font-black text-black text-center">Regs</th>
                                        <th className="py-2.5 px-3 font-black text-black text-center">Attended</th>
                                        <th className="py-2.5 px-3 font-black text-black text-center">Rate</th>
                                        <th className="py-2.5 px-3 font-black text-black">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-black/10 font-medium">
                                    {sortedPerformance.map((ev) => {
                                        const st = getEventStatusMeta(ev.status);
                                        return (
                                            <tr key={ev.eventId} className="hover:bg-[#FAF6EE]/70">
                                                <td className="py-2.5 px-3">
                                                    <Link
                                                        to={`/club/analytics?eventId=${ev.eventId}`}
                                                        className="font-black text-black hover:underline block max-w-[200px] truncate"
                                                    >
                                                        {ev.title}
                                                    </Link>
                                                    <span className="text-[10px] text-neutral-500">
                                                        {formatEventDateInTimezone(ev.startsAt, ev.timezone, false)}
                                                    </span>
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-black tabular-nums">
                                                    {ev.registrationsCount}
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-black text-emerald-900 tabular-nums">
                                                    {ev.attendeesCount}
                                                </td>
                                                <td className="py-2.5 px-3 text-center font-black tabular-nums">
                                                    {formatPercent(ev.attendanceRate)}
                                                </td>
                                                <td className="py-2.5 px-3 whitespace-nowrap">
                                                    <span
                                                        className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border border-black ${st.bgClass}`}
                                                    >
                                                        {st.label}
                                                    </span>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>

                {/* E. Recent Club Activity Feed (Real Timestamps Only) */}
                <div className="lg:col-span-5 p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4">
                    <div className="flex items-center gap-2 pb-2 border-b border-black/10">
                        <Activity className="w-4 h-4 text-black stroke-[2.5]" />
                        <div>
                            <h3 className="text-sm font-semibold text-black">Recent Club Activity</h3>
                            <p className="text-[11px] font-medium text-neutral-600">
                                Real-time event, registration, and check-in milestones.
                            </p>
                        </div>
                    </div>

                    {recentActivity.length === 0 ? (
                        <div className="py-10 text-center text-xs font-bold text-neutral-500">
                            No recent event activity recorded yet.
                        </div>
                    ) : (
                        <ul className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                            {recentActivity.map((act) => (
                                <li key={act.id}>
                                    <Link
                                        to={`/club/analytics?eventId=${act.eventId}`}
                                        className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#FAF6EE] hover:bg-neutral-100 border border-black/20 transition-colors"
                                    >
                                        <span
                                            className={`mt-1 w-2.5 h-2.5 rounded-full border border-black shrink-0 ${
                                                act.type === "attendance_updated"
                                                    ? "bg-[#a2ff86]"
                                                    : act.type === "registration_received"
                                                    ? "bg-[#38BDF8]"
                                                    : act.type === "event_completed" || act.type === "registration_milestone"
                                                    ? "bg-[#FFE566]"
                                                    : "bg-black"
                                            }`}
                                        />
                                        <div className="min-w-0 flex-1">
                                            <p className="text-xs font-bold text-black leading-snug">
                                                {act.description}
                                            </p>
                                            <span className="text-[10px] font-bold text-neutral-500 inline-flex items-center gap-1 mt-0.5">
                                                <Clock className="w-3 h-3" />
                                                {formatEventDateInTimezone(act.occurredAt, "Asia/Kolkata", true)}
                                            </span>
                                        </div>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </div>
        </div>
    );
};
