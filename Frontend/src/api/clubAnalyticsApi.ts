import { apiFetch, buildApiUrl, getAuthHeaders } from "./apiClient";

export interface AnalyticsMethodology {
    registration: string;
    confirmed: string;
    attendee: string;
    attendanceRate: string;
    cancellations: string;
    capacityUtilization: string;
    formCompletion: string;
}

export interface DashboardKpis {
    totalEventsOrganized: number;
    totalEvents: number;
    totalRegistrations: number;
    confirmedParticipants: number;
    totalActualAttendees: number;
    averageAttendanceRate: number | null;
    upcomingEvents: number;
    activeEvents: number;
    liveNowEvents: number;
    completedEvents: number;
    draftEvents: number;
    cancelledEvents: number;
    pendingReviews: number;
    cancelledRegistrations: number;
    comparisons: {
        windowDays: number;
        eventsOrganizedChangePct: number | null;
        registrationsChangePct: number | null;
        attendeesChangePct: number | null;
        attendanceRateDeltaPts: number | null;
    };
}

export interface MonthlyTrendPoint {
    monthKey: string;
    label: string;
    year: number;
    eventsCount: number;
    registrationsCount: number;
    confirmedCount: number;
    attendeesCount: number;
}

export interface EventPerformanceRow {
    eventId: string;
    title: string;
    slug: string;
    status: "draft" | "published" | "completed" | "cancelled";
    scope: "CAMPUS" | "PAN_INDIA";
    startsAt: string;
    endsAt: string | null;
    timezone: string;
    capacity: number | null;
    occupiedSeats?: number;
    capacityUtilizationPct: number | null;
    registrationsCount: number;
    confirmedCount: number;
    attendeesCount: number;
    pendingCount: number;
    registeredOnlyCount: number;
    cancelledCount: number;
    attendanceRate: number | null;
    isEnded: boolean;
    lifecycle?: "completed" | "upcoming" | "ongoing" | "draft" | "cancelled";
}

export interface AttentionItem {
    id: string;
    severity: "high" | "medium" | "info";
    category: "reconciliation" | "capacity" | "low_registrations" | "pending_reviews" | "upcoming";
    eventId: string;
    eventTitle: string;
    message: string;
    metricLabel: string;
    actionRoute: string;
}

export interface ClubActivityItem {
    id: string;
    type:
        | "event_published"
        | "event_completed"
        | "registration_received"
        | "registration_milestone"
        | "attendance_updated";
    eventId: string;
    eventTitle: string;
    description: string;
    occurredAt: string;
}

export interface ClubDashboardIntelligenceResponse {
    success: boolean;
    clubId: string;
    kpis: DashboardKpis;
    trends: MonthlyTrendPoint[];
    recentCohorts?: Omit<MonthlyTrendPoint, "eventsCount">[];
    eventPerformance: EventPerformanceRow[];
    upcomingEvents: EventPerformanceRow[];
    attentionRequired: AttentionItem[];
    recentActivity: ClubActivityItem[];
    methodology: AnalyticsMethodology;
}

export interface EventTrackingOverviewRow {
    eventId: string;
    title: string;
    slug: string;
    summary: string | null;
    status: "draft" | "published" | "completed" | "cancelled";
    scope: "CAMPUS" | "PAN_INDIA";
    startsAt: string;
    endsAt: string | null;
    timezone: string;
    locationType: "in_person" | "virtual" | "hybrid";
    venueOrLocation: string | null;
    isTeamEvent: boolean;
    capacity: number | null;
    occupiedSeats?: number;
    capacityUtilizationPct: number | null;
    totalRegistrations: number;
    confirmedParticipants: number;
    checkedInParticipants: number;
    absentParticipants: number;
    pendingCheckinParticipants: number;
    attendanceRate: number | null;
    pendingCount: number;
    waitlistedCount: number;
    cancelledCount: number;
    rejectedCount: number;
    hasForm: boolean;
    formSubmissionsCount: number;
    activeDraftsCount: number;
    formCompletionRate: number | null;
}

export interface EventTrackingOverviewResponse {
    success: boolean;
    clubId: string;
    overview: {
        totalEvents: number;
        upcomingEvents: number;
        completedEvents: number;
        draftEvents: number;
        cancelledEvents: number;
        totalRegistrations: number;
        totalConfirmedParticipants: number;
        totalCheckedInParticipants: number;
        totalCancelledRegistrations: number;
        overallAttendanceRate: number | null;
    };
    trend?: MonthlyTrendPoint[];
    events: EventTrackingOverviewRow[];
    methodology: AnalyticsMethodology;
}

export interface IndividualEventAnalyticsResponse {
    success: boolean;
    event: {
        id: string;
        clubId: string;
        title: string;
        slug: string;
        summary: string | null;
        status: "draft" | "published" | "completed" | "cancelled";
        scope: "CAMPUS" | "PAN_INDIA";
        startsAt: string;
        endsAt: string | null;
        timezone: string;
        locationType: string;
        venueOrLocation: string | null;
        isTeamEvent: boolean;
        minTeamSize: number;
        maxTeamSize: number;
        capacity: number | null;
        hasForm: boolean;
        formTitle: string | null;
    };
    registrationAnalytics: {
        totalRecords: number;
        totalRegistrations: number;
        confirmedParticipants: number;
        pendingCount: number;
        waitlistedCount: number;
        cancelledCount: number;
        rejectedCount: number;
        cancellationRate: number | null;
        capacity: number | null;
        occupiedSeats: number;
        capacityUtilizationPct: number | null;
        statusDistribution: {
            pending: number;
            registered: number;
            attended: number;
            waitlisted: number;
            rejected: number;
            cancelled: number;
            blocked: number;
        };
        trend: Array<{
            date: string;
            activeCount: number;
            cancelledCount: number;
            totalCount: number;
        }>;
    };
    attendanceAnalytics: {
        checkedInCount: number;
        absentCount: number;
        pendingCheckinCount: number;
        confirmedParticipants: number;
        attendanceRate: number | null;
        isEventEnded: boolean;
        timestampedCheckinsCount: number;
        checkinTrend: Array<{
            bucket: string;
            count: number;
        }>;
    };
    participantActivity: {
        isTeamEvent: boolean;
        totalTeams: number;
        confirmedTeams: number;
        teamMembersCount: number;
        pendingTeamInvites: number;
        stagesCount: number;
        stageSubmissionsCount: number;
        pendingGuardianConsents: number;
        completedFormSubmissions: number;
        activeDraftsCount: number;
    };
    formAnalytics: {
        hasForm: boolean;
        formTitle: string | null;
        completedSubmissions: number;
        activeDraftsCount: number;
        formCompletionRate: number | null;
        questionStats: Record<string, any>;
        quizStats: any;
        totalFilesCount: number;
    };
    methodology: AnalyticsMethodology;
}

export interface EventRegistrantRow {
    id: string;
    userId: string;
    participantName: string;
    username: string | null;
    registeredAt: string;
    status: "pending" | "registered" | "attended" | "waitlisted" | "rejected" | "cancelled" | "blocked";
    checkedInAt: string | null;
    ticketCode: string | null;
    formSubmitted: boolean;
    formVersionNumber: number | null;
    teamId: string | null;
    teamRole: string | null;
    teamName: string | null;
    department: string;
    yearOfStudy: string;
    institutionName: string;
}

export interface EventRegistrantsResponse {
    success: boolean;
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    registrants: EventRegistrantRow[];
}

export async function fetchClubDashboardIntelligence(
    clubId?: string,
    signal?: AbortSignal
): Promise<ClubDashboardIntelligenceResponse> {
    return apiFetch<ClubDashboardIntelligenceResponse>("/club/analytics/dashboard", {
        params: clubId ? { clubId } : undefined,
        signal,
    });
}

export async function fetchEventTrackingOverview(
    filters: {
        clubId?: string;
        status?: string;
        startDate?: string;
        endDate?: string;
        search?: string;
    } = {},
    signal?: AbortSignal
): Promise<EventTrackingOverviewResponse> {
    return apiFetch<EventTrackingOverviewResponse>("/club/analytics/events", {
        params: {
            clubId: filters.clubId,
            status: filters.status && filters.status !== "all" ? filters.status : undefined,
            startDate: filters.startDate || undefined,
            endDate: filters.endDate || undefined,
            search: filters.search?.trim() || undefined,
        },
        signal,
    });
}

export async function fetchIndividualEventAnalytics(
    eventId: string,
    clubId?: string,
    signal?: AbortSignal
): Promise<IndividualEventAnalyticsResponse> {
    return apiFetch<IndividualEventAnalyticsResponse>(`/club/analytics/events/${encodeURIComponent(eventId)}`, {
        params: clubId ? { clubId } : undefined,
        signal,
    });
}

export async function fetchEventRegistrants(
    eventId: string,
    params: {
        clubId?: string;
        page?: number;
        limit?: number;
        search?: string;
        status?: string;
        attendance?: string;
        sortBy?: string;
        sortOrder?: "ASC" | "DESC";
    } = {},
    signal?: AbortSignal
): Promise<EventRegistrantsResponse> {
    return apiFetch<EventRegistrantsResponse>(
        `/club/analytics/events/${encodeURIComponent(eventId)}/registrants`,
        {
            params: {
                clubId: params.clubId,
                page: params.page,
                limit: params.limit,
                search: params.search?.trim() || undefined,
                status: params.status && params.status !== "all" ? params.status : undefined,
                attendance: params.attendance && params.attendance !== "all" ? params.attendance : undefined,
                sortBy: params.sortBy,
                sortOrder: params.sortOrder,
            },
            signal,
        }
    );
}

export async function downloadEventRegistrantsCsv(
    eventId: string,
    params: {
        clubId?: string;
        search?: string;
        status?: string;
        attendance?: string;
    } = {}
): Promise<void> {
    const queryParams = new URLSearchParams();
    if (params.clubId) queryParams.set("clubId", params.clubId);
    if (params.search?.trim()) queryParams.set("search", params.search.trim());
    if (params.status && params.status !== "all") queryParams.set("status", params.status);
    if (params.attendance && params.attendance !== "all") queryParams.set("attendance", params.attendance);

    const qs = queryParams.toString();
    const url = buildApiUrl(
        `/club/analytics/events/${encodeURIComponent(eventId)}/registrants/export${qs ? `?${qs}` : ""}`
    );

    const headers = getAuthHeaders();
    delete headers["Content-Type"];

    const res = await fetch(url, {
        method: "GET",
        headers,
        credentials: "include",
    });

    if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.message || "Failed to export event registrants CSV.");
    }

    const blob = await res.blob();
    const disposition = res.headers.get("Content-Disposition") || "";
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match?.[1] || `orbix-event-registrants-${new Date().toISOString().slice(0, 10)}.csv`;

    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
}
