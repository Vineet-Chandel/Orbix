import type { Request } from "express";
import {
    ANALYTICS_SECTION_SLUGS,
    type AdminTimezone,
    type AnalyticsQueryWindow,
    type AnalyticsSectionSlug,
    type DateRangePreset,
} from "../../../../shared/adminAnalytics/contracts.js";
import { query } from "../../database/client.js";

const VALID_PRESETS = new Set<DateRangePreset>(["24h", "7d", "30d", "90d", "custom"]);
const VALID_TIMEZONES = new Set<AdminTimezone>(["Asia/Kolkata", "UTC"]);
const MAX_RANGE_DAYS = 365;

export function parseAnalyticsQueryWindow(req: Request): AnalyticsQueryWindow {
    const rawPreset = typeof req.query.range === "string" ? req.query.range.trim() : "30d";
    const preset: DateRangePreset = VALID_PRESETS.has(rawPreset as DateRangePreset)
        ? (rawPreset as DateRangePreset)
        : "30d";

    const rawTz = typeof req.query.timezone === "string" ? req.query.timezone.trim() : "Asia/Kolkata";
    const timezone: AdminTimezone = VALID_TIMEZONES.has(rawTz as AdminTimezone)
        ? (rawTz as AdminTimezone)
        : "Asia/Kolkata";

    const compare = req.query.compare !== "false";

    const now = new Date();
    let to = now;
    let from = new Date(now.getTime() - 30 * 86_400_000);

    if (preset === "24h") {
        from = new Date(now.getTime() - 24 * 3_600_000);
    } else if (preset === "7d") {
        from = new Date(now.getTime() - 7 * 86_400_000);
    } else if (preset === "30d") {
        from = new Date(now.getTime() - 30 * 86_400_000);
    } else if (preset === "90d") {
        from = new Date(now.getTime() - 90 * 86_400_000);
    } else if (preset === "custom") {
        const parsedFrom = typeof req.query.from === "string" ? Date.parse(req.query.from) : NaN;
        const parsedTo = typeof req.query.to === "string" ? Date.parse(req.query.to) : NaN;
        if (!Number.isNaN(parsedFrom) && !Number.isNaN(parsedTo) && parsedTo > parsedFrom) {
            const clampedSpan = Math.min(parsedTo - parsedFrom, MAX_RANGE_DAYS * 86_400_000);
            to = new Date(Math.min(parsedTo, now.getTime()));
            from = new Date(to.getTime() - clampedSpan);
        }
    }

    const spanMs = Math.max(3_600_000, to.getTime() - from.getTime());
    const prevTo = new Date(from.getTime());
    const prevFrom = new Date(from.getTime() - spanMs);

    const reqGranularity = typeof req.query.granularity === "string" ? req.query.granularity.trim() : "auto";
    const granularity: "hour" | "day" = reqGranularity === "hour"
        ? "hour"
        : reqGranularity === "day"
            ? "day"
            : spanMs <= 48 * 3_600_000
                ? "hour"
                : "day";

    return {
        preset,
        fromIso: from.toISOString(),
        toIso: to.toISOString(),
        prevFromIso: prevFrom.toISOString(),
        prevToIso: prevTo.toISOString(),
        granularity,
        timezone,
        compare,
    };
}

export function assertAnalyticsSection(raw: string | undefined): AnalyticsSectionSlug | null {
    if (!raw) return null;
    const clean = raw.trim().toLowerCase();
    return (ANALYTICS_SECTION_SLUGS as readonly string[]).includes(clean)
        ? (clean as AnalyticsSectionSlug)
        : null;
}

export async function safeQuery<T extends Record<string, any> = Record<string, any>>(
    sql: string,
    params: unknown[] = [],
    fallbackRows: T[] = [],
): Promise<{ rows: T[]; degraded: boolean }> {
    try {
        const res = await query(sql, params);
        return { rows: (res.rows as T[]) || fallbackRows, degraded: false };
    } catch {
        return { rows: fallbackRows, degraded: true };
    }
}

export function buildDateSeriesKeys(window: AnalyticsQueryWindow): string[] {
    const start = new Date(window.fromIso).getTime();
    const end = new Date(window.toIso).getTime();
    const step = window.granularity === "hour" ? 3_600_000 : 86_400_000;
    const keys: string[] = [];
    const tz = window.timezone;

    const formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone: tz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        ...(window.granularity === "hour" ? { hour: "2-digit", hour12: false } : {}),
    });

    const floorStart = Math.floor(start / step) * step;
    for (let ts = floorStart; ts <= end && keys.length < 400; ts += step) {
        const parts = formatter.formatToParts(new Date(ts));
        const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";
        const key = window.granularity === "hour"
            ? `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:00`
            : `${get("year")}-${get("month")}-${get("day")}`;
        if (!keys.includes(key)) {
            keys.push(key);
        }
    }
    return keys;
}

export function escapeCsvCell(raw: unknown): string {
    if (raw === null || raw === undefined) return "";
    let text = String(raw).replace(/\r?\n/g, " ");
    // Guard against spreadsheet formula injection (=, +, -, @, tab, cr)
    if (/^[=+\-@\t\r]/.test(text)) {
        text = `'${text}`;
    }
    if (text.includes(",") || text.includes('"')) {
        return `"${text.replace(/"/g, '""')}"`;
    }
    return text;
}
