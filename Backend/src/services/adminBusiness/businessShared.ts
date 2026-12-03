import type { PoolClient } from "pg";
import {
    computePeriodDelta,
    formatMetricValue,
    type AdminTimezone,
    type AnalyticsQueryWindow,
    type KpiCardDTO,
} from "../../../../shared/adminAnalytics/contracts.js";
import type { SlaTargetSnapshot } from "../../../../shared/adminBusiness/contracts.js";
import { BusinessModuleError } from "./financeService.js";

export { BusinessModuleError };

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertUuid(raw: unknown, fieldName = "id"): string {
    if (typeof raw !== "string" || !UUID_RE.test(raw.trim())) {
        throw new BusinessModuleError(400, "INVALID_UUID", `Invalid ${fieldName}.`);
    }
    return raw.trim();
}

export function makeBusinessKpi(params: {
    id: string;
    metricId: string;
    label: string;
    current: number | null;
    previous?: number | null;
    unit: KpiCardDTO["unit"];
    status?: KpiCardDTO["status"];
    footnote?: string;
    higherIsBetter?: boolean;
}): KpiCardDTO {
    return {
        id: params.id,
        metricId: params.metricId,
        label: params.label,
        value: params.current,
        formattedValue: formatMetricValue(params.current, params.unit),
        unit: params.unit,
        status: params.status ?? "implemented_and_verified",
        delta: computePeriodDelta(params.current, params.previous ?? null),
        ...(params.footnote ? { footnote: params.footnote } : {}),
        ...(params.higherIsBetter !== undefined ? { higherIsBetter: params.higherIsBetter } : {}),
    };
}

export function buildTimeBucketKeys(window: AnalyticsQueryWindow): string[] {
    const start = new Date(window.fromIso);
    const end = new Date(window.toIso);
    const stepMs = window.granularity === "hour" ? 3_600_000 : 86_400_000;
    const keys: string[] = [];
    const cur = new Date(start);
    let safety = 0;
    while (cur <= end && safety < 400) {
        safety += 1;
        if (window.granularity === "hour") {
            keys.push(cur.toISOString().slice(0, 13).replace("T", " ") + ":00");
        } else {
            keys.push(cur.toISOString().slice(0, 10));
        }
        cur.setTime(cur.getTime() + stepMs);
    }
    return keys;
}

export function boxPlotFiveNumberSummary(rawValues: number[]): [number, number, number, number, number] {
    if (!rawValues.length) return [0, 0, 0, 0, 0];
    const sorted = [...rawValues].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
    if (!sorted.length) return [0, 0, 0, 0, 0];
    const q = (p: number) => {
        const idx = (sorted.length - 1) * p;
        const lo = Math.floor(idx);
        const hi = Math.ceil(idx);
        const loVal = sorted[lo] ?? 0;
        const hiVal = sorted[hi] ?? loVal;
        return Math.round((loVal + (hiVal - loVal) * (idx - lo)) * 100) / 100;
    };
    return [sorted[0] ?? 0, q(0.25), q(0.5), q(0.75), sorted[sorted.length - 1] ?? 0];
}

function timezoneLocalHourAndWeekday(date: Date, timezone: AdminTimezone): { weekday: number; hour: number } {
    // Compute local clock deterministically (Asia/Kolkata is UTC+05:30 fixed without DST)
    const offsetMs = timezone === "Asia/Kolkata" ? 330 * 60_000 : 0;
    const shifted = new Date(date.getTime() + offsetMs);
    return {
        weekday: shifted.getUTCDay(), // 0 = Sun, 1 = Mon .. 6 = Sat
        hour: shifted.getUTCHours(),
    };
}

/**
 * Computes SLA due timestamp using either wall-clock elapsed time or support business hours
 * (Monday-Saturday, 09:00-19:00 in configured timezone). Steps in 15-minute increments for determinism.
 */
export function addSlaMinutes(startAt: Date, minutes: number, mode: "elapsed" | "business_hours", timezone: AdminTimezone): Date {
    const safeMinutes = Math.max(1, Math.round(minutes));
    if (mode === "elapsed") {
        return new Date(startAt.getTime() + safeMinutes * 60_000);
    }
    let remaining = safeMinutes;
    let cursor = new Date(startAt.getTime());
    let guard = 0;
    while (remaining > 0 && guard < 4000) {
        guard += 1;
        const step = Math.min(15, remaining);
        const { weekday, hour } = timezoneLocalHourAndWeekday(cursor, timezone);
        const isWorkingDay = weekday >= 1 && weekday <= 6; // Mon..Sat
        const isWorkingHour = hour >= 9 && hour < 19;
        cursor = new Date(cursor.getTime() + step * 60_000);
        if (isWorkingDay && isWorkingHour) {
            remaining -= step;
        }
    }
    return cursor;
}

export async function resolveSlaTargetForTicket(
    priority: string,
    category: string,
    db: PoolClient | { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> },
): Promise<SlaTargetSnapshot> {
    const normalizedPriority = priority === "urgent" ? "critical" : priority;
    try {
        const res = await db.query(
            `SELECT policy_version, priority, category, first_response_minutes, resolution_minutes, clock_mode, timezone
             FROM orbix_support.sla_policies
             WHERE is_active = true
               AND priority IN ($1, $2)
               AND category IN ($3, '*')
             ORDER BY (CASE WHEN category = $3 THEN 0 ELSE 1 END), created_at DESC
             LIMIT 1`,
            [priority, normalizedPriority, category],
        );
        const row = res.rows[0];
        if (row) {
            return {
                policyVersion: row.policy_version,
                priority: row.priority,
                category: row.category,
                firstResponseMinutes: Number(row.first_response_minutes),
                resolutionMinutes: Number(row.resolution_minutes),
                clockMode: row.clock_mode === "elapsed" ? "elapsed" : "business_hours",
                timezone: row.timezone === "UTC" ? "UTC" : "Asia/Kolkata",
                disclaimer:
                    row.clock_mode === "elapsed"
                        ? "Calculated from ticket creation in wall-clock elapsed minutes, excluding time paused while waiting on customer."
                        : "Calculated during working hours (Mon-Sat 09:00-19:00 IST), excluding time paused while waiting on customer.",
            };
        }
    } catch {
        // Fallback below if table is not yet migrated in legacy unit tests
    }

    const defaults: Record<string, { first: number; res: number }> = {
        critical: { first: 60, res: 240 },
        urgent: { first: 60, res: 240 },
        high: { first: 240, res: 1440 },
        normal: { first: 480, res: 2880 },
        low: { first: 1440, res: 5760 },
    };
    const fallback = defaults[normalizedPriority] ?? { first: 480, res: 2880 };
    return {
        policyVersion: "sla-v1-default",
        priority: normalizedPriority,
        category: "*",
        firstResponseMinutes: fallback.first,
        resolutionMinutes: fallback.res,
        clockMode: "business_hours",
        timezone: "Asia/Kolkata",
        disclaimer: "Default working-hours target (Mon-Sat 09:00-19:00 IST) applied at ticket creation.",
    };
}
