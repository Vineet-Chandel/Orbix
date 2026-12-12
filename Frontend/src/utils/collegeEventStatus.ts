import type { CollegeEventItem } from "../api/collegeEventsApi";

/**
 * Check whether an event has completed or been cancelled.
 */
export function isEventCompleted(ev: Pick<CollegeEventItem, "status" | "startsAt" | "endsAt">, nowMs = Date.now()): boolean {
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

