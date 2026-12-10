import type { CollegeEventItem } from "../../api/collegeEventsApi";

export type HubTimeFilter = "live" | "today" | "closed" | "completed" | "passes" | "all";
export type HubQuickFilter = "all" | "pan_india" | "campus" | "open_now";

/**
 * Check whether an event has completed or been cancelled.
 */
export function isEventCompleted(ev: CollegeEventItem, nowMs = Date.now()): boolean {
    if (ev.status === "completed" || ev.status === "cancelled") return true;

    if (ev.endsAt) {
        const endsMs = new Date(ev.endsAt).getTime();
        if (!Number.isNaN(endsMs)) return endsMs < nowMs;
    }

    if (ev.startsAt) {
        const startsDate = new Date(ev.startsAt);
        const startsMs = startsDate.getTime();
        if (!Number.isNaN(startsMs)) {
            if (startsMs > nowMs) return false;
            if (startsDate.toDateString() === new Date(nowMs).toDateString()) return false;
            const endOfDay = new Date(startsDate);
            endOfDay.setHours(23, 59, 59, 999);
            return endOfDay.getTime() < nowMs;
        }
    }

    return false;
}

/**
 * Check whether registration has closed for an event.
 */
export function isEventRegistrationClosed(ev: CollegeEventItem, nowMs = Date.now()): boolean {
    if (isEventCompleted(ev, nowMs)) return true;
    if (typeof ev.isRegistrationClosed === "boolean") return ev.isRegistrationClosed;

    if (ev.registrationDeadline) {
        const deadlineMs = new Date(ev.registrationDeadline).getTime();
        if (!Number.isNaN(deadlineMs)) return deadlineMs < nowMs;
    }

    if (ev.endsAt) {
        const endsMs = new Date(ev.endsAt).getTime();
        if (!Number.isNaN(endsMs)) return endsMs < nowMs;
    }

    return false;
}

/**
 * Check whether an event takes place today and is not completed.
 */
export function isEventToday(ev: CollegeEventItem, nowMs = Date.now()): boolean {
    if (!ev.startsAt || isEventCompleted(ev, nowMs)) return false;
    return new Date(ev.startsAt).toDateString() === new Date(nowMs).toDateString();
}

/**
 * Parse a timestamp into valid epoch milliseconds for recency ordering.
 */
function parseValidTimeMs(value?: string | null): number {
    if (!value) return 0;
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : 0;
}

/**
 * Compute recency timestamp for an organized/completed event so newer events rank first.
 */
export function getEventRecencyTimestamp(ev: CollegeEventItem): number {
    return Math.max(
        parseValidTimeMs(ev.endsAt),
        parseValidTimeMs(ev.startsAt),
        parseValidTimeMs(ev.publishedAt),
        parseValidTimeMs(ev.createdAt)
    );
}

/**
 * Sort events descending by recency timestamp (most recently held/organized first).
 */
export function sortEventsByMostRecent(events: CollegeEventItem[]): CollegeEventItem[] {
    return [...events].sort((a, b) => {
        const diff = getEventRecencyTimestamp(b) - getEventRecencyTimestamp(a);
        if (diff !== 0) return diff;
        return b.id.localeCompare(a.id);
    });
}

function matchesSearchAndClub(
    ev: CollegeEventItem,
    selectedClubId: string,
    normalizedQuery: string
): boolean {
    if (selectedClubId !== "all" && ev.clubId !== selectedClubId) return false;
    if (!normalizedQuery) return true;

    return (
        ev.title.toLowerCase().includes(normalizedQuery) ||
        Boolean(ev.summary && ev.summary.toLowerCase().includes(normalizedQuery)) ||
        Boolean(ev.description && ev.description.toLowerCase().includes(normalizedQuery)) ||
        Boolean(ev.venueOrLocation && ev.venueOrLocation.toLowerCase().includes(normalizedQuery)) ||
        ev.clubName.toLowerCase().includes(normalizedQuery) ||
        Boolean(ev.clubCategory && ev.clubCategory.toLowerCase().includes(normalizedQuery))
    );
}

/**
 * Select the most recent subset from a completed-only event pool without exhausting
 * a scope that has remaining items, preventing double-listing across sections.
 */
function pickBalancedRecentSubset(sortedCompleted: CollegeEventItem[]): CollegeEventItem[] {
    const total = sortedCompleted.length;
    if (total === 0) return [];
    if (total <= 2) return sortedCompleted;

    const targetCount = Math.min(6, Math.max(2, Math.floor(total / 2)));
    const panTotal = sortedCompleted.filter((e) => e.scope === "PAN_INDIA").length;
    const campusTotal = total - panTotal;

    const picked: CollegeEventItem[] = [];
    const pickedIds = new Set<string>();
    let panTaken = 0;
    let campusTaken = 0;

    for (const ev of sortedCompleted) {
        if (picked.length >= targetCount) break;
        const isPan = ev.scope === "PAN_INDIA";
        const canLeaveOneInScope = isPan ? panTotal - panTaken > 1 : campusTotal - campusTaken > 1;
        if (canLeaveOneInScope) {
            picked.push(ev);
            pickedIds.add(ev.id);
            if (isPan) panTaken += 1;
            else campusTaken += 1;
        }
    }

    // Backfill if balanced reserve left fewer than targetCount items
    if (picked.length < targetCount) {
        for (const ev of sortedCompleted) {
            if (picked.length >= targetCount) break;
            if (!pickedIds.has(ev.id)) {
                picked.push(ev);
                pickedIds.add(ev.id);
            }
        }
    }

    return picked;
}

export interface PartitionHubEventsParams {
    events: CollegeEventItem[];
    timeFilter: HubTimeFilter;
    quickFilter?: HubQuickFilter;
    selectedClubId: string;
    searchQuery: string;
    nowMs?: number;
}

export interface PartitionedHubEvents {
    panIndiaEvents: CollegeEventItem[];
    campusEvents: CollegeEventItem[];
    recentEvents: CollegeEventItem[];
    allFilteredEvents: CollegeEventItem[];
    activeEventsCount: number;
    todayEventsCount: number;
    registrationClosedCount: number;
    completedCount: number;
    myRegisteredCount: number;
    panIndiaTotalCount: number;
    campusTotalCount: number;
    hasActiveOrClosedPool: boolean;
}

/**
 * Partition hub events cleanly into Inter-College (PAN_INDIA), Campus (CAMPUS),
 * and Recent Hackathons & Events without double-listing the same event.
 */
export function partitionHubEvents({
    events,
    timeFilter,
    quickFilter = "all",
    selectedClubId,
    searchQuery,
    nowMs = Date.now(),
}: PartitionHubEventsParams): PartitionedHubEvents {
    const registrationClosedEvents = events.filter(
        (e) => !isEventCompleted(e, nowMs) && isEventRegistrationClosed(e, nowMs)
    );
    const activeEvents = events.filter(
        (e) => !isEventCompleted(e, nowMs) && !isEventRegistrationClosed(e, nowMs)
    );
    const completedEvents = events.filter((e) => isEventCompleted(e, nowMs));
    const todayEvents = events.filter((e) => isEventToday(e, nowMs));
    const myRegisteredEvents = events.filter((e) => e.isRegistered);

    const normalizedQuery = searchQuery.trim().toLowerCase();
    const filterList = (list: CollegeEventItem[]) =>
        list.filter((ev) => {
            if (!matchesSearchAndClub(ev, selectedClubId, normalizedQuery)) return false;
            if (quickFilter === "pan_india" && ev.scope !== "PAN_INDIA") return false;
            if (quickFilter === "campus" && ev.scope === "PAN_INDIA") return false;
            return true;
        });

    const activeMatches = filterList(activeEvents);
    const closedMatches = filterList(registrationClosedEvents);
    const completedMatches = sortEventsByMostRecent(filterList(completedEvents));
    const todayMatches = filterList(todayEvents);
    const passesMatches = filterList(myRegisteredEvents);

    const panIndiaTotalCount = events.filter((e) => e.scope === "PAN_INDIA").length;
    const campusTotalCount = events.length - panIndiaTotalCount;

    let panIndiaEvents: CollegeEventItem[];
    let campusEvents: CollegeEventItem[];
    let recentEvents: CollegeEventItem[] = [];
    let hasActiveOrClosedPool = false;

    if (quickFilter === "open_now") {
        panIndiaEvents = activeMatches.filter((e) => e.scope === "PAN_INDIA");
        campusEvents = activeMatches.filter((e) => e.scope !== "PAN_INDIA");
        hasActiveOrClosedPool = true;
    } else if (timeFilter === "today") {
        panIndiaEvents = todayMatches.filter((e) => e.scope === "PAN_INDIA");
        campusEvents = todayMatches.filter((e) => e.scope !== "PAN_INDIA");
        hasActiveOrClosedPool = todayMatches.length > 0;
    } else if (timeFilter === "closed") {
        panIndiaEvents = closedMatches.filter((e) => e.scope === "PAN_INDIA");
        campusEvents = closedMatches.filter((e) => e.scope !== "PAN_INDIA");
        hasActiveOrClosedPool = closedMatches.length > 0;
    } else if (timeFilter === "passes") {
        panIndiaEvents = passesMatches.filter((e) => e.scope === "PAN_INDIA");
        campusEvents = passesMatches.filter((e) => e.scope !== "PAN_INDIA");
        hasActiveOrClosedPool = passesMatches.length > 0;
    } else if (timeFilter === "completed") {
        recentEvents = pickBalancedRecentSubset(completedMatches);
        const recentIds = new Set(recentEvents.map((e) => e.id));
        panIndiaEvents = completedMatches.filter((e) => e.scope === "PAN_INDIA" && !recentIds.has(e.id));
        campusEvents = completedMatches.filter((e) => e.scope !== "PAN_INDIA" && !recentIds.has(e.id));
    } else {
        const liveOrUpcoming = activeMatches.length > 0 ? activeMatches : closedMatches;
        hasActiveOrClosedPool = liveOrUpcoming.length > 0;

        if (liveOrUpcoming.length > 0) {
            panIndiaEvents = liveOrUpcoming.filter((e) => e.scope === "PAN_INDIA");
            campusEvents = liveOrUpcoming.filter((e) => e.scope !== "PAN_INDIA");
            recentEvents = completedMatches;
        } else {
            recentEvents = pickBalancedRecentSubset(completedMatches);
            const recentIds = new Set(recentEvents.map((e) => e.id));
            panIndiaEvents = completedMatches.filter((e) => e.scope === "PAN_INDIA" && !recentIds.has(e.id));
            campusEvents = completedMatches.filter((e) => e.scope !== "PAN_INDIA" && !recentIds.has(e.id));
        }
    }

    const allFilteredEvents = [...panIndiaEvents, ...campusEvents, ...recentEvents];

    return {
        panIndiaEvents,
        campusEvents,
        recentEvents,
        allFilteredEvents,
        activeEventsCount: activeEvents.length,
        todayEventsCount: todayEvents.length,
        registrationClosedCount: registrationClosedEvents.length,
        completedCount: completedEvents.length,
        myRegisteredCount: myRegisteredEvents.length,
        panIndiaTotalCount,
        campusTotalCount,
        hasActiveOrClosedPool,
    };
}
