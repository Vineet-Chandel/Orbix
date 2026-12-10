const MILLISECOND_EPOCH_THRESHOLD = 1e12;

const PORTAL_DISPLAY_NAMES: Record<string, string> = {
    leetcode: "LeetCode",
    codechef: "CodeChef",
    codeforces: "Codeforces",
    geeksforgeeks: "GeeksforGeeks",
    atcoder: "AtCoder",
    hackerrank: "HackerRank",
    topcoder: "TopCoder",
    hackerearth: "HackerEarth",
    interviewbit: "InterviewBit",
    code360: "Code360",
};

const contestDateFormatter = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
});

/**
 * Normalizes Unix timestamps (seconds or milliseconds) and date strings into epoch milliseconds.
 * Prevents 10-digit Unix second timestamps from being treated as milliseconds (e.g. "21 Jan 1970").
 */
export function normalizeContestTimestampMs(timestamp?: number | string | null, dateStr?: string): number {
    if (timestamp !== undefined && timestamp !== null && timestamp !== "") {
        const numeric = typeof timestamp === "string" ? Number(timestamp.trim()) : timestamp;
        if (Number.isFinite(numeric) && numeric > 0) {
            return numeric < MILLISECOND_EPOCH_THRESHOLD ? numeric * 1000 : numeric;
        }
    }

    if (dateStr) {
        const trimmed = dateStr.trim();
        if (!trimmed) return 0;

        if (/^\d+(\.\d+)?$/.test(trimmed)) {
            const numeric = Number(trimmed);
            if (Number.isFinite(numeric) && numeric > 0) {
                return numeric < MILLISECOND_EPOCH_THRESHOLD ? numeric * 1000 : numeric;
            }
        }

        const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
        if (isoDateOnly) {
            const year = Number(isoDateOnly[1]);
            const month = Number(isoDateOnly[2]) - 1;
            const day = Number(isoDateOnly[3]);
            const localDate = new Date(year, month, day);
            return Number.isNaN(localDate.getTime()) ? 0 : localDate.getTime();
        }

        const parsed = Date.parse(trimmed);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }

    return 0;
}

export function formatRecentContestDate(dateStr: string, timestamp?: number | string | null): string {
    const ms = normalizeContestTimestampMs(timestamp, dateStr);
    if (!ms) return dateStr || "";
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return dateStr || "";
    return contestDateFormatter.format(date);
}

export function getPortalDisplayName(portalKey: string, portalName?: string): string {
    const key = portalKey.toLowerCase().trim();
    if (PORTAL_DISPLAY_NAMES[key]) return PORTAL_DISPLAY_NAMES[key];
    if (portalName && portalName.trim()) return portalName.trim();
    return key ? key.charAt(0).toUpperCase() + key.slice(1) : "Platform";
}

export function getSafeContestUrl(url?: string): string | null {
    if (!url) return null;
    const trimmed = url.trim();
    return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}
