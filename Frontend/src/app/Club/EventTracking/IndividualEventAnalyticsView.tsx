import React, { useEffect, useState, useMemo, useCallback } from "react";
import { Link } from "react-router-dom";
import {
    ArrowLeft,
    Users,
    UserCheck,
    Clock,
    Ban,
    CheckCircle2,
    FileText,
    BarChart3,
    RefreshCw,
    ScanLine,
    ExternalLink,
    AlertCircle,
    Layers,
    Info,
} from "lucide-react";
import {
    fetchIndividualEventAnalytics,
    type IndividualEventAnalyticsResponse,
    type EventTrackingOverviewRow,
} from "../../../api/clubAnalyticsApi";
import { NeoSelect } from "../../../components/NeoSelect";
import { EventRegistrantsTable } from "./EventRegistrantsTable";
import {
    formatEventDateInTimezone,
    formatPercent,
    getEventStatusMeta,
} from "./analyticsFormatters";

interface IndividualEventAnalyticsViewProps {
    eventId: string;
    clubId?: string;
    eventsList?: EventTrackingOverviewRow[];
    onSelectEvent?: (eventId: string) => void;
    onBack?: () => void;
    embeddedInEventDetail?: boolean;
}

export const IndividualEventAnalyticsView: React.FC<IndividualEventAnalyticsViewProps> = ({
    eventId,
    clubId,
    eventsList = [],
    onSelectEvent,
    onBack,
    embeddedInEventDetail = false,
}) => {
    const [data, setData] = useState<IndividualEventAnalyticsResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [showMethodology, setShowMethodology] = useState(false);

    const loadAnalytics = useCallback(async () => {
        if (!eventId) return;
        setLoading(true);
        setError(null);
        try {
            const res = await fetchIndividualEventAnalytics(eventId, clubId);
            setData(res);
        } catch (err: any) {
            setError(err?.message || "Failed to load individual event analytics.");
        } finally {
            setLoading(false);
        }
    }, [eventId, clubId]);

    useEffect(() => {
        void loadAnalytics();
    }, [loadAnalytics]);

    const questionList = useMemo(() => {
        if (!data?.formAnalytics?.questionStats) return [];
        return Object.values(data.formAnalytics.questionStats);
    }, [data]);

    if (loading) {
        return (
            <div className="space-y-5" aria-busy="true" aria-label="Loading event analytics">
                <div className="h-24 rounded-2xl bg-white border-2 border-black animate-pulse" />
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    {Array.from({ length: 4 }).map((_, i) => (
                        <div key={i} className="h-28 rounded-2xl bg-white border-2 border-black animate-pulse" />
                    ))}
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="h-64 rounded-2xl bg-white border-2 border-black animate-pulse" />
                    <div className="h-64 rounded-2xl bg-white border-2 border-black animate-pulse" />
                </div>
            </div>
        );
    }

    if (error || !data) {
        return (
            <div
                role="alert"
                className="p-8 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] text-center space-y-3"
            >
                <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
                <h3 className="text-base font-semibold text-black">Unable to load event analytics</h3>
                <p className="text-xs font-medium text-neutral-600 max-w-md mx-auto">
                    {error || "Analytics data is unavailable for this event."}
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                    {onBack && (
                        <button
                            type="button"
                            onClick={onBack}
                            className="px-4 py-2 rounded-xl bg-white border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer"
                        >
                            Back to Overview
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => void loadAnalytics()}
                        className="px-4 py-2 rounded-xl bg-[#a2ff86] border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer"
                    >
                        Retry
                    </button>
                </div>
            </div>
        );
    }

    const { event, registrationAnalytics, attendanceAnalytics, participantActivity, formAnalytics } = data;
    const statusMeta = getEventStatusMeta(event.status);
    const maxRegTrend = Math.max(...registrationAnalytics.trend.map((t) => t.activeCount), 1);
    const maxCheckinTrend = Math.max(...attendanceAnalytics.checkinTrend.map((t) => t.count), 1);

    const statusBars = [
        {
            key: "attended",
            label: "Checked-In",
            count: registrationAnalytics.statusDistribution.attended,
            color: "bg-[#a2ff86]",
        },
        {
            key: "registered",
            label: "Confirmed (Pending Check-In)",
            count: registrationAnalytics.statusDistribution.registered,
            color: "bg-sky-300",
        },
        {
            key: "pending",
            label: "Pending Review",
            count: registrationAnalytics.statusDistribution.pending,
            color: "bg-[#FFE566]",
        },
        {
            key: "waitlisted",
            label: "Waitlisted",
            count: registrationAnalytics.statusDistribution.waitlisted,
            color: "bg-purple-200",
        },
        {
            key: "cancelled",
            label: "Withdrawn",
            count: registrationAnalytics.statusDistribution.cancelled,
            color: "bg-neutral-300",
        },
        {
            key: "rejected",
            label: "Rejected / Blocked",
            count:
                registrationAnalytics.statusDistribution.rejected +
                registrationAnalytics.statusDistribution.blocked,
            color: "bg-rose-300",
        },
    ];

    return (
        <div className="space-y-6">
            {/* Top Context Bar (Hidden when embedded inside EventDetailPage header) */}
            {!embeddedInEventDetail && (
                <div className="p-4 sm:p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex items-start sm:items-center gap-3 min-w-0">
                            {onBack && (
                                <button
                                    type="button"
                                    onClick={onBack}
                                    className="px-3 py-2 rounded-xl bg-[#FAF6EE] hover:bg-neutral-100 border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                                >
                                    <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
                                    <span>Overview</span>
                                </button>
                            )}
                            <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border border-black ${statusMeta.bgClass}`}
                                    >
                                        {statusMeta.label}
                                    </span>
                                    <span className="text-[11px] font-bold text-neutral-600">
                                        {formatEventDateInTimezone(event.startsAt, event.timezone, true)} ({event.timezone})
                                    </span>
                                </div>
                                <h2 className="text-lg sm:text-xl font-semibold text-black truncate mt-1">
                                    {event.title}
                                </h2>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                            {eventsList.length > 1 && onSelectEvent && (
                                <div className="w-56">
                                    <NeoSelect
                                        value={event.id}
                                        onChange={onSelectEvent}
                                        size="sm"
                                        options={eventsList.map((ev) => ({
                                            value: ev.eventId,
                                            label: ev.title,
                                        }))}
                                    />
                                </div>
                            )}

                            <Link
                                to={`/club/events/${event.id}/checkin`}
                                className="px-3 py-2 rounded-xl bg-[#FFE566] hover:bg-[#f5da4e] border-2 border-black text-xs font-black text-black shadow-[2px_2px_0px_#000] inline-flex items-center gap-1.5"
                            >
                                <ScanLine className="w-3.5 h-3.5 stroke-[2.5]" />
                                <span>Check-In</span>
                            </Link>

                            <Link
                                to={`/club/events/${event.id}`}
                                className="px-3 py-2 rounded-xl bg-white hover:bg-neutral-100 border-2 border-black text-xs font-black text-black shadow-[2px_2px_0px_#000] inline-flex items-center gap-1.5"
                            >
                                <span>Manage Event</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                            </Link>

                            <button
                                type="button"
                                onClick={() => void loadAnalytics()}
                                aria-label="Refresh event analytics"
                                className="p-2 rounded-xl bg-white hover:bg-neutral-100 border-2 border-black text-black shadow-[2px_2px_0px_#000] cursor-pointer"
                            >
                                <RefreshCw className="w-4 h-4 stroke-[2.5]" />
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Primary KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000]">
                    <div className="flex items-center justify-between text-neutral-500">
                        <span className="text-[10px] font-black uppercase tracking-wider">Active Registrations</span>
                        <Users className="w-4 h-4 text-sky-700" />
                    </div>
                    <div className="text-2xl sm:text-3xl font-black text-black mt-1.5">
                        {registrationAnalytics.totalRegistrations}
                    </div>
                    <p className="text-[11px] font-bold text-neutral-600 mt-1">
                        {registrationAnalytics.confirmedParticipants} confirmed · {registrationAnalytics.pendingCount} pending
                    </p>
                </div>

                <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000]">
                    <div className="flex items-center justify-between text-neutral-500">
                        <span className="text-[10px] font-black uppercase tracking-wider">Checked-In Attendees</span>
                        <UserCheck className="w-4 h-4 text-emerald-700" />
                    </div>
                    <div className="text-2xl sm:text-3xl font-black text-black mt-1.5">
                        {attendanceAnalytics.checkedInCount}
                    </div>
                    <p className="text-[11px] font-bold text-neutral-600 mt-1">
                        {attendanceAnalytics.isEventEnded
                            ? `${attendanceAnalytics.absentCount} absent`
                            : `${attendanceAnalytics.pendingCheckinCount} awaiting check-in`}
                    </p>
                </div>

                <div className="p-4 rounded-2xl bg-[#FFE566] border-2 border-black shadow-[3px_3px_0px_#000]">
                    <div className="flex items-center justify-between text-black">
                        <span className="text-[10px] font-black uppercase tracking-wider">Attendance Rate</span>
                        <CheckCircle2 className="w-4 h-4" />
                    </div>
                    <div className="text-2xl sm:text-3xl font-black text-black mt-1.5">
                        {formatPercent(attendanceAnalytics.attendanceRate)}
                    </div>
                    <p className="text-[11px] font-bold text-neutral-800 mt-1">
                        {attendanceAnalytics.confirmedParticipants > 0
                            ? `Of ${attendanceAnalytics.confirmedParticipants} confirmed`
                            : "No confirmed participants yet"}
                    </p>
                </div>

                <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000]">
                    <div className="flex items-center justify-between text-neutral-500">
                        <span className="text-[10px] font-black uppercase tracking-wider">
                            {registrationAnalytics.capacity !== null ? "Capacity Used" : "Withdrawn / Cancelled"}
                        </span>
                        <Ban className="w-4 h-4 text-rose-600" />
                    </div>
                    {registrationAnalytics.capacity !== null ? (
                        <>
                            <div className="text-2xl sm:text-3xl font-black text-black mt-1.5">
                                {formatPercent(registrationAnalytics.capacityUtilizationPct)}
                            </div>
                            <div className="mt-1.5 w-full h-2 rounded-full bg-neutral-100 border border-black overflow-hidden">
                                <div
                                    className="h-full bg-[#a2ff86]"
                                    style={{
                                        width: `${Math.min(100, registrationAnalytics.capacityUtilizationPct || 0)}%`,
                                    }}
                                />
                            </div>
                            <p className="text-[10px] font-bold text-neutral-600 mt-1">
                                {registrationAnalytics.occupiedSeats} / {registrationAnalytics.capacity} seats ·{" "}
                                {registrationAnalytics.waitlistedCount > 0
                                    ? `${registrationAnalytics.waitlistedCount} waitlisted · `
                                    : ""}
                                {registrationAnalytics.cancelledCount} withdrawn
                            </p>
                        </>
                    ) : (
                        <>
                            <div className="text-2xl sm:text-3xl font-black text-black mt-1.5">
                                {registrationAnalytics.cancelledCount}
                            </div>
                            <p className="text-[11px] font-bold text-neutral-600 mt-1">
                                No capacity cap · {registrationAnalytics.rejectedCount} rejected
                            </p>
                        </>
                    )}
                </div>
            </div>

            {/* Registration Trend + Status Distribution */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Registration Trend Over Time */}
                <div className="lg:col-span-7 p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-black/10">
                        <div>
                            <h3 className="text-sm font-semibold text-black">Registration Trend Over Time</h3>
                            <p className="text-[11px] font-medium text-neutral-600">
                                Daily active registrations recorded in {event.timezone}.
                            </p>
                        </div>
                        <span className="text-[11px] font-bold text-neutral-500">
                            {registrationAnalytics.trend.length} active day
                            {registrationAnalytics.trend.length === 1 ? "" : "s"}
                        </span>
                    </div>

                    {registrationAnalytics.trend.length === 0 ? (
                        <div className="py-10 text-center text-xs font-bold text-neutral-500">
                            No registration timestamps recorded yet.
                        </div>
                    ) : (
                        <div
                            className="flex items-end gap-1.5 sm:gap-2 h-44 pt-4 pb-1 px-2 border-b-2 border-black overflow-x-auto"
                            role="img"
                            aria-label="Daily registration trend chart"
                        >
                            {registrationAnalytics.trend.slice(-21).map((day) => {
                                const heightPct = Math.max(
                                    (day.activeCount / maxRegTrend) * 100,
                                    day.activeCount > 0 ? 10 : 4
                                );
                                return (
                                    <div
                                        key={day.date}
                                        className="flex-1 min-w-[26px] max-w-[44px] h-full flex flex-col items-center justify-end group relative"
                                    >
                                        <span className="text-[9px] font-black text-neutral-600 mb-0.5">
                                            {day.activeCount}
                                        </span>
                                        <div
                                            className="w-full bg-[#38BDF8] border-2 border-black rounded-t-md shadow-[1px_1px_0px_#000]"
                                            style={{ height: `${heightPct}%` }}
                                            title={`${day.date}: ${day.activeCount} active (${day.cancelledCount} withdrawn)`}
                                        />
                                        <span className="text-[9px] font-bold text-neutral-600 mt-1.5 whitespace-nowrap">
                                            {day.date.slice(5)}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Registration Status Distribution */}
                <div className="lg:col-span-5 p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4">
                    <div className="flex items-center justify-between pb-2 border-b border-black/10">
                        <div>
                            <h3 className="text-sm font-semibold text-black">Registration Status Breakdown</h3>
                            <p className="text-[11px] font-medium text-neutral-600">
                                {registrationAnalytics.totalRecords} total registration record
                                {registrationAnalytics.totalRecords === 1 ? "" : "s"}
                            </p>
                        </div>
                    </div>

                    {registrationAnalytics.totalRecords === 0 ? (
                        <div className="py-10 text-center text-xs font-bold text-neutral-500">
                            No registrations received yet.
                        </div>
                    ) : (
                        <>
                            <div className="w-full h-5 rounded-xl border-2 border-black overflow-hidden flex bg-neutral-100">
                                {statusBars.map((bar) => {
                                    const pct = (bar.count / registrationAnalytics.totalRecords) * 100;
                                    if (pct <= 0) return null;
                                    return (
                                        <div
                                            key={bar.key}
                                            className={`${bar.color} h-full border-r border-black/30 last:border-r-0`}
                                            style={{ width: `${pct}%` }}
                                            title={`${bar.label}: ${bar.count}`}
                                        />
                                    );
                                })}
                            </div>

                            <div className="space-y-2">
                                {statusBars.map((bar) => (
                                    <div key={bar.key} className="flex items-center justify-between text-xs">
                                        <div className="flex items-center gap-2">
                                            <span
                                                className={`w-3 h-3 rounded-sm border border-black ${bar.color}`}
                                            />
                                            <span className="font-bold text-neutral-800">{bar.label}</span>
                                        </div>
                                        <span className="font-black text-black tabular-nums">
                                            {bar.count}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Attendance Reconciliation + Check-In Trend & Participant Activity */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-black/10">
                        <div>
                            <h3 className="text-sm font-semibold text-black">Attendance &amp; Check-In Activity</h3>
                            <p className="text-[11px] font-medium text-neutral-600">
                                Based strictly on verified check-in status, never inferred from registration.
                            </p>
                        </div>
                        <span className="text-[11px] font-bold text-neutral-600">
                            {attendanceAnalytics.timestampedCheckinsCount} / {attendanceAnalytics.checkedInCount} timestamped
                        </span>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <div className="p-3 rounded-xl bg-emerald-50 border-2 border-black">
                            <span className="text-[10px] font-black uppercase text-emerald-900">Checked-In</span>
                            <div className="text-xl font-black text-black mt-0.5">
                                {attendanceAnalytics.checkedInCount}
                            </div>
                        </div>
                        <div className="p-3 rounded-xl bg-amber-50 border-2 border-black">
                            <span className="text-[10px] font-black uppercase text-amber-900">
                                {attendanceAnalytics.isEventEnded ? "Absent" : "Pending Check-In"}
                            </span>
                            <div className="text-xl font-black text-black mt-0.5">
                                {attendanceAnalytics.isEventEnded
                                    ? attendanceAnalytics.absentCount
                                    : attendanceAnalytics.pendingCheckinCount}
                            </div>
                        </div>
                        <div className="p-3 rounded-xl bg-[#FAF6EE] border-2 border-black">
                            <span className="text-[10px] font-black uppercase text-neutral-700">Turnout Rate</span>
                            <div className="text-xl font-black text-black mt-0.5">
                                {formatPercent(attendanceAnalytics.attendanceRate)}
                            </div>
                        </div>
                    </div>

                    {attendanceAnalytics.checkinTrend.length > 0 ? (
                        <div className="space-y-2">
                            <span className="text-[11px] font-black uppercase tracking-wider text-neutral-500 block">
                                Check-In Arrivals by Hour ({event.timezone})
                            </span>
                            <div className="flex items-end gap-2 h-32 pt-3 pb-1 px-2 border-b-2 border-black overflow-x-auto">
                                {attendanceAnalytics.checkinTrend.slice(-16).map((slot) => {
                                    const h = Math.max((slot.count / maxCheckinTrend) * 100, 12);
                                    return (
                                        <div
                                            key={slot.bucket}
                                            className="flex-1 min-w-[34px] max-w-[52px] h-full flex flex-col items-center justify-end"
                                        >
                                            <span className="text-[9px] font-black text-emerald-900 mb-0.5">
                                                {slot.count}
                                            </span>
                                            <div
                                                className="w-full bg-[#a2ff86] border-2 border-black rounded-t-md"
                                                style={{ height: `${h}%` }}
                                                title={`${slot.bucket}: ${slot.count} check-ins`}
                                            />
                                            <span className="text-[9px] font-bold text-neutral-600 mt-1 whitespace-nowrap">
                                                {slot.bucket.slice(11)}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ) : (
                        <div className="p-4 rounded-xl bg-[#FAF6EE] border border-black/20 text-xs font-medium text-neutral-600 flex items-center gap-2">
                            <Clock className="w-4 h-4 shrink-0 text-neutral-500" />
                            <span>
                                No timestamped QR/desk check-in arrivals recorded yet. Check-in timeline appears automatically once attendees check in.
                            </span>
                        </div>
                    )}
                </div>

                {/* Participant, Team & Stage Activity */}
                <div className="lg:col-span-5 p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4">
                    <div className="flex items-center gap-2 pb-2 border-b border-black/10">
                        <Layers className="w-4 h-4 text-black stroke-[2.5]" />
                        <h3 className="text-sm font-semibold text-black">Participant &amp; Event Activity</h3>
                    </div>

                    <div className="space-y-2.5 text-xs">
                        <div className="p-3 rounded-xl bg-[#FAF6EE] border border-black flex items-center justify-between">
                            <span className="font-bold text-neutral-700">Form Submissions (Completed)</span>
                            <span className="font-black text-black">{participantActivity.completedFormSubmissions}</span>
                        </div>

                        <div className="p-3 rounded-xl bg-[#FAF6EE] border border-black flex items-center justify-between">
                            <span className="font-bold text-neutral-700">Unfinished Drafts (Not Submitted)</span>
                            <span className="font-black text-amber-800">{participantActivity.activeDraftsCount}</span>
                        </div>

                        {(participantActivity.isTeamEvent || participantActivity.totalTeams > 0) && (
                            <div className="p-3 rounded-xl bg-sky-50 border border-black space-y-1">
                                <div className="flex items-center justify-between">
                                    <span className="font-black text-black">Team Participation</span>
                                    <span className="font-black text-sky-950">
                                        {participantActivity.totalTeams} team{participantActivity.totalTeams === 1 ? "" : "s"}
                                    </span>
                                </div>
                                <p className="text-[11px] font-bold text-neutral-600">
                                    {participantActivity.confirmedTeams} confirmed · {participantActivity.teamMembersCount} members ·{" "}
                                    {participantActivity.pendingTeamInvites} pending invites
                                </p>
                            </div>
                        )}

                        {participantActivity.stagesCount > 0 && (
                            <div className="p-3 rounded-xl bg-purple-50 border border-black flex items-center justify-between">
                                <span className="font-bold text-purple-950">
                                    Stage Submissions ({participantActivity.stagesCount} rounds)
                                </span>
                                <span className="font-black text-black">{participantActivity.stageSubmissionsCount}</span>
                            </div>
                        )}

                        {participantActivity.pendingGuardianConsents > 0 && (
                            <div className="p-3 rounded-xl bg-amber-100 border border-black flex items-center justify-between">
                                <span className="font-bold text-amber-950">Pending Guardian Consent</span>
                                <span className="font-black text-black">{participantActivity.pendingGuardianConsents}</span>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Form Analytics Section */}
            <section
                aria-label="Form Analytics"
                className="p-5 sm:p-6 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4"
            >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b-2 border-black/10">
                    <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-black stroke-[2.5]" />
                        <div>
                            <h3 className="text-base font-semibold text-black">
                                Form &amp; Response Analytics
                            </h3>
                            <p className="text-xs font-medium text-neutral-600">
                                {formAnalytics.hasForm
                                    ? `Distinguishes completed submissions (${formAnalytics.completedSubmissions}) from saved unfinished drafts (${formAnalytics.activeDraftsCount}).`
                                    : "This event has no custom registration form configured."}
                            </p>
                        </div>
                    </div>

                    {formAnalytics.hasForm && (
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-3 py-1 rounded-xl bg-[#a2ff86] border-2 border-black text-xs font-black text-black">
                                {formAnalytics.completedSubmissions} Completed
                            </span>
                            <span className="px-3 py-1 rounded-xl bg-[#FAF6EE] border-2 border-black text-xs font-black text-neutral-700">
                                {formAnalytics.activeDraftsCount} Drafts
                            </span>
                            <span className="px-3 py-1 rounded-xl bg-[#FFE566] border-2 border-black text-xs font-black text-black">
                                Completion: {formatPercent(formAnalytics.formCompletionRate)}
                            </span>
                        </div>
                    )}
                </div>

                {!formAnalytics.hasForm ? (
                    <div className="p-6 rounded-xl bg-[#FAF6EE] border border-black/20 text-xs font-bold text-neutral-600 text-center">
                        No custom registration questionnaire is attached to this event. Standard Orbix registration fields are tracked in the registrant table below.
                    </div>
                ) : questionList.length === 0 ? (
                    <div className="p-6 rounded-xl bg-[#FAF6EE] border border-black/20 text-xs font-bold text-neutral-600 text-center">
                        No form questions or completed submissions recorded yet.
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {questionList.map((q: any) => {
                            const optionCounts: Record<string, number> | null =
                                q.optionCounts || q.selectionCounts || q.distribution || null;
                            const totalAnswered = Number(q.answeredCount) || 0;

                            return (
                                <div
                                    key={q.id}
                                    className="p-4 rounded-xl bg-[#FAF6EE] border-2 border-black space-y-3"
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                                                {q.type.replace(/_/g, " ")}
                                            </span>
                                            <h4 className="text-xs sm:text-sm font-semibold text-black break-words">
                                                {q.title}
                                            </h4>
                                        </div>
                                        <span className="px-2 py-0.5 rounded-md bg-white border border-black text-[10px] font-black shrink-0">
                                            {totalAnswered} ans ({q.responseRate ?? 0}%)
                                        </span>
                                    </div>

                                    {optionCounts ? (
                                        <div className="space-y-2">
                                            {Object.entries(optionCounts)
                                                .sort(([, a], [, b]) => Number(b) - Number(a))
                                                .slice(0, 6)
                                                .map(([optLabel, rawCount]) => {
                                                    const count = Number(rawCount) || 0;
                                                    const pct =
                                                        totalAnswered > 0
                                                            ? Math.round((count / totalAnswered) * 100)
                                                            : 0;
                                                    return (
                                                        <div key={optLabel} className="space-y-1">
                                                            <div className="flex items-center justify-between text-[11px] font-bold">
                                                                <span className="truncate pr-2 text-black">
                                                                    {optLabel}
                                                                </span>
                                                                <span className="font-mono text-neutral-600 shrink-0">
                                                                    {count} ({pct}%)
                                                                </span>
                                                            </div>
                                                            <div className="h-2 w-full rounded-full bg-white border border-black overflow-hidden">
                                                                <div
                                                                    className="h-full bg-[#38BDF8]"
                                                                    style={{ width: `${pct}%` }}
                                                                />
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            {q.average !== undefined && (
                                                <div className="text-[11px] font-black text-black pt-1">
                                                    Average score: {q.average} / {q.maxScale}
                                                </div>
                                            )}
                                        </div>
                                    ) : Array.isArray(q.readableSamples) && q.readableSamples.length > 0 ? (
                                        <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                                            {q.readableSamples.slice(0, 4).map((sample: any) => (
                                                <div
                                                    key={sample.id}
                                                    className="p-2 rounded-lg bg-white border border-black/20 text-[11px] text-neutral-800"
                                                >
                                                    <span className="font-black text-black">
                                                        {sample.respondentName}:{" "}
                                                    </span>
                                                    <span>{sample.answer}</span>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="text-[11px] font-bold text-neutral-500">
                                            {q.fileCount !== undefined
                                                ? `${q.fileCount} uploaded file${q.fileCount === 1 ? "" : "s"}`
                                                : "No responses recorded yet."}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </section>

            {/* Authorized Registrant Table */}
            <EventRegistrantsTable
                eventId={event.id}
                clubId={clubId}
                timezone={event.timezone}
                isTeamEvent={event.isTeamEvent}
            />

            {/* Calculation Methodology Disclosure */}
            <div className="p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000]">
                <button
                    type="button"
                    onClick={() => setShowMethodology((prev) => !prev)}
                    aria-expanded={showMethodology}
                    className="w-full flex items-center justify-between text-xs font-black text-black cursor-pointer"
                >
                    <span className="inline-flex items-center gap-2">
                        <Info className="w-4 h-4" />
                        <span>Analytics Calculation Rules &amp; Data Integrity Definitions</span>
                    </span>
                    <BarChart3 className="w-4 h-4" />
                </button>
                {showMethodology && (
                    <dl className="mt-3 pt-3 border-t border-black/10 grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
                        {Object.entries(data.methodology).map(([key, desc]) => (
                            <div key={key} className="space-y-0.5">
                                <dt className="font-black uppercase text-neutral-700">{key}</dt>
                                <dd className="font-medium text-neutral-600">{desc}</dd>
                            </div>
                        ))}
                    </dl>
                )}
            </div>
        </div>
    );
};
