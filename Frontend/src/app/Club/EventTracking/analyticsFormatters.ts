export function formatPercent(value: number | null | undefined, fallback = "N/A"): string {
    if (value === null || value === undefined || !Number.isFinite(value)) {
        return fallback;
    }
    const rounded = Math.round(value * 10) / 10;
    return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

export function formatPeriodDelta(changePct: number | null | undefined): string | null {
    if (changePct === null || changePct === undefined || !Number.isFinite(changePct)) {
        return null;
    }
    const rounded = Math.round(changePct * 10) / 10;
    const prefix = rounded > 0 ? "+" : "";
    return `${prefix}${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}% vs prev 30d`;
}

export function formatPointDelta(deltaPts: number | null | undefined): string | null {
    if (deltaPts === null || deltaPts === undefined || !Number.isFinite(deltaPts)) {
        return null;
    }
    const rounded = Math.round(deltaPts * 10) / 10;
    const prefix = rounded > 0 ? "+" : "";
    return `${prefix}${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} pts vs prev 30d`;
}

export function formatEventDateInTimezone(
    isoDate: string | null | undefined,
    timezone = "Asia/Kolkata",
    withTime = false
): string {
    if (!isoDate) return "—";
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) return "—";
    try {
        return parsed.toLocaleString("en-IN", {
            timeZone: timezone || "Asia/Kolkata",
            day: "numeric",
            month: "short",
            year: "numeric",
            ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
        });
    } catch {
        return parsed.toLocaleDateString();
    }
}

export function getEventStatusMeta(status: string): {
    label: string;
    bgClass: string;
} {
    switch (status) {
        case "published":
            return { label: "Published", bgClass: "bg-emerald-300 text-black" };
        case "completed":
            return { label: "Completed", bgClass: "bg-sky-200 text-black" };
        case "draft":
            return { label: "Draft", bgClass: "bg-amber-200 text-black" };
        case "cancelled":
            return { label: "Cancelled", bgClass: "bg-rose-200 text-black" };
        default:
            return { label: status, bgClass: "bg-neutral-200 text-black" };
    }
}

export function getRegistrationStatusMeta(status: string): {
    label: string;
    bgClass: string;
} {
    switch (status) {
        case "attended":
            return { label: "Checked-In", bgClass: "bg-[#a2ff86] text-black" };
        case "registered":
            return { label: "Confirmed", bgClass: "bg-sky-200 text-black" };
        case "pending":
            return { label: "Pending", bgClass: "bg-[#FFE566] text-black" };
        case "waitlisted":
            return { label: "Waitlisted", bgClass: "bg-purple-200 text-black" };
        case "cancelled":
            return { label: "Withdrawn", bgClass: "bg-neutral-200 text-neutral-700" };
        case "rejected":
            return { label: "Rejected", bgClass: "bg-rose-200 text-black" };
        case "blocked":
            return { label: "Blocked", bgClass: "bg-rose-300 text-black" };
        default:
            return { label: status, bgClass: "bg-neutral-100 text-black" };
    }
}
